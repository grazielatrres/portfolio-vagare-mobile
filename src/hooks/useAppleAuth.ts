import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';

import type { AppleLoginPayload } from '@/services/auth';

const CANCELED_CODE = 'ERR_REQUEST_CANCELED';

/**
 * Sign in with Apple (só iOS). A Apple recebe o SHA-256 de um nonce aleatório e
 * o devolve dentro do identityToken; o backend recebe o nonce original e confere,
 * o que impede reaproveitar um token capturado.
 */
export function useAppleAuth() {
  const [isAvailable, setIsAvailable] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'ios') {
      return;
    }

    let isMounted = true;
    AppleAuthentication.isAvailableAsync()
      .then((available) => {
        if (isMounted) {
          setIsAvailable(available);
        }
      })
      .catch(() => {
        // Sem suporte no aparelho: o botão simplesmente não aparece.
      });

    return () => {
      isMounted = false;
    };
  }, []);

  /** Retorna null quando o usuário fecha a janela da Apple sem entrar. */
  async function signInWithApple(): Promise<AppleLoginPayload | null> {
    const nonce = Crypto.randomUUID();
    const hashedNonce = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      nonce,
    );

    let credential: AppleAuthentication.AppleAuthenticationCredential;
    try {
      credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce: hashedNonce,
      });
    } catch (error) {
      if ((error as { code?: string } | null)?.code === CANCELED_CODE) {
        return null;
      }
      throw error;
    }

    if (!credential.identityToken) {
      throw new Error('Não foi possível obter o token da Apple.');
    }

    // A Apple só envia o nome no primeiro login; depois ele vem vazio.
    const fullName = credential.fullName
      ? AppleAuthentication.formatFullName(credential.fullName).trim()
      : '';

    return {
      identityToken: credential.identityToken,
      nonce,
      fullName: fullName || null,
      authorizationCode: credential.authorizationCode,
    };
  }

  return { isAvailable, signInWithApple };
}
