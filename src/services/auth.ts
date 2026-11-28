import { apiRequest } from './api';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  provider: 'local' | 'google' | 'apple';
}

export interface AuthResponse {
  token: string;
  refreshToken: string;
  user: AuthUser;
}

export function refreshSession(refreshToken: string) {
  return apiRequest<AuthResponse>('/auth/refresh', {
    method: 'POST',
    body: { refreshToken },
  });
}

export function login(email: string, password: string) {
  return apiRequest<AuthResponse>('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

export function register(name: string, email: string, password: string) {
  return apiRequest<AuthResponse>('/auth/register', {
    method: 'POST',
    body: { name, email, password },
  });
}

export function logout(token: string) {
  return apiRequest<void>('/auth/logout', {
    method: 'POST',
    token,
  });
}

export function googleLogin(idToken: string) {
  return apiRequest<AuthResponse>('/auth/google', {
    method: 'POST',
    body: { token: idToken },
  });
}

export interface AppleLoginPayload {
  identityToken: string;
  /** Nonce original; a Apple recebeu só o SHA-256 dele. */
  nonce: string;
  /** Só vem no primeiro login com a Apple. */
  fullName: string | null;
  /** Código de uso único; o backend troca pelo refresh token para revogar o acesso ao excluir a conta. */
  authorizationCode: string | null;
}

export function appleLogin(payload: AppleLoginPayload) {
  return apiRequest<AuthResponse>('/auth/apple', {
    method: 'POST',
    body: payload,
  });
}

export function forgotPassword(email: string) {
  return apiRequest<{ message: string }>('/auth/forgot-password', {
    method: 'POST',
    body: { email },
  });
}

export function resetPassword(token: string, password: string) {
  return apiRequest<{ message: string }>('/auth/reset-password', {
    method: 'POST',
    body: { token, password },
  });
}
