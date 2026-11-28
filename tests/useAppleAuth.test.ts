import { act, renderHook, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';

import { useAppleAuth } from '@/hooks/useAppleAuth';

jest.mock('expo-apple-authentication', () => ({
  isAvailableAsync: jest.fn(),
  signInAsync: jest.fn(),
  formatFullName: jest.fn(),
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
}));

jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(),
  digestStringAsync: jest.fn(),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));

const originalOS = Platform.OS;

function setPlatform(os: typeof Platform.OS) {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
}

describe('useAppleAuth', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setPlatform('ios');
    (AppleAuthentication.isAvailableAsync as jest.Mock).mockResolvedValue(true);
    (Crypto.randomUUID as jest.Mock).mockReturnValue('nonce-original');
    (Crypto.digestStringAsync as jest.Mock).mockResolvedValue('nonce-hash');
  });

  afterAll(() => {
    setPlatform(originalOS);
  });

  it('fica disponível no iOS quando o aparelho suporta', async () => {
    const { result } = await renderHook(() => useAppleAuth());

    await waitFor(() => expect(result.current.isAvailable).toBe(true));
  });

  it('não fica disponível fora do iOS', async () => {
    setPlatform('android');

    const { result } = await renderHook(() => useAppleAuth());

    expect(result.current.isAvailable).toBe(false);
    expect(AppleAuthentication.isAvailableAsync).not.toHaveBeenCalled();
  });

  it('envia o hash do nonce à Apple e devolve o nonce original com token, nome e código', async () => {
    (AppleAuthentication.signInAsync as jest.Mock).mockResolvedValue({
      identityToken: 'apple-token',
      authorizationCode: 'auth-code',
      fullName: { givenName: 'Maria', familyName: 'Silva' },
    });
    (AppleAuthentication.formatFullName as jest.Mock).mockReturnValue('Maria Silva');

    const { result } = await renderHook(() => useAppleAuth());

    let payload: Awaited<ReturnType<typeof result.current.signInWithApple>> = null;
    await act(async () => {
      payload = await result.current.signInWithApple();
    });

    expect(Crypto.digestStringAsync).toHaveBeenCalledWith('SHA-256', 'nonce-original');
    expect(AppleAuthentication.signInAsync).toHaveBeenCalledWith({
      requestedScopes: [0, 1],
      nonce: 'nonce-hash',
    });
    expect(payload).toEqual({
      identityToken: 'apple-token',
      nonce: 'nonce-original',
      fullName: 'Maria Silva',
      authorizationCode: 'auth-code',
    });
  });

  it('manda fullName nulo nos logins seguintes, quando a Apple não envia o nome', async () => {
    (AppleAuthentication.signInAsync as jest.Mock).mockResolvedValue({
      identityToken: 'apple-token',
      fullName: { givenName: null, familyName: null },
    });
    (AppleAuthentication.formatFullName as jest.Mock).mockReturnValue('');

    const { result } = await renderHook(() => useAppleAuth());

    await act(async () => {
      await expect(result.current.signInWithApple()).resolves.toMatchObject({ fullName: null });
    });
  });

  it('devolve null quando o usuário cancela', async () => {
    (AppleAuthentication.signInAsync as jest.Mock).mockRejectedValue({
      code: 'ERR_REQUEST_CANCELED',
    });

    const { result } = await renderHook(() => useAppleAuth());

    await act(async () => {
      await expect(result.current.signInWithApple()).resolves.toBeNull();
    });
  });

  it('propaga outros erros da Apple', async () => {
    (AppleAuthentication.signInAsync as jest.Mock).mockRejectedValue(new Error('falhou'));

    const { result } = await renderHook(() => useAppleAuth());

    await act(async () => {
      await expect(result.current.signInWithApple()).rejects.toThrow('falhou');
    });
  });

  it('falha quando a Apple não devolve identityToken', async () => {
    (AppleAuthentication.signInAsync as jest.Mock).mockResolvedValue({
      identityToken: null,
      fullName: null,
    });

    const { result } = await renderHook(() => useAppleAuth());

    await act(async () => {
      await expect(result.current.signInWithApple()).rejects.toThrow(
        'Não foi possível obter o token da Apple.',
      );
    });
  });
});
