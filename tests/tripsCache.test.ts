import { getDatabase } from '@/services/database';
import {
  clearTripsCache,
  getCachedTripById,
  getCachedTrips,
  getLocalOnlyTrips,
  removeTripFromCache,
  replaceLocalTrip,
  saveTripsToCache,
  upsertTripToCache,
} from '@/services/tripsCache';

jest.mock('@/services/database', () => ({
  getDatabase: jest.fn(),
}));

const trip = {
  id: 't1',
  userId: 'u1',
  name: 'Grécia',
  destination: 'Atenas',
  latitude: null,
  longitude: null,
  startDate: '2026-01-01',
  endDate: '2026-01-10',
  budget: '5000',
  currency: 'BRL' as const,
  numberOfPeople: 2,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('tripsCache — nunca propaga erro de SQLite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getDatabase as jest.Mock).mockRejectedValue(new Error('sqlite indisponível'));
  });

  it('getCachedTrips resolve [] em falha', async () => {
    await expect(getCachedTrips()).resolves.toEqual([]);
  });

  it('getCachedTripById resolve null em falha', async () => {
    await expect(getCachedTripById('t1')).resolves.toBeNull();
  });

  it('saveTripsToCache resolve undefined em falha', async () => {
    await expect(saveTripsToCache([trip])).resolves.toBeUndefined();
  });

  it('clearTripsCache resolve undefined em falha', async () => {
    await expect(clearTripsCache()).resolves.toBeUndefined();
  });
});

describe('tripsCache — comportamento com banco saudável', () => {
  it('getCachedTripById filtra pela lista completa de trips', async () => {
    const db = { getAllAsync: jest.fn().mockResolvedValue([trip]) };
    (getDatabase as jest.Mock).mockResolvedValue(db);

    await expect(getCachedTripById('t1')).resolves.toEqual(trip);
    await expect(getCachedTripById('inexistente')).resolves.toBeNull();
  });
});

describe('tripsCache — escrita no SQLite', () => {
  function healthyDb() {
    const db = {
      getAllAsync: jest.fn().mockResolvedValue([]),
      runAsync: jest.fn().mockResolvedValue(undefined),
      withTransactionAsync: jest.fn(async (task: () => Promise<void>) => task()),
    };
    (getDatabase as jest.Mock).mockResolvedValue(db);
    return db;
  }

  const tripParams = [
    't1',
    'u1',
    'Grécia',
    'Atenas',
    '2026-01-01',
    '2026-01-10',
    '5000',
    'BRL',
    2,
    '2026-01-01T00:00:00.000Z',
    '2026-01-01T00:00:00.000Z',
  ];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('getLocalOnlyTrips busca só as viagens com id local', async () => {
    const db = healthyDb();
    db.getAllAsync.mockResolvedValue([{ ...trip, id: 'local-1' }]);

    await expect(getLocalOnlyTrips()).resolves.toEqual([{ ...trip, id: 'local-1' }]);
    expect(db.getAllAsync.mock.calls[0][0]).toMatch(/WHERE id LIKE 'local-%'/);
  });

  it('saveTripsToCache troca as viagens do servidor e preserva as locais, numa transação', async () => {
    const db = healthyDb();

    await saveTripsToCache([trip, { ...trip, id: 't2' }]);

    expect(db.withTransactionAsync).toHaveBeenCalledTimes(1);
    expect(db.runAsync.mock.calls[0][0]).toBe("DELETE FROM trips WHERE id NOT LIKE 'local-%'");
    expect(db.runAsync).toHaveBeenCalledWith(expect.stringMatching(/^INSERT INTO trips/), tripParams);
    expect(db.runAsync).toHaveBeenCalledTimes(3);
  });

  it('upsertTripToCache grava a viagem com INSERT OR REPLACE', async () => {
    const db = healthyDb();

    await upsertTripToCache(trip);

    expect(db.runAsync).toHaveBeenCalledWith(
      expect.stringMatching(/^INSERT OR REPLACE INTO trips/),
      tripParams,
    );
  });

  it('removeTripFromCache apaga a viagem e tudo que pertence a ela', async () => {
    const db = healthyDb();

    await removeTripFromCache('t1');

    expect(db.runAsync.mock.calls).toEqual([
      ['DELETE FROM activities WHERE tripId = ?', ['t1']],
      ['DELETE FROM expenses WHERE tripId = ?', ['t1']],
      ['DELETE FROM infos WHERE tripId = ?', ['t1']],
      ['DELETE FROM trips WHERE id = ?', ['t1']],
    ]);
  });

  it('replaceLocalTrip troca o id local pelo do servidor em todas as tabelas', async () => {
    const db = healthyDb();

    await replaceLocalTrip('local-1', trip);

    const sql = db.runAsync.mock.calls.map(([query, params]) => [query, params]);
    expect(sql[0]).toEqual(['DELETE FROM trips WHERE id = ?', ['local-1']]);
    expect(sql[1]).toEqual([expect.stringMatching(/^INSERT OR REPLACE INTO trips/), tripParams]);
    expect(sql.slice(2)).toEqual([
      ['UPDATE activities SET tripId = ? WHERE tripId = ?', ['t1', 'local-1']],
      ['UPDATE expenses SET tripId = ? WHERE tripId = ?', ['t1', 'local-1']],
      ['UPDATE infos SET tripId = ? WHERE tripId = ?', ['t1', 'local-1']],
      ['UPDATE pending_mutations SET tripId = ? WHERE tripId = ?', ['t1', 'local-1']],
    ]);
  });

  it('clearTripsCache apaga todas as viagens', async () => {
    const db = healthyDb();

    await clearTripsCache();

    expect(db.runAsync).toHaveBeenCalledWith('DELETE FROM trips');
  });

  it.each([
    ['getLocalOnlyTrips', () => getLocalOnlyTrips(), []],
    ['upsertTripToCache', () => upsertTripToCache(trip), undefined],
    ['removeTripFromCache', () => removeTripFromCache('t1'), undefined],
    ['replaceLocalTrip', () => replaceLocalTrip('local-1', trip), undefined],
  ])('%s não propaga erro do SQLite', async (_name, run, expected) => {
    (getDatabase as jest.Mock).mockRejectedValue(new Error('sqlite indisponível'));

    await expect(run()).resolves.toEqual(expected);
  });
});
