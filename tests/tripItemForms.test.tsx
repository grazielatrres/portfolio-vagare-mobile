import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ToastProvider } from '@/contexts/ToastContext';
import { useCreateActivityMutation } from '@/hooks/useCreateActivityMutation';
import { useCreateExpenseMutation } from '@/hooks/useCreateExpenseMutation';
import { useDeleteActivityMutation } from '@/hooks/useDeleteActivityMutation';
import { useDeleteExpenseMutation } from '@/hooks/useDeleteExpenseMutation';
import { useUpdateActivityMutation } from '@/hooks/useUpdateActivityMutation';
import { useUpdateExpenseMutation } from '@/hooks/useUpdateExpenseMutation';
import { ActivityCard } from '@/screens/TripDetail/components/ActivityCard';
import { AddActivityForm } from '@/screens/TripDetail/components/AddActivityForm';
import { ExpenseCard } from '@/screens/TripDetail/components/ExpenseCard';
import { ExpenseForm } from '@/screens/TripDetail/components/ExpenseForm';
import { ApiError } from '@/services/api';
import { formatAmountFromDigits } from '@/utils/currency';
import { buildActivity, buildExpense, buildTrip } from './helpers/fixtures';

jest.mock('@/hooks/useCreateExpenseMutation', () => ({ useCreateExpenseMutation: jest.fn() }));
jest.mock('@/hooks/useUpdateExpenseMutation', () => ({ useUpdateExpenseMutation: jest.fn() }));
jest.mock('@/hooks/useDeleteExpenseMutation', () => ({ useDeleteExpenseMutation: jest.fn() }));
jest.mock('@/hooks/useCreateActivityMutation', () => ({ useCreateActivityMutation: jest.fn() }));
jest.mock('@/hooks/useUpdateActivityMutation', () => ({ useUpdateActivityMutation: jest.fn() }));
jest.mock('@/hooks/useDeleteActivityMutation', () => ({ useDeleteActivityMutation: jest.fn() }));
jest.mock('@/services/geocoding', () => ({ searchPlaces: jest.fn().mockResolvedValue([]) }));

const trip = buildTrip();
const COST_PLACEHOLDER = formatAmountFromDigits('', trip.currency);

const create = { mutateAsync: jest.fn(), isPending: false };
const update = { mutateAsync: jest.fn(), isPending: false };
const remove = { mutate: jest.fn(), isPending: false };

function setup(ui: ReactElement) {
  return render(
    <SafeAreaProvider>
      <ToastProvider>{ui}</ToastProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  for (const hook of [useCreateExpenseMutation, useCreateActivityMutation]) {
    (hook as jest.Mock).mockReturnValue(create);
  }
  for (const hook of [useUpdateExpenseMutation, useUpdateActivityMutation]) {
    (hook as jest.Mock).mockReturnValue(update);
  }
  for (const hook of [useDeleteExpenseMutation, useDeleteActivityMutation]) {
    (hook as jest.Mock).mockReturnValue(remove);
  }
});

describe('ExpenseForm', () => {
  it('valida descrição e valor', async () => {
    await setup(<ExpenseForm trip={trip} onCancel={jest.fn()} onSuccess={jest.fn()} />);

    await fireEvent.press(screen.getByText('Adicionar'));

    expect(screen.getByText('Descrição é obrigatória')).toBeTruthy();
    expect(screen.getByText('Valor deve ser maior que zero')).toBeTruthy();
    expect(create.mutateAsync).not.toHaveBeenCalled();
  });

  it('cria o gasto com valor, moeda da viagem e categoria', async () => {
    const onSuccess = jest.fn();
    create.mutateAsync.mockResolvedValue(buildExpense());
    await setup(<ExpenseForm trip={trip} onCancel={jest.fn()} onSuccess={onSuccess} />);
    await fireEvent.press(screen.getByText('Adicionar'));

    await fireEvent.changeText(screen.getByPlaceholderText('Ex: Jantar no centro'), ' Jantar ');
    await fireEvent.changeText(screen.getByPlaceholderText(COST_PLACEHOLDER), '12000');
    expect(screen.queryByText('Descrição é obrigatória')).toBeNull();
    expect(screen.queryByText('Valor deve ser maior que zero')).toBeNull();
    await fireEvent.press(screen.getByText('Categoria'));
    await fireEvent.press(screen.getByText('Alimentação'));
    await fireEvent.press(screen.getByText('Adicionar'));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(create.mutateAsync).toHaveBeenCalledWith({
      description: 'Jantar',
      amount: 120,
      currency: 'BRL',
      category: 'Alimentação',
    });
  });

  it('edita um gasto existente', async () => {
    const onSuccess = jest.fn();
    update.mutateAsync.mockResolvedValue(buildExpense());
    await setup(
      <ExpenseForm trip={trip} expense={buildExpense()} onCancel={jest.fn()} onSuccess={onSuccess} />,
    );

    expect(screen.getByText('Editar gasto')).toBeTruthy();
    await fireEvent.changeText(screen.getByDisplayValue('Jantar'), 'Jantar na praia');
    await fireEvent.press(screen.getByText('Salvar'));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(update.mutateAsync).toHaveBeenCalledWith({
      id: 'expense-1',
      payload: { description: 'Jantar na praia', amount: 120, currency: 'BRL', category: 'Alimentação' },
    });
  });

  it.each([
    [false, new ApiError(400, 'Valor inválido'), 'Valor inválido'],
    [false, new Error('x'), 'Não foi possível adicionar o gasto.'],
    [true, new Error('x'), 'Não foi possível salvar o gasto.'],
  ])('mostra o erro ao salvar (edição: %s)', async (isEdit, error, message) => {
    create.mutateAsync.mockRejectedValue(error);
    update.mutateAsync.mockRejectedValue(error);
    await setup(
      <ExpenseForm
        trip={trip}
        expense={isEdit ? buildExpense() : undefined}
        onCancel={jest.fn()}
        onSuccess={jest.fn()}
      />,
    );
    if (!isEdit) {
      await fireEvent.changeText(screen.getByPlaceholderText('Ex: Jantar no centro'), 'Jantar');
      await fireEvent.changeText(screen.getByPlaceholderText(COST_PLACEHOLDER), '500');
    }

    await fireEvent.press(screen.getByText(isEdit ? 'Salvar' : 'Adicionar'));

    expect(await screen.findByText(message)).toBeTruthy();
  });
});

describe('ExpenseCard', () => {
  it('mostra o gasto e abre o formulário de edição', async () => {
    await setup(<ExpenseCard trip={trip} expense={buildExpense()} />);

    expect(screen.getByText('Jantar')).toBeTruthy();
    expect(screen.getByText('Alimentação')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Editar Jantar'));
    expect(screen.getByText('Editar gasto')).toBeTruthy();

    await fireEvent.press(screen.getByText('Cancelar'));
    expect(screen.getByLabelText('Editar Jantar')).toBeTruthy();
  });

  it('volta ao card depois de salvar a edição', async () => {
    update.mutateAsync.mockResolvedValue(buildExpense());
    await setup(<ExpenseCard trip={trip} expense={buildExpense()} />);

    await fireEvent.press(screen.getByLabelText('Editar Jantar'));
    await fireEvent.press(screen.getByText('Salvar'));

    await waitFor(() => expect(screen.getByLabelText('Editar Jantar')).toBeTruthy());
  });

  it('pede confirmação antes de excluir', async () => {
    await setup(<ExpenseCard trip={trip} expense={buildExpense({ category: null })} />);

    await fireEvent.press(screen.getByLabelText('Excluir Jantar'));
    expect(screen.getByText('Excluir gasto?')).toBeTruthy();
    await fireEvent.press(screen.getByText('Excluir'));

    expect(remove.mutate).toHaveBeenCalledWith('expense-1', expect.any(Object));
  });
});

describe('AddActivityForm', () => {
  it('valida nome e horário', async () => {
    await setup(<AddActivityForm trip={trip} onCancel={jest.fn()} onSuccess={jest.fn()} />);

    await fireEvent.changeText(screen.getByPlaceholderText('00:00'), '99');
    await fireEvent.press(screen.getByText('Adicionar'));

    expect(screen.getByText('Nome é obrigatório')).toBeTruthy();
    expect(screen.getByText('Horário inválido. Use o formato HH:mm')).toBeTruthy();
    expect(create.mutateAsync).not.toHaveBeenCalled();
  });

  it('cria a atividade no primeiro dia da viagem com período, categoria e custo', async () => {
    const onSuccess = jest.fn();
    create.mutateAsync.mockResolvedValue(buildActivity());
    await setup(<AddActivityForm trip={trip} onCancel={jest.fn()} onSuccess={onSuccess} />);
    await fireEvent.press(screen.getByText('Adicionar'));

    await fireEvent.changeText(screen.getByPlaceholderText('Ex: Red Beach'), 'Red Beach');
    expect(screen.queryByText('Nome é obrigatório')).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText('00:00'), '0930');
    expect(screen.getByText('Período: Manhã')).toBeTruthy();
    await fireEvent.press(screen.getByText('Categoria'));
    await fireEvent.press(screen.getByText('Natureza'));
    await fireEvent.changeText(screen.getByPlaceholderText(COST_PLACEHOLDER), '5000');
    await fireEvent.changeText(screen.getByPlaceholderText('Ex: Oia, Santorini'), 'Oia');
    await fireEvent.changeText(
      screen.getByPlaceholderText('Ex: Jantar com vista do pôr do sol'),
      ' Levar protetor ',
    );
    await fireEvent.press(screen.getByText('Adicionar'));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(screen.getByText('Dia 1 da viagem')).toBeTruthy();
    expect(create.mutateAsync).toHaveBeenCalledWith({
      name: 'Red Beach',
      date: '2026-09-01',
      time: '09:30',
      period: 'manha',
      category: 'Natureza',
      estimatedCost: 50,
      location: 'Oia',
      description: 'Levar protetor',
    });
  });

  it('edita uma atividade existente mantendo os dados', async () => {
    const onSuccess = jest.fn();
    update.mutateAsync.mockResolvedValue(buildActivity());
    await setup(
      <AddActivityForm
        trip={trip}
        activity={buildActivity()}
        onCancel={jest.fn()}
        onSuccess={onSuccess}
      />,
    );

    expect(screen.getByText('Editar atividade')).toBeTruthy();
    await fireEvent.press(screen.getByText('Salvar'));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(update.mutateAsync).toHaveBeenCalledWith({
      id: 'activity-1',
      payload: expect.objectContaining({
        name: 'Visita à Acrópole',
        date: '2026-09-02',
        time: '09:00',
        estimatedCost: 50,
        location: 'Acrópole de Atenas',
      }),
    });
  });

  it.each([
    [false, new ApiError(400, 'Data fora da viagem'), 'Data fora da viagem'],
    [false, new Error('x'), 'Não foi possível adicionar a atividade.'],
    [true, new Error('x'), 'Não foi possível salvar a atividade.'],
  ])('mostra o erro ao salvar (edição: %s)', async (isEdit, error, message) => {
    create.mutateAsync.mockRejectedValue(error);
    update.mutateAsync.mockRejectedValue(error);
    await setup(
      <AddActivityForm
        trip={trip}
        activity={isEdit ? buildActivity() : undefined}
        onCancel={jest.fn()}
        onSuccess={jest.fn()}
      />,
    );
    if (!isEdit) {
      await fireEvent.changeText(screen.getByPlaceholderText('Ex: Red Beach'), 'Red Beach');
    }

    await fireEvent.press(screen.getByText(isEdit ? 'Salvar' : 'Adicionar'));

    expect(await screen.findByText(message)).toBeTruthy();
  });
});

describe('ActivityCard', () => {
  it('mostra horário, local, custo, descrição, período e categoria', async () => {
    await setup(
      <ActivityCard trip={trip} activity={buildActivity({ description: 'Chegar cedo' })} />,
    );

    expect(screen.getByText('Visita à Acrópole')).toBeTruthy();
    expect(screen.getByText('09:00')).toBeTruthy();
    expect(screen.getByText('Acrópole de Atenas')).toBeTruthy();
    expect(screen.getByText('Chegar cedo')).toBeTruthy();
    expect(screen.getByText('Manhã')).toBeTruthy();
    expect(screen.getByText('Passeio guiado')).toBeTruthy();
  });

  it('mostra só o nome quando não há detalhes', async () => {
    await setup(
      <ActivityCard
        trip={trip}
        activity={buildActivity({
          time: null,
          location: null,
          estimatedCost: null,
          period: null,
          category: null,
        })}
      />,
    );

    expect(screen.getByText('Visita à Acrópole')).toBeTruthy();
    expect(screen.queryByText('Manhã')).toBeNull();
  });

  it('abre a edição e volta ao card ao cancelar', async () => {
    await setup(<ActivityCard trip={trip} activity={buildActivity()} />);

    await fireEvent.press(screen.getByLabelText('Editar Visita à Acrópole'));
    expect(screen.getByText('Editar atividade')).toBeTruthy();

    await fireEvent.press(screen.getByText('Cancelar'));
    expect(screen.getByLabelText('Editar Visita à Acrópole')).toBeTruthy();
  });

  it('volta ao card depois de salvar a edição', async () => {
    update.mutateAsync.mockResolvedValue(buildActivity());
    await setup(<ActivityCard trip={trip} activity={buildActivity()} />);

    await fireEvent.press(screen.getByLabelText('Editar Visita à Acrópole'));
    await fireEvent.press(screen.getByText('Salvar'));

    await waitFor(() =>
      expect(screen.getByLabelText('Editar Visita à Acrópole')).toBeTruthy(),
    );
  });

  it('exclui depois de confirmar', async () => {
    await setup(<ActivityCard trip={trip} activity={buildActivity()} />);

    await fireEvent.press(screen.getByLabelText('Excluir Visita à Acrópole'));
    await fireEvent.press(screen.getByText('Excluir'));

    expect(remove.mutate).toHaveBeenCalledWith('activity-1', expect.any(Object));
  });
});
