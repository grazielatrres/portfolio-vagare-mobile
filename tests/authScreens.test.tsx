import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useAuth } from '@/contexts/AuthContext';
import { useAppleAuth } from '@/hooks/useAppleAuth';
import { useGoogleAuth } from '@/hooks/useGoogleAuth';
import { ForgotPassword } from '@/screens/Home/ForgotPassword';
import { Login } from '@/screens/Home/Login';
import { SignIn } from '@/screens/Home/SignIn';
import { ResetPassword } from '@/screens/ResetPassword';
import { ApiError } from '@/services/api';
import { forgotPassword, resetPassword } from '@/services/auth';

jest.mock('@/contexts/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/hooks/useGoogleAuth', () => ({ useGoogleAuth: jest.fn() }));
jest.mock('@/hooks/useAppleAuth', () => ({ useAppleAuth: jest.fn() }));
jest.mock('@/services/auth', () => ({
  forgotPassword: jest.fn(),
  resetPassword: jest.fn(),
}));

// O botão oficial é uma view nativa; no teste basta algo que receba o toque.
jest.mock('expo-apple-authentication', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories must use require, not import, to work with hoisting
  const { createElement } = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories must use require, not import, to work with hoisting
  const { Pressable, Text } = require('react-native');
  return {
    AppleAuthenticationButton: ({ onPress }: { onPress: () => void }) =>
      createElement(Pressable, { onPress }, createElement(Text, null, 'Entrar com Apple')),
    AppleAuthenticationButtonType: { SIGN_IN: 0 },
    AppleAuthenticationButtonStyle: { BLACK: 2 },
  };
});

const STRONG_PASSWORD = 'Senha@123';

const auth = {
  login: jest.fn(),
  register: jest.fn(),
  loginWithGoogle: jest.fn(),
  loginWithApple: jest.fn(),
  isLoading: false,
};
const signInWithGoogle = jest.fn();
const signInWithApple = jest.fn();

function setup(ui: ReactElement) {
  return render(<SafeAreaProvider>{ui}</SafeAreaProvider>);
}

beforeEach(() => {
  jest.clearAllMocks();
  (useAuth as jest.Mock).mockReturnValue(auth);
  (useGoogleAuth as jest.Mock).mockReturnValue({ signInWithGoogle, isReady: true });
  (useAppleAuth as jest.Mock).mockReturnValue({ signInWithApple, isAvailable: true });
});

describe('Login', () => {
  it('valida e-mail e senha antes de chamar o login', async () => {
    await setup(<Login />);

    await fireEvent.press(screen.getByText('Entrar'));

    expect(screen.getByText('Informe seu e-mail')).toBeTruthy();
    expect(screen.getByText('Informe sua senha')).toBeTruthy();
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('entra com e-mail e senha e limpa o erro ao digitar', async () => {
    await setup(<Login />);
    await fireEvent.press(screen.getByText('Entrar'));

    await fireEvent.changeText(screen.getByPlaceholderText('seu@email.com'), 'maria@vagare.app');
    await fireEvent.changeText(screen.getByPlaceholderText('Sua senha'), STRONG_PASSWORD);
    expect(screen.queryByText('Informe seu e-mail')).toBeNull();

    await fireEvent.press(screen.getByText('Entrar'));

    expect(auth.login).toHaveBeenCalledWith('maria@vagare.app', STRONG_PASSWORD);
  });

  it.each([
    [new ApiError(401, 'Credenciais inválidas'), 'Credenciais inválidas'],
    [new Error('rede'), 'Não foi possível entrar. Tente novamente.'],
  ])('mostra o erro do login (%s)', async (error, message) => {
    auth.login.mockRejectedValueOnce(error);
    await setup(<Login />);

    await fireEvent.changeText(screen.getByPlaceholderText('seu@email.com'), 'maria@vagare.app');
    await fireEvent.changeText(screen.getByPlaceholderText('Sua senha'), STRONG_PASSWORD);
    await fireEvent.press(screen.getByText('Entrar'));

    expect(await screen.findByText(message)).toBeTruthy();
  });

  it('mostra "Entrando..." enquanto o login está em andamento', async () => {
    (useAuth as jest.Mock).mockReturnValue({ ...auth, isLoading: true });
    await setup(<Login />);

    expect(screen.getByText('Entrando...')).toBeTruthy();
  });

  it('entra com Google usando o idToken obtido', async () => {
    signInWithGoogle.mockResolvedValue('google-id-token');
    await setup(<Login />);

    await fireEvent.press(screen.getByText('Entrar com Google'));

    await waitFor(() => expect(auth.loginWithGoogle).toHaveBeenCalledWith('google-id-token'));
  });

  it.each([
    [new ApiError(401, 'Token do Google inválido'), 'Token do Google inválido'],
    [new Error('Login com Google cancelado.'), 'Não foi possível entrar com Google. Tente novamente.'],
  ])('mostra o erro do login com Google (%s)', async (error, message) => {
    signInWithGoogle.mockRejectedValue(error);
    await setup(<Login />);

    await fireEvent.press(screen.getByText('Entrar com Google'));

    expect(await screen.findByText(message)).toBeTruthy();
    expect(auth.loginWithGoogle).not.toHaveBeenCalled();
  });

  it('entra com Apple enviando o payload da Apple ao backend', async () => {
    const payload = { identityToken: 't', nonce: 'n', fullName: null, authorizationCode: 'c' };
    signInWithApple.mockResolvedValue(payload);
    await setup(<Login />);

    await fireEvent.press(screen.getByText('Entrar com Apple'));

    await waitFor(() => expect(auth.loginWithApple).toHaveBeenCalledWith(payload));
  });

  it('não faz nada quando o usuário cancela a janela da Apple', async () => {
    signInWithApple.mockResolvedValue(null);
    await setup(<Login />);

    await fireEvent.press(screen.getByText('Entrar com Apple'));

    await waitFor(() => expect(signInWithApple).toHaveBeenCalled());
    expect(auth.loginWithApple).not.toHaveBeenCalled();
    expect(screen.queryByText(/Não foi possível entrar com Apple/)).toBeNull();
  });

  it.each([
    [new ApiError(401, 'Token da Apple inválido'), 'Token da Apple inválido'],
    [new Error('falhou'), 'Não foi possível entrar com Apple. Tente novamente.'],
  ])('mostra o erro do login com Apple (%s)', async (error, message) => {
    signInWithApple.mockRejectedValue(error);
    await setup(<Login />);

    await fireEvent.press(screen.getByText('Entrar com Apple'));

    expect(await screen.findByText(message)).toBeTruthy();
  });

  it('esconde o botão da Apple quando o aparelho não suporta', async () => {
    (useAppleAuth as jest.Mock).mockReturnValue({ signInWithApple, isAvailable: false });
    await setup(<Login />);

    expect(screen.queryByText('Entrar com Apple')).toBeNull();
    expect(screen.getByText('Entrar com Google')).toBeTruthy();
  });

  it('leva para "esqueci minha senha" e "criar conta"', async () => {
    const onForgotPassword = jest.fn();
    const onCreateAccount = jest.fn();
    await setup(<Login onForgotPassword={onForgotPassword} onCreateAccount={onCreateAccount} />);

    await fireEvent.press(screen.getByText('Esqueci minha senha'));
    await fireEvent.press(screen.getByText('Criar conta'));

    expect(onForgotPassword).toHaveBeenCalled();
    expect(onCreateAccount).toHaveBeenCalled();
  });
});

describe('SignIn', () => {
  async function fillForm(overrides: Partial<Record<string, string>> = {}) {
    const values = {
      name: 'Maria',
      email: 'maria@vagare.app',
      password: STRONG_PASSWORD,
      confirm: STRONG_PASSWORD,
      ...overrides,
    };
    await fireEvent.changeText(screen.getByPlaceholderText('Seu nome'), values.name);
    await fireEvent.changeText(screen.getByPlaceholderText('seu@email.com'), values.email);
    await fireEvent.changeText(screen.getByPlaceholderText('Crie uma senha forte'), values.password);
    await fireEvent.changeText(screen.getByPlaceholderText('Repita a senha'), values.confirm);
  }

  it('valida todos os campos antes de criar a conta', async () => {
    await setup(<SignIn />);

    await fireEvent.press(screen.getByText('Criar Conta'));

    expect(screen.getByText('Informe seu nome')).toBeTruthy();
    expect(screen.getByText('Informe seu e-mail')).toBeTruthy();
    expect(screen.getByText('Crie uma senha')).toBeTruthy();
    expect(screen.getByText('Confirme a senha')).toBeTruthy();
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('recusa senhas diferentes', async () => {
    await setup(<SignIn />);
    await fillForm({ confirm: 'Outra@123' });

    await fireEvent.press(screen.getByText('Criar Conta'));

    expect(screen.getByText('As senhas não coincidem.')).toBeTruthy();
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('cria a conta com os dados preenchidos', async () => {
    await setup(<SignIn />);
    await fillForm();

    await fireEvent.press(screen.getByText('Criar Conta'));

    expect(auth.register).toHaveBeenCalledWith('Maria', 'maria@vagare.app', STRONG_PASSWORD);
  });

  it.each([
    [new ApiError(409, 'E-mail já cadastrado'), 'E-mail já cadastrado'],
    [new Error('rede'), 'Não foi possível criar a conta. Tente novamente.'],
  ])('mostra o erro do cadastro (%s)', async (error, message) => {
    auth.register.mockRejectedValueOnce(error);
    await setup(<SignIn />);
    await fillForm();

    await fireEvent.press(screen.getByText('Criar Conta'));

    expect(await screen.findByText(message)).toBeTruthy();
  });

  it('mostra "Criando conta..." durante o cadastro', async () => {
    (useAuth as jest.Mock).mockReturnValue({ ...auth, isLoading: true });
    await setup(<SignIn />);

    expect(screen.getByText('Criando conta...')).toBeTruthy();
  });
});

describe('ForgotPassword', () => {
  it('exige o e-mail', async () => {
    await setup(<ForgotPassword />);

    await fireEvent.press(screen.getByText('Enviar link de redefinição'));

    expect(screen.getByText('Informe seu e-mail')).toBeTruthy();
    expect(forgotPassword).not.toHaveBeenCalled();
  });

  it('mostra a mensagem do servidor após enviar o link', async () => {
    (forgotPassword as jest.Mock).mockResolvedValue({ message: 'Verifique seu e-mail.' });
    await setup(<ForgotPassword />);

    await fireEvent.changeText(screen.getByPlaceholderText('seu@email.com'), 'maria@vagare.app');
    await fireEvent.press(screen.getByText('Enviar link de redefinição'));

    expect(await screen.findByText('Verifique seu e-mail.')).toBeTruthy();
    expect(forgotPassword).toHaveBeenCalledWith('maria@vagare.app');
  });

  it.each([
    [new ApiError(429, 'Muitas tentativas'), 'Muitas tentativas'],
    [new Error('rede'), 'Não foi possível enviar o link. Tente novamente.'],
  ])('mostra o erro do envio (%s)', async (error, message) => {
    (forgotPassword as jest.Mock).mockRejectedValue(error);
    await setup(<ForgotPassword />);

    await fireEvent.changeText(screen.getByPlaceholderText('seu@email.com'), 'maria@vagare.app');
    await fireEvent.press(screen.getByText('Enviar link de redefinição'));

    expect(await screen.findByText(message)).toBeTruthy();
  });
});

describe('ResetPassword', () => {
  async function fillPasswords(password = STRONG_PASSWORD, confirm = STRONG_PASSWORD) {
    await fireEvent.changeText(screen.getByPlaceholderText('Crie uma senha forte'), password);
    await fireEvent.changeText(screen.getByPlaceholderText('Repita a senha'), confirm);
  }

  it('avisa quando o link não tem token', async () => {
    await setup(<ResetPassword />);

    await fireEvent.press(screen.getByText('Salvar nova senha'));

    expect(screen.getByText('Link de redefinição inválido. Solicite um novo.')).toBeTruthy();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('valida a nova senha', async () => {
    await setup(<ResetPassword token="tok" />);
    await fillPasswords('fraca', 'fraca');

    await fireEvent.press(screen.getByText('Salvar nova senha'));

    expect(screen.getByText('A senha não atende a todos os requisitos de segurança.')).toBeTruthy();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('redefine a senha e leva de volta ao login', async () => {
    (resetPassword as jest.Mock).mockResolvedValue({ message: 'ok' });
    const onDone = jest.fn();
    await setup(<ResetPassword token="tok" onDone={onDone} />);
    await fillPasswords();

    await fireEvent.press(screen.getByText('Salvar nova senha'));

    expect(await screen.findByText('Senha redefinida')).toBeTruthy();
    expect(resetPassword).toHaveBeenCalledWith('tok', STRONG_PASSWORD);

    await fireEvent.press(screen.getByText('Ir para o login'));
    expect(onDone).toHaveBeenCalled();
  });

  it.each([
    [new ApiError(400, 'Token inválido ou expirado'), 'Token inválido ou expirado'],
    [new Error('rede'), 'Não foi possível redefinir a senha. Tente novamente.'],
  ])('mostra o erro da redefinição (%s)', async (error, message) => {
    (resetPassword as jest.Mock).mockRejectedValue(error);
    await setup(<ResetPassword token="tok" />);
    await fillPasswords();

    await fireEvent.press(screen.getByText('Salvar nova senha'));

    expect(await screen.findByText(message)).toBeTruthy();
  });
});
