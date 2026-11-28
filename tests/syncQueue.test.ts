import { createActivity, deleteActivity, updateActivity } from '@/services/activities';
import { removeActivityFromCache } from '@/services/activitiesCache';
import { ApiError, UnsyncedEntityError } from '@/services/api';
import { getDatabase } from '@/services/database';
import { createExpense, deleteExpense, updateExpense } from '@/services/expenses';
import { removeExpenseFromCache, upsertExpenseToCache } from '@/services/expensesCache';
import { createInfo, deleteInfo, updateInfo } from '@/services/infos';
import { removeInfoFromCache, upsertInfoToCache } from '@/services/infosCache';
import { queryClient } from '@/services/queryClient';
import { createTrip, deleteTrip, updateTrip } from '@/services/trips';
import { removeTripFromCache, replaceLocalTrip, upsertTripToCache } from '@/services/tripsCache';
import {
  countPendingMutations,
  discardLocalEntity,
  drainPendingMutations,
  enqueueMutation,
  generateLocalId,
  getIsSyncing,
  getPendingMutations,
  getPendingTripDeletionIds,
  clearPendingMutations,
  hasPendingMutations,
  hasPendingMutationsForTrip,
  queueTripDeletion,
  resolveSyncedId,
  subscribeSyncStatus,
} from '@/services/syncQueue';

jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => `uuid-${Math.random().toString(36).slice(2)}`),
}));

jest.mock('@/services/database', () => ({ getDatabase: jest.fn() }));

jest.mock('@/services/activities', () => ({
  createActivity: jest.fn(),
  updateActivity: jest.fn(),
  deleteActivity: jest.fn(),
}));

jest.mock('@/services/expenses', () => ({
  createExpense: jest.fn(),
  updateExpense: jest.fn(),
  deleteExpense: jest.fn(),
}));

jest.mock('@/services/infos', () => ({
  createInfo: jest.fn(),
  updateInfo: jest.fn(),
  deleteInfo: jest.fn(),
}));

jest.mock('@/services/activitiesCache', () => ({
  upsertActivityToCache: jest.fn(),
  removeActivityFromCache: jest.fn(),
}));

jest.mock('@/services/expensesCache', () => ({
  upsertExpenseToCache: jest.fn(),
  removeExpenseFromCache: jest.fn(),
}));

jest.mock('@/services/infosCache', () => ({
  upsertInfoToCache: jest.fn(),
  removeInfoFromCache: jest.fn(),
}));

jest.mock('@/services/trips', () => ({
  createTrip: jest.fn(),
  updateTrip: jest.fn(),
  deleteTrip: jest.fn(),
}));

jest.mock('@/services/tripsCache', () => ({
  replaceLocalTrip: jest.fn(),
  upsertTripToCache: jest.fn(),
  removeTripFromCache: jest.fn(),
}));

jest.mock('@/services/queryClient', () => ({
  queryClient: { invalidateQueries: jest.fn() },
}));

function createFakeDb() {
  let rows: Record<string, unknown>[] = [];

  return {
    runAsync: jest.fn(async (sql: string, params: unknown[] = []) => {
      if (/INSERT INTO pending_mutations/i.test(sql)) {
        const [id, tripId, entityType, operation, localId, payload, createdAt] = params;
        rows.push({ id, tripId, entityType, operation, localId, payload, createdAt });
      } else if (/DELETE FROM pending_mutations WHERE id = \?/i.test(sql)) {
        rows = rows.filter((r) => r.id !== params[0]);
      } else if (/DELETE FROM pending_mutations WHERE localId = \?/i.test(sql)) {
        rows = rows.filter((r) => r.localId !== params[0]);
      } else if (/DELETE FROM pending_mutations WHERE tripId = \?/i.test(sql)) {
        rows = rows.filter((r) => r.tripId !== params[0]);
      } else if (/DELETE FROM pending_mutations\s*$/i.test(sql.trim())) {
        rows = [];
      }
    }),
    getAllAsync: jest.fn(async (sql: string, params: unknown[] = []) => {
      if (params.length > 0) {
        return rows.filter((r) => r.tripId === params[0]);
      }
      return [...rows];
    }),
  };
}

describe('syncQueue', () => {
  let db: ReturnType<typeof createFakeDb>;

  beforeEach(async () => {
    jest.clearAllMocks();
    db = createFakeDb();
    (getDatabase as jest.Mock).mockResolvedValue(db);
    // Zera também o mapa de ids sincronizados entre os testes.
    await clearPendingMutations();
  });

  it('enqueueMutation nunca lança, mesmo com SQLite indisponível', async () => {
    (getDatabase as jest.Mock).mockRejectedValue(new Error('sqlite indisponível'));
    await expect(
      enqueueMutation({ tripId: 't1', entityType: 'activity', operation: 'create', localId: 'local-1', payload: {} }),
    ).resolves.toBeUndefined();
  });

  it('getPendingMutations resolve [] em falha de SQLite', async () => {
    (getDatabase as jest.Mock).mockRejectedValue(new Error('sqlite indisponível'));
    await expect(getPendingMutations('t1')).resolves.toEqual([]);
  });

  it('discardLocalEntity remove da fila e do cache uma entidade nunca sincronizada', async () => {
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-1',
      payload: { name: 'X', date: '2026-01-01' },
    });

    await discardLocalEntity('activity', 'local-1');

    await expect(getPendingMutations('t1')).resolves.toEqual([]);
    expect(removeActivityFromCache).toHaveBeenCalledWith('local-1');
  });

  it('drainPendingMutations para na primeira ApiError(0), preservando a ordem do restante', async () => {
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-1',
      payload: { name: 'A', date: '2026-01-01' },
    });
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-2',
      payload: { name: 'B', date: '2026-01-02' },
    });

    (createActivity as jest.Mock).mockRejectedValueOnce(new ApiError(0, 'sem conexão'));

    await drainPendingMutations('token-1');

    const remaining = await getPendingMutations('t1');
    expect(remaining).toHaveLength(2);
    expect(remaining[0].localId).toBe('local-1');
    expect(createActivity).toHaveBeenCalledTimes(1);
  });

  it('descarta mutação quando o servidor rejeita por motivo real (não status 0)', async () => {
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-1',
      payload: { name: 'A', date: '2026-01-01' },
    });

    (createActivity as jest.Mock).mockRejectedValueOnce(new ApiError(422, 'inválido'));

    await drainPendingMutations('token-1');

    await expect(getPendingMutations('t1')).resolves.toEqual([]);
    // O item local de uma criação recusada sai do cache, senão fica órfão.
    expect(removeActivityFromCache).toHaveBeenCalledWith('local-1');
  });

  it('preserva a fila quando o token é recusado (401)', async () => {
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-1',
      payload: { name: 'A', date: '2026-01-01' },
    });

    (createActivity as jest.Mock).mockRejectedValueOnce(new ApiError(401, 'Token expirado'));

    await drainPendingMutations('token-1');

    await expect(getPendingMutations('t1')).resolves.toHaveLength(1);
    expect(removeActivityFromCache).not.toHaveBeenCalled();
  });

  it('resolve create→update do mesmo localId para o id real do servidor ao drenar', async () => {
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-1',
      payload: { name: 'A', date: '2026-01-01' },
    });
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'update',
      localId: 'local-1',
      payload: { name: 'A editada', date: '2026-01-01' },
    });

    (createActivity as jest.Mock).mockResolvedValue({ id: 'real-1', tripId: 't1', name: 'A' });
    (updateActivity as jest.Mock).mockResolvedValue({ id: 'real-1', tripId: 't1', name: 'A editada' });

    await drainPendingMutations('token-1');

    expect(updateActivity).toHaveBeenCalledWith('token-1', 't1', 'real-1', { name: 'A editada', date: '2026-01-01' });
    await expect(getPendingMutations('t1')).resolves.toEqual([]);
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['trips', 't1'] });
  });

  it('cria a viagem offline primeiro e remapeia o tripId dos itens criados dentro dela', async () => {
    const tripPayload = { name: 'Lisboa', destination: 'Lisboa', startDate: '2026-12-01', endDate: '2026-12-05' };
    await enqueueMutation({
      tripId: 'local-trip',
      entityType: 'trip',
      operation: 'create',
      localId: 'local-trip',
      payload: tripPayload,
    });
    await enqueueMutation({
      tripId: 'local-trip',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-act',
      payload: { name: 'A', date: '2026-12-02' },
    });

    const createdTrip = { id: 'real-trip', name: 'Lisboa' };
    (createTrip as jest.Mock).mockResolvedValue(createdTrip);
    (createActivity as jest.Mock).mockResolvedValue({ id: 'real-act', tripId: 'real-trip', name: 'A' });

    await drainPendingMutations('token-1');

    expect(createTrip).toHaveBeenCalledWith('token-1', tripPayload, 'local-trip');
    expect(replaceLocalTrip).toHaveBeenCalledWith('local-trip', createdTrip);
    expect(resolveSyncedId('local-trip')).toBe('real-trip');
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['trips', 'local-trip'] });
    expect(createActivity).toHaveBeenCalledWith(
      'token-1',
      'real-trip',
      { name: 'A', date: '2026-12-02' },
      'local-act',
    );
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['trips'], exact: true });
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['trips', 'real-trip'] });
  });

  it('descarta a viagem local e seus itens quando o servidor rejeita a criação', async () => {
    await enqueueMutation({
      tripId: 'local-trip',
      entityType: 'trip',
      operation: 'create',
      localId: 'local-trip',
      payload: { name: '' },
    });
    await enqueueMutation({
      tripId: 'local-trip',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-act',
      payload: { name: 'A', date: '2026-12-02' },
    });

    (createTrip as jest.Mock).mockRejectedValueOnce(new ApiError(422, 'inválido'));

    await drainPendingMutations('token-1');

    expect(createActivity).not.toHaveBeenCalled();
    expect(removeTripFromCache).toHaveBeenCalledWith('local-trip');
    await expect(getPendingMutations('local-trip')).resolves.toEqual([]);
  });

  it('queueTripDeletion descarta pendências da viagem, limpa o cache e envia o DELETE ao drenar', async () => {
    await enqueueMutation({
      tripId: 'trip-1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-act',
      payload: { name: 'A', date: '2026-12-02' },
    });

    await queueTripDeletion('trip-1');

    expect(removeTripFromCache).toHaveBeenCalledWith('trip-1');
    const pending = await getPendingMutations('trip-1');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ entityType: 'trip', operation: 'delete' });

    (deleteTrip as jest.Mock).mockResolvedValue(undefined);
    await drainPendingMutations('token-1');

    expect(createActivity).not.toHaveBeenCalled();
    expect(deleteTrip).toHaveBeenCalledWith('token-1', 'trip-1');
    await expect(getPendingMutations('trip-1')).resolves.toEqual([]);
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['trips'], exact: true });
  });

  it('marca "sincronizando" só enquanto envia alterações e notifica a UI', async () => {
    const statuses: boolean[] = [];
    const unsubscribe = subscribeSyncStatus(() => statuses.push(getIsSyncing()));

    await drainPendingMutations('token-1');
    expect(statuses).toEqual([]);

    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-1',
      payload: { name: 'A', date: '2026-01-01' },
    });
    let syncingDuringRequest = false;
    (createActivity as jest.Mock).mockImplementation(async () => {
      syncingDuringRequest = getIsSyncing();
      return { id: 'real-1', tripId: 't1', name: 'A' };
    });

    await drainPendingMutations('token-1');

    expect(syncingDuringRequest).toBe(true);
    expect(statuses).toEqual([true, false]);
    expect(getIsSyncing()).toBe(false);
    unsubscribe();
  });

  it('descarta a edição de um item cuja criação foi recusada, sem travar a fila', async () => {
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-1',
      payload: { name: 'A', date: '2026-01-01' },
    });
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'update',
      localId: 'local-1',
      payload: { name: 'A editada', date: '2026-01-01' },
    });
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-2',
      payload: { name: 'B', date: '2026-01-02' },
    });

    (createActivity as jest.Mock)
      .mockRejectedValueOnce(new ApiError(422, 'inválido'))
      .mockResolvedValueOnce({ id: 'real-2', tripId: 't1', name: 'B' });
    (updateActivity as jest.Mock).mockRejectedValueOnce(new UnsyncedEntityError());

    await drainPendingMutations('token-1');

    expect(createActivity).toHaveBeenCalledTimes(2);
    await expect(getPendingMutations('t1')).resolves.toEqual([]);
  });

  it('resolve para o id real uma edição enfileirada depois que a criação já subiu', async () => {
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-1',
      payload: { name: 'A', date: '2026-01-01' },
    });
    (createActivity as jest.Mock).mockResolvedValue({ id: 'real-1', tripId: 't1', name: 'A' });
    await drainPendingMutations('token-1');

    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'update',
      localId: 'local-1',
      payload: { name: 'A editada', date: '2026-01-01' },
    });
    (updateActivity as jest.Mock).mockResolvedValue({ id: 'real-1', tripId: 't1', name: 'A editada' });
    await drainPendingMutations('token-1');

    expect(updateActivity).toHaveBeenCalledWith('token-1', 't1', 'real-1', {
      name: 'A editada',
      date: '2026-01-01',
    });
  });

  it('mantém a criação na fila quando o servidor ainda processa a tentativa original (409)', async () => {
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-1',
      payload: { name: 'A', date: '2026-01-01' },
    });
    (createActivity as jest.Mock).mockRejectedValueOnce(
      new ApiError(409, 'Requisição original ainda em processamento'),
    );

    await drainPendingMutations('token-1');

    await expect(getPendingMutations('t1')).resolves.toHaveLength(1);
    expect(removeActivityFromCache).not.toHaveBeenCalled();
  });

  it('não drena duas vezes em paralelo: a segunda chamada aguarda a mesma drenagem', async () => {
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'create',
      localId: 'local-1',
      payload: { name: 'A', date: '2026-01-01' },
    });

    (createActivity as jest.Mock).mockResolvedValue({ id: 'real-1', tripId: 't1', name: 'A' });

    const first = drainPendingMutations('token-1');
    const second = drainPendingMutations('token-1');
    expect(second).toBe(first);
    await second;

    expect(createActivity).toHaveBeenCalledTimes(1);
    await expect(getPendingMutations('t1')).resolves.toEqual([]);
  });

  it('generateLocalId gera ids com o prefixo local', () => {
    expect(generateLocalId()).toMatch(/^local-uuid-/);
  });

  it('não drena sem token', async () => {
    (getDatabase as jest.Mock).mockClear(); // o beforeEach já usou o banco

    await expect(drainPendingMutations(null)).resolves.toBeUndefined();
    expect(getDatabase).not.toHaveBeenCalled();
  });

  it('sincroniza a edição de uma viagem já existente no servidor', async () => {
    await enqueueMutation({
      tripId: 't1',
      entityType: 'trip',
      operation: 'update',
      localId: 't1',
      payload: { name: 'Grécia 2' },
    });
    const updated = { id: 't1', name: 'Grécia 2' };
    (updateTrip as jest.Mock).mockResolvedValue(updated);

    await drainPendingMutations('token-1');

    expect(updateTrip).toHaveBeenCalledWith('token-1', 't1', { name: 'Grécia 2' });
    expect(upsertTripToCache).toHaveBeenCalledWith(updated);
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['trips'], exact: true });
    await expect(getPendingMutations('t1')).resolves.toEqual([]);
  });

  it('sincroniza a exclusão de uma atividade', async () => {
    await enqueueMutation({
      tripId: 't1',
      entityType: 'activity',
      operation: 'delete',
      localId: 'a1',
      payload: null,
    });

    await drainPendingMutations('token-1');

    expect(deleteActivity).toHaveBeenCalledWith('token-1', 't1', 'a1');
    expect(removeActivityFromCache).toHaveBeenCalledWith('a1');
  });

  it.each([
    {
      entityType: 'expense' as const,
      create: createExpense,
      update: updateExpense,
      remove: deleteExpense,
      upsertCache: upsertExpenseToCache,
      removeCache: removeExpenseFromCache,
    },
    {
      entityType: 'info' as const,
      create: createInfo,
      update: updateInfo,
      remove: deleteInfo,
      upsertCache: upsertInfoToCache,
      removeCache: removeInfoFromCache,
    },
  ])(
    'sincroniza criação, edição e exclusão de $entityType na ordem da fila',
    async ({ entityType, create, update, remove, upsertCache, removeCache }) => {
      await enqueueMutation({ tripId: 't1', entityType, operation: 'create', localId: 'local-1', payload: { v: 1 } });
      await enqueueMutation({ tripId: 't1', entityType, operation: 'update', localId: 'local-1', payload: { v: 2 } });
      await enqueueMutation({ tripId: 't1', entityType, operation: 'delete', localId: 'local-1', payload: null });

      (create as jest.Mock).mockResolvedValue({ id: 'real-1', tripId: 't1', v: 1 });
      (update as jest.Mock).mockResolvedValue({ id: 'real-1', tripId: 't1', v: 2 });

      await drainPendingMutations('token-1');

      expect(create).toHaveBeenCalledWith('token-1', 't1', { v: 1 }, 'local-1');
      expect(removeCache).toHaveBeenCalledWith('local-1');
      expect(upsertCache).toHaveBeenCalledWith({ id: 'real-1', tripId: 't1', v: 1 });
      expect(update).toHaveBeenCalledWith('token-1', 't1', 'real-1', { v: 2 });
      expect(upsertCache).toHaveBeenCalledWith({ id: 'real-1', tripId: 't1', v: 2 });
      expect(remove).toHaveBeenCalledWith('token-1', 't1', 'real-1');
      expect(removeCache).toHaveBeenCalledWith('real-1');
      expect(resolveSyncedId('local-1')).toBe('real-1');
      await expect(getPendingMutations('t1')).resolves.toEqual([]);
    },
  );

  it.each([
    ['expense' as const, removeExpenseFromCache],
    ['info' as const, removeInfoFromCache],
  ])('discardLocalEntity limpa o cache de %s', async (entityType, removeCache) => {
    await discardLocalEntity(entityType, 'local-9');

    expect(removeCache).toHaveBeenCalledWith('local-9');
  });

  it('discardLocalEntity limpa o cache mesmo com o SQLite indisponível', async () => {
    (getDatabase as jest.Mock).mockRejectedValue(new Error('sqlite indisponível'));

    await expect(discardLocalEntity('trip', 'local-t')).resolves.toBeUndefined();
    expect(removeTripFromCache).toHaveBeenCalledWith('local-t');
  });

  it('queueTripDeletion ainda limpa o cache quando o SQLite falha', async () => {
    (getDatabase as jest.Mock).mockRejectedValue(new Error('sqlite indisponível'));

    await expect(queueTripDeletion('t1')).resolves.toBeUndefined();
    expect(removeTripFromCache).toHaveBeenCalledWith('t1');
  });
});

describe('syncQueue — consultas à fila', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function dbWith(overrides: Record<string, jest.Mock>) {
    (getDatabase as jest.Mock).mockResolvedValue(overrides);
  }

  it('getPendingTripDeletionIds devolve as viagens com exclusão pendente', async () => {
    const getAllAsync = jest.fn().mockResolvedValue([{ tripId: 't1' }, { tripId: 't2' }]);
    dbWith({ getAllAsync });

    await expect(getPendingTripDeletionIds()).resolves.toEqual(new Set(['t1', 't2']));
    expect(getAllAsync.mock.calls[0][0]).toMatch(/entityType = 'trip' AND operation = 'delete'/);
  });

  it('countPendingMutations devolve o total da fila', async () => {
    dbWith({ getFirstAsync: jest.fn().mockResolvedValue({ total: 3 }) });

    await expect(countPendingMutations()).resolves.toBe(3);
  });

  it('countPendingMutations devolve 0 quando a consulta não traz linha', async () => {
    dbWith({ getFirstAsync: jest.fn().mockResolvedValue(null) });

    await expect(countPendingMutations()).resolves.toBe(0);
  });

  it('hasPendingMutationsForTrip consulta pela viagem', async () => {
    const getFirstAsync = jest.fn().mockResolvedValueOnce({ id: 'm1' }).mockResolvedValueOnce(null);
    dbWith({ getFirstAsync });

    await expect(hasPendingMutationsForTrip('t1')).resolves.toBe(true);
    await expect(hasPendingMutationsForTrip('t2')).resolves.toBe(false);
    expect(getFirstAsync).toHaveBeenCalledWith(expect.stringContaining('WHERE tripId = ?'), ['t1']);
  });

  it('hasPendingMutations indica se há qualquer pendência', async () => {
    dbWith({ getFirstAsync: jest.fn().mockResolvedValueOnce({ id: 'm1' }).mockResolvedValueOnce(null) });

    await expect(hasPendingMutations()).resolves.toBe(true);
    await expect(hasPendingMutations()).resolves.toBe(false);
  });

  it.each([
    ['getPendingTripDeletionIds', () => getPendingTripDeletionIds(), new Set()],
    ['countPendingMutations', () => countPendingMutations(), 0],
    ['hasPendingMutationsForTrip', () => hasPendingMutationsForTrip('t1'), false],
    ['hasPendingMutations', () => hasPendingMutations(), false],
  ])('%s não propaga erro do SQLite', async (_name, run, expected) => {
    (getDatabase as jest.Mock).mockRejectedValue(new Error('sqlite indisponível'));

    await expect(run()).resolves.toEqual(expected);
  });
});
