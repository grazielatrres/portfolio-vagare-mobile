import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useCreateTripMutation } from '@/hooks/useCreateTripMutation';
import { useUpdateTripMutation } from '@/hooks/useUpdateTripMutation';
import { CreateTrip, EditTrip } from '@/screens/TripForm';
import { ApiError } from '@/services/api';
import { formatAmountFromDigits } from '@/utils/currency';
import { buildTrip } from './helpers/fixtures';

jest.mock('@/hooks/useCreateTripMutation', () => ({ useCreateTripMutation: jest.fn() }));
jest.mock('@/hooks/useUpdateTripMutation', () => ({ useUpdateTripMutation: jest.fn() }));

// O calendário e o autocomplete têm testes próprios; aqui só importa o que o
// formulário faz com o período e o lugar escolhidos.
jest.mock('@/components', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories must use require, not import, to work with hoisting
  const { createElement: h } = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories must use require, not import, to work with hoisting
  const { Pressable, Text, TextInput, View } = require('react-native');
  const button = (label: string, onPress: () => void) =>
    h(Pressable, { onPress }, h(Text, null, label));

  return {
    ...jest.requireActual('@/components'),
    DateRangeField: ({ onChange, error }: { onChange: (s: Date, e: Date) => void; error?: string }) =>
      h(
        View,
        null,
        button('Escolher 01/09 a 10/09', () => onChange(new Date(2026, 8, 1), new Date(2026, 8, 10))),
        button('Escolher período invertido', () =>
          onChange(new Date(2026, 8, 10), new Date(2026, 8, 1)),
        ),
        error ? h(Text, null, error) : null,
      ),
    DestinationField: ({
      value,
      onChangeText,
      onSelectPlace,
      error,
    }: {
      value: string;
      onChangeText: (text: string) => void;
      onSelectPlace: (place: { label: string; latitude: number; longitude: number }) => void;
      error?: string;
    }) =>
      h(
        View,
        null,
        h(TextInput, { placeholder: 'Destino', value, onChangeText }),
        button('Sugestão Lisboa', () =>
          onSelectPlace({ label: 'Lisboa, Portugal', latitude: 38.72, longitude: -9.14 }),
        ),
        error ? h(Text, null, error) : null,
      ),
  };
});

const BUDGET_PLACEHOLDER = formatAmountFromDigits('', 'BRL');
const mutation = { mutateAsync: jest.fn(), isPending: false };

function setup(ui: ReactElement) {
  return render(<SafeAreaProvider>{ui}</SafeAreaProvider>);
}

beforeEach(() => {
  jest.clearAllMocks();
  mutation.isPending = false;
  (useCreateTripMutation as jest.Mock).mockReturnValue(mutation);
  (useUpdateTripMutation as jest.Mock).mockReturnValue(mutation);
});

describe('CreateTrip', () => {
  it('exige nome, destino e período', async () => {
    await setup(<CreateTrip />);

    await fireEvent.press(screen.getByText('Criar viagem'));

    expect(screen.getByText('Nome é obrigatório')).toBeTruthy();
    expect(screen.getByText('Destino é obrigatório')).toBeTruthy();
    expect(screen.getByText('Selecione o período da viagem')).toBeTruthy();
    expect(mutation.mutateAsync).not.toHaveBeenCalled();
  });

  it('recusa término antes do início e número de pessoas zero', async () => {
    await setup(<CreateTrip />);
    await fireEvent.changeText(screen.getByPlaceholderText('Ex: Férias de verão'), 'Portugal');
    await fireEvent.changeText(screen.getByPlaceholderText('Destino'), 'Lisboa');
    await fireEvent.press(screen.getByText('Escolher período invertido'));
    await fireEvent.changeText(screen.getByPlaceholderText('Ex: 2'), '0');

    await fireEvent.press(screen.getByText('Criar viagem'));

    expect(
      screen.getByText('A data de término deve ser igual ou posterior à data de início'),
    ).toBeTruthy();
    expect(screen.getByText('Número de pessoas deve ser pelo menos 1')).toBeTruthy();
    expect(mutation.mutateAsync).not.toHaveBeenCalled();
  });

  it('cria a viagem com o lugar sugerido, período, orçamento e pessoas', async () => {
    const onCreated = jest.fn();
    mutation.mutateAsync.mockResolvedValue(buildTrip());
    await setup(<CreateTrip onCreated={onCreated} />);
    await fireEvent.press(screen.getByText('Criar viagem'));

    await fireEvent.changeText(screen.getByPlaceholderText('Ex: Férias de verão'), ' Portugal ');
    await fireEvent.press(screen.getByText('Sugestão Lisboa'));
    await fireEvent.press(screen.getByText('Escolher 01/09 a 10/09'));
    await fireEvent.changeText(screen.getByPlaceholderText(BUDGET_PLACEHOLDER), '500000');
    await fireEvent.changeText(screen.getByPlaceholderText('Ex: 2'), '2 pessoas');
    expect(screen.queryByText('Nome é obrigatório')).toBeNull();
    expect(screen.queryByText('Destino é obrigatório')).toBeNull();
    expect(screen.queryByText('Selecione o período da viagem')).toBeNull();

    await fireEvent.press(screen.getByText('Criar viagem'));

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(mutation.mutateAsync).toHaveBeenCalledWith({
      name: 'Portugal',
      destination: 'Lisboa, Portugal',
      latitude: 38.72,
      longitude: -9.14,
      startDate: '2026-09-01',
      endDate: '2026-09-10',
      budget: 5000,
      currency: 'BRL',
      numberOfPeople: 2,
    });
  });

  it('descarta as coordenadas quando o destino é digitado à mão', async () => {
    mutation.mutateAsync.mockResolvedValue(buildTrip());
    await setup(<CreateTrip />);
    await fireEvent.changeText(screen.getByPlaceholderText('Ex: Férias de verão'), 'Portugal');
    await fireEvent.press(screen.getByText('Sugestão Lisboa'));
    await fireEvent.changeText(screen.getByPlaceholderText('Destino'), 'Lisboa centro');
    await fireEvent.press(screen.getByText('Escolher 01/09 a 10/09'));

    await fireEvent.press(screen.getByText('Criar viagem'));

    await waitFor(() =>
      expect(mutation.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          destination: 'Lisboa centro',
          latitude: null,
          longitude: null,
          budget: null,
          numberOfPeople: null,
        }),
      ),
    );
  });

  it.each([
    [new ApiError(400, 'Datas inválidas'), 'Datas inválidas'],
    [new Error('x'), 'Não foi possível criar a viagem. Tente novamente.'],
  ])('mostra o erro ao criar (%s)', async (error, message) => {
    mutation.mutateAsync.mockRejectedValue(error);
    await setup(<CreateTrip />);
    await fireEvent.changeText(screen.getByPlaceholderText('Ex: Férias de verão'), 'Portugal');
    await fireEvent.changeText(screen.getByPlaceholderText('Destino'), 'Lisboa');
    await fireEvent.press(screen.getByText('Escolher 01/09 a 10/09'));

    await fireEvent.press(screen.getByText('Criar viagem'));

    expect(await screen.findByText(message)).toBeTruthy();
  });

  it('mostra "Criando viagem..." enquanto salva', async () => {
    mutation.isPending = true;
    await setup(<CreateTrip />);

    expect(screen.getByText('Criando viagem...')).toBeTruthy();
  });

  it('volta pela seta', async () => {
    const onBack = jest.fn();
    await setup(<CreateTrip onBack={onBack} />);

    await fireEvent.press(screen.getByText('Voltar'));

    expect(onBack).toHaveBeenCalled();
  });
});

describe('EditTrip', () => {
  const trip = buildTrip({
    startDate: '2020-01-01',
    endDate: '2020-01-05',
    latitude: '36.39',
    longitude: '25.46',
    budget: '5000',
    numberOfPeople: 2,
  });

  it('pré-preenche os dados e salva mantendo coordenadas e data passada', async () => {
    const onSaved = jest.fn();
    mutation.mutateAsync.mockResolvedValue(trip);
    await setup(<EditTrip trip={trip} onSaved={onSaved} />);

    expect(screen.getByText('Editar viagem')).toBeTruthy();
    expect(screen.getByDisplayValue('Férias em Santorini')).toBeTruthy();
    expect(screen.getByText('A moeda não pode ser alterada depois que a viagem é criada.')).toBeTruthy();

    await fireEvent.press(screen.getByText('Salvar alterações'));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(useUpdateTripMutation).toHaveBeenCalledWith(trip);
    expect(mutation.mutateAsync).toHaveBeenCalledWith({
      name: 'Férias em Santorini',
      destination: 'Santorini, Grécia',
      latitude: 36.39,
      longitude: 25.46,
      startDate: '2020-01-01',
      endDate: '2020-01-05',
      budget: 5000,
      currency: 'BRL',
      numberOfPeople: 2,
    });
  });

  it('mostra erro genérico de edição', async () => {
    mutation.mutateAsync.mockRejectedValue(new Error('x'));
    await setup(<EditTrip trip={buildTrip()} />);

    await fireEvent.press(screen.getByText('Salvar alterações'));

    expect(
      await screen.findByText('Não foi possível salvar as alterações. Tente novamente.'),
    ).toBeTruthy();
  });

  it('mostra "Salvando..." enquanto salva', async () => {
    mutation.isPending = true;
    await setup(<EditTrip trip={buildTrip()} />);

    expect(screen.getByText('Salvando...')).toBeTruthy();
  });
});
