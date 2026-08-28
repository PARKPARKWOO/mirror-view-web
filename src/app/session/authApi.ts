import { httpRequest } from '../api/httpClient';
import { ApiError } from '../api/apiError';
import { env } from '../config/env';
import { platformAuthContract } from '../config/platformAuthContract';

export interface SessionUser {
  id: string;
  displayName: string | null;
}

function joinBaseUrl(baseUrl: string, path: string): string {
  return new URL(path.startsWith('/') ? path : `/${path}`, `${baseUrl}/`).toString();
}

function requireSessionUser(value: unknown): SessionUser {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError(200, 'API_RESPONSE_INVALID', '사용자 응답 형식이 올바르지 않습니다.');
  }

  const user = value as Record<string, unknown>;
  const nickname = user.nickname;

  if (
    typeof user.id !== 'string' ||
    user.id.length === 0 ||
    (nickname !== null && nickname !== undefined && typeof nickname !== 'string')
  ) {
    throw new ApiError(200, 'API_RESPONSE_INVALID', '사용자 응답 형식이 올바르지 않습니다.');
  }

  return {
    id: user.id,
    displayName: typeof nickname === 'string' ? nickname : null,
  };
}

export async function getCurrentSession(): Promise<SessionUser> {
  const data = await httpRequest<unknown>({
    method: 'GET',
    url: '/api/v1/users/me',
    authMode: 'REQUIRED',
  });

  return requireSessionUser(data);
}

export async function revokeCurrentSession(): Promise<void> {
  await httpRequest<null>({
    method: 'POST',
    url: joinBaseUrl(env.authBaseUrl, platformAuthContract.logoutPath),
    authMode: 'REQUIRED',
  });
}

export function getKakaoAuthorizationUrl(): string {
  return joinBaseUrl(env.authBaseUrl, platformAuthContract.kakaoAuthorizationPath);
}
