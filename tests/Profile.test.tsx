import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useAuth } from '@/contexts/AuthContext';
import { useProfileQuery } from '@/hooks/useProfileQuery';
import { useSafeLogout } from '@/hooks/useSafeLogout';
import { useTripsQuery } from '@/hooks/useTripsQuery';
import { useUpdateProfileMutation } from '@/hooks/useUpdateProfileMutation';
import { PRIVACY_POLICY_URL, Profile } from '@/screens/Profile';
import { EditProfileForm } from '@/screens/Profile/components/EditProfileForm';
import { ApiError } from '@/services/api';
import { buildTrip } from './helpers/fixtures';
import { showToastMock } from './helpers/mockToast';

jest.mock('@/contexts/AuthContext', () => ({ useAuth: jest.fn() }));
// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories must use require, not import, to work with hoisting
jest.mock('@/contexts/ToastContext', () => require('./helpers/mockToast').toastContextMock);
jest.mock('@/hooks/useProfileQuery', () => ({ useProfileQuery: jest.fn() }));
jest.mock('@/hooks/useTripsQuery', () => ({ useTripsQuery: jest.fn() }));
jest.mock('@/hooks/useSafeLogout', () => ({ useSafeLogout: jest.fn() }));
jest.mock('@/hooks/useUpdateProfileMutation', () => ({ useUpdateProfileMutation: jest.fn() }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

const CONFIRMATION_PHRASE = 'queroexcluirminhaconta';

const auth = {
  user: { id: 'u1', name: 'Maria', email: 'maria@vagare.app', provider: 'local' },
  isLoading: false,
  updateUser: jest.fn(),
  deleteAccount: jest.fn(),
};
const safeLogout = {
  requestLogout: jest.fn(),
  confirmLogout: jest.fn(),
  cancelLogout: jest.fn(),
  isChecking: false,
  unsyncedCount: 0,
};
const updateProfile = { mutateAsync: jest.fn(), isPending: false };

function query<T>(overrides: Partial<{ data: T; isPending: boolean; isError: boolean; error: unknown }>) {
  return { data: undefined, isPending: false, isError: false, error: null, ...overrides };
}

function setup(ui: ReactElement) {
  return render(<SafeAreaProvider>{ui}</SafeAreaProvider>);
}

beforeEach(() => {
  jest.clearAllMocks();
  updateProfile.isPending = false;
  (useAuth as jest.Mock).mockReturnValue(auth);
  (useSafeLogout as jest.Mock).mockReturnValue(safeLogout);
  (useUpdateProfileMutation as jest.Mock).mockReturnValue(updateProfile);
  (useProfileQuery as jest.Mock).mockReturnValue(
    query({ data: { name: 'Maria Silva', email: 'maria@vagare.app', stats: { totalTrips: 0 } } }),
  );
  (useTripsQuery as jest.Mock).mockReturnValue(
    query({
      data: {
        trips: [
          buildTrip({ destination: 'Lisboa, Portugal' }),
          buildTrip({ id: 'trip-2', destination: 'Porto, Portugal' }),
          buildTrip({ id: 'trip-3', destination: 'Atenas, Grécia' }),
        ],
      },
    }),
  );
});

describe('Profile', () => {
  it('mostra nome, e-mail, viagens planejadas e países distintos', async () => {
    await setup(<Profile />);

    expect(screen.getByText('Maria Silva')).toBeTruthy();
    expect(screen.getByText('maria@vagare.app')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('Viagens planejadas')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('Países')).toBeTruthy();
  });

  it('usa singular com uma viagem em um país', async () => {
    (useTripsQuery as jest.Mock).mockReturnValue(
      query({ data: { trips: [buildTrip({ destination: 'Lisboa, Portugal' })] } }),
    );
    await setup(<Profile />);

    expect(screen.getByText('Viagem planejada')).toBeTruthy();
    expect(screen.getByText('País')).toBeTruthy();
  });

  it('usa o total do perfil enquanto a lista de viagens não existe', async () => {
    (useProfileQuery as jest.Mock).mockReturnValue(
      query({ data: { name: 'Maria Silva', email: 'maria@vagare.app', stats: { totalTrips: 4 } } }),
    );
    (useTripsQuery as jest.Mock).mockReturnValue(query({}));
    await setup(<Profile />);

    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('0')).toBeTruthy();
  });

  it('cai para os dados do login enquanto carrega', async () => {
    (useProfileQuery as jest.Mock).mockReturnValue(query({ isPending: true }));
    await setup(<Profile />);

    expect(screen.getByText('Maria')).toBeTruthy();
    expect(screen.queryByText('Viagens planejadas')).toBeNull();
  });

  it('mostra nome vazio sem perfil nem usuário', async () => {
    (useAuth as jest.Mock).mockReturnValue({ ...auth, user: null });
    (useProfileQuery as jest.Mock).mockReturnValue(query({ isPending: true }));
    await setup(<Profile />);

    expect(screen.getByText('Meu Perfil')).toBeTruthy();
  });

  it.each([
    [new ApiError(500, 'Erro no servidor'), 'Erro no servidor'],
    [new Error('x'), 'Não foi possível carregar seu perfil.'],
  ])('mostra o erro ao carregar (%s)', async (error, message) => {
    (useTripsQuery as jest.Mock).mockReturnValue(query({ isError: true, error }));
    await setup(<Profile />);

    expect(screen.getByText(message)).toBeTruthy();
  });

  it('abre a política de privacidade', async () => {
    await setup(<Profile />);

    await fireEvent.press(screen.getByLabelText('Abrir política de privacidade'));

    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(PRIVACY_POLICY_URL);
  });

  it('pede para sair', async () => {
    await setup(<Profile />);

    await fireEvent.press(screen.getByText('Sair da conta'));

    expect(safeLogout.requestLogout).toHaveBeenCalled();
  });

  it.each([
    [{ isChecking: true }, {}, 'Sincronizando alterações...'],
    [{}, { isLoading: true }, 'Saindo...'],
  ])('mostra o estado do botão de sair', async (logoutState, authState, label) => {
    (useSafeLogout as jest.Mock).mockReturnValue({ ...safeLogout, ...logoutState });
    (useAuth as jest.Mock).mockReturnValue({ ...auth, ...authState });
    await setup(<Profile />);

    expect(screen.getByText(label)).toBeTruthy();
  });

  it.each([
    [1, '1 alteração feita offline que ainda não foi enviada', 'ela será perdida'],
    [3, '3 alterações feitas offline que ainda não foram enviadas', 'elas serão perdidas'],
  ])('avisa sobre %i alteração(ões) não sincronizada(s)', async (count, changes, lost) => {
    (useSafeLogout as jest.Mock).mockReturnValue({ ...safeLogout, unsyncedCount: count });
    await setup(<Profile />);

    expect(screen.getByText('Sair sem sincronizar?')).toBeTruthy();
    expect(screen.getByText(new RegExp(`${changes}.*${lost}`))).toBeTruthy();

    await fireEvent.press(screen.getByText('Sair mesmo assim'));
    expect(safeLogout.confirmLogout).toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Cancelar'));
    expect(safeLogout.cancelLogout).toHaveBeenCalled();
  });

  it('abre e fecha a edição do perfil', async () => {
    await setup(<Profile />);

    await fireEvent.press(screen.getByLabelText('Editar dados do perfil'));
    expect(screen.getByText('Editar dados')).toBeTruthy();

    await fireEvent.press(screen.getByText('Cancelar'));
    expect(screen.queryByText('Editar dados')).toBeNull();
  });

  it('fecha a edição depois de salvar', async () => {
    await setup(<Profile />);

    await fireEvent.press(screen.getByLabelText('Editar dados do perfil'));
    await fireEvent.press(screen.getByText('Salvar'));

    expect(screen.queryByText('Editar dados')).toBeNull();
  });
});

describe('EditProfileForm', () => {
  function renderForm(props: Partial<React.ComponentProps<typeof EditProfileForm>> = {}) {
    return setup(
      <EditProfileForm
        name="Maria"
        email="maria@vagare.app"
        onCancel={jest.fn()}
        onSaved={jest.fn()}
        {...props}
      />,
    );
  }

  it('exige o nome e limpa o erro ao digitar', async () => {
    await renderForm();

    await fireEvent.changeText(screen.getByDisplayValue('Maria'), '  ');
    await fireEvent.press(screen.getByText('Salvar'));
    expect(screen.getByText('Nome é obrigatório')).toBeTruthy();

    await fireEvent.changeText(screen.getByPlaceholderText('Seu nome'), 'M');
    expect(screen.queryByText('Nome é obrigatório')).toBeNull();
    expect(updateProfile.mutateAsync).not.toHaveBeenCalled();
  });

  it('não chama a API quando o nome não mudou', async () => {
    const onSaved = jest.fn();
    await renderForm({ onSaved });

    await fireEvent.press(screen.getByText('Salvar'));

    expect(onSaved).toHaveBeenCalled();
    expect(updateProfile.mutateAsync).not.toHaveBeenCalled();
  });

  it('salva o novo nome, atualiza a sessão e avisa', async () => {
    const onSaved = jest.fn();
    updateProfile.mutateAsync.mockResolvedValue({});
    await renderForm({ onSaved });

    await fireEvent.changeText(screen.getByDisplayValue('Maria'), ' Maria Souza ');
    await fireEvent.press(screen.getByText('Salvar'));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(updateProfile.mutateAsync).toHaveBeenCalledWith({ name: 'Maria Souza' });
    expect(auth.updateUser).toHaveBeenCalledWith({ name: 'Maria Souza' });
    expect(showToastMock).toHaveBeenCalledWith({
      title: 'Dados atualizados',
      message: 'Seu perfil foi salvo.',
    });
  });

  it.each([
    [new ApiError(400, 'Nome inválido'), 'Nome inválido'],
    [new Error('x'), 'Não foi possível salvar seus dados. Tente novamente.'],
  ])('mostra o erro ao salvar (%s)', async (error, message) => {
    updateProfile.mutateAsync.mockRejectedValue(error);
    await renderForm();

    await fireEvent.changeText(screen.getByDisplayValue('Maria'), 'Maria Souza');
    await fireEvent.press(screen.getByText('Salvar'));

    expect(await screen.findByText(message)).toBeTruthy();
  });

  it('mostra "Salvando..." durante o envio', async () => {
    updateProfile.isPending = true;
    await renderForm();

    expect(screen.getByText('Salvando...')).toBeTruthy();
  });

  it('só libera a exclusão depois de digitar a frase de confirmação', async () => {
    auth.deleteAccount.mockResolvedValue(undefined);
    await renderForm();

    const deleteButton = screen.getByLabelText('Excluir conta');
    await fireEvent(deleteButton, 'hoverIn');
    await fireEvent(deleteButton, 'hoverOut');
    await fireEvent.press(deleteButton);

    await fireEvent.press(screen.getByText('Excluir definitivamente'));
    expect(auth.deleteAccount).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByPlaceholderText(CONFIRMATION_PHRASE), CONFIRMATION_PHRASE);
    await fireEvent.press(screen.getByText('Excluir definitivamente'));

    await waitFor(() =>
      expect(showToastMock).toHaveBeenCalledWith({
        title: 'Conta excluída',
        message: 'Sua conta foi removida.',
      }),
    );
    expect(auth.deleteAccount).toHaveBeenCalled();
  });

  it.each([
    [new ApiError(503, 'Servidor indisponível'), 'Servidor indisponível'],
    [new Error('x'), 'Não foi possível excluir sua conta. Tente novamente.'],
  ])('mostra o erro da exclusão e permite tentar de novo (%s)', async (error, message) => {
    auth.deleteAccount.mockRejectedValue(error);
    await renderForm();

    await fireEvent.press(screen.getByLabelText('Excluir conta'));
    await fireEvent.changeText(screen.getByPlaceholderText(CONFIRMATION_PHRASE), CONFIRMATION_PHRASE);
    await fireEvent.press(screen.getByText('Excluir definitivamente'));

    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByText('Excluir definitivamente')).toBeTruthy();
  });

  it('limpa a frase ao fechar e reabrir o modal', async () => {
    await renderForm();

    await fireEvent.press(screen.getByLabelText('Excluir conta'));
    await fireEvent.changeText(screen.getByPlaceholderText(CONFIRMATION_PHRASE), 'quero');
    const cancelButtons = screen.getAllByText('Cancelar');
    await fireEvent.press(cancelButtons[cancelButtons.length - 1]);

    await fireEvent.press(screen.getByLabelText('Excluir conta'));
    expect(screen.getByPlaceholderText(CONFIRMATION_PHRASE).props.value).toBe('');
  });
});
