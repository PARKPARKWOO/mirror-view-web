import axios from 'axios';

import { env } from '../config/env';
import { platformAuthContract } from '../config/platformAuthContract';
import { ApiError } from './apiError';
import { readCsrfToken } from './csrf';
import { isApiFailure, isApiSuccess, type ApiEnvelope } from './envelope';

export type AuthMode = 'NONE' | 'OPTIONAL' | 'REQUIRED';

export interface HttpRequestConfig<TBody = unknown> {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  authMode: AuthMode;
  data?: TBody;
  params?: Record<string, string | number | boolean | undefined>;
  attemptToken?: string;
  printableToken?: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

type UnauthorizedHandler = () => void;

const unsafeMethods = new Set<HttpRequestConfig['method']>(['POST', 'PUT', 'PATCH', 'DELETE']);

const client = axios.create({
  baseURL: env.apiBaseUrl,
  withCredentials: true,
  xsrfCookieName: platformAuthContract.csrfCookieName,
  xsrfHeaderName: platformAuthContract.csrfHeaderName,
  withXSRFToken: true,
});

let requiredUnauthorizedHandler: UnauthorizedHandler | null = null;

const authRevokeUrl = new URL(
  platformAuthContract.logoutPath,
  `${env.authBaseUrl}/`,
).toString();
const invalidTargetPattern = /[\\\u0000-\u001f\u007f]/;

export function setRequiredUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  requiredUnauthorizedHandler = handler;
}

function isExactAuthRevokeRequest(config: HttpRequestConfig): boolean {
  return (
    config.url === authRevokeUrl &&
    config.method === 'POST' &&
    config.authMode === 'REQUIRED' &&
    config.data === undefined &&
    config.params === undefined &&
    config.attemptToken === undefined &&
    config.printableToken === undefined &&
    config.idempotencyKey === undefined
  );
}

function assertAllowedRequestTarget(config: HttpRequestConfig): void {
  if (isExactAuthRevokeRequest(config)) {
    return;
  }

  if (
    !config.url.startsWith('/') ||
    config.url.startsWith('//') ||
    invalidTargetPattern.test(config.url)
  ) {
    throw new ApiError(0, 'REQUEST_URL_INVALID', '요청 주소가 올바르지 않습니다.');
  }

  try {
    const target = new URL(config.url, `${env.apiBaseUrl}/`);

    if (
      target.origin !== env.apiBaseUrl ||
      !target.pathname.startsWith('/api/v1/') ||
      target.hash !== ''
    ) {
      throw new ApiError(0, 'REQUEST_URL_INVALID', '요청 주소가 올바르지 않습니다.');
    }
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }

    throw new ApiError(0, 'REQUEST_URL_INVALID', '요청 주소가 올바르지 않습니다.');
  }
}

function unwrapEnvelope<T>(value: unknown, status: number): T {
  if (isApiSuccess<T>(value)) {
    return value.data;
  }

  if (isApiFailure(value)) {
    throw new ApiError(status, value.code, value.message, value.details);
  }

  throw new ApiError(status, 'API_RESPONSE_INVALID', '응답 형식이 올바르지 않습니다.');
}

function fallbackCode(status: number): string {
  if (status === 401) {
    return 'UNAUTHORIZED';
  }

  if (status === 403) {
    return 'FORBIDDEN';
  }

  return status === 0 ? 'NETWORK_ERROR' : 'HTTP_ERROR';
}

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }

  if (!axios.isAxiosError(error)) {
    return new ApiError(0, 'NETWORK_ERROR', '요청을 완료하지 못했습니다.');
  }

  const status = error.response?.status ?? 0;
  const responseBody: unknown = error.response?.data;

  if (isApiFailure(responseBody)) {
    return new ApiError(status, responseBody.code, responseBody.message, responseBody.details);
  }

  return new ApiError(
    status,
    fallbackCode(status),
    status === 0 ? '네트워크 요청을 완료하지 못했습니다.' : '요청을 완료하지 못했습니다.',
  );
}

function notifyRequiredUnauthorized(error: ApiError, authMode: AuthMode): void {
  if (error.status !== 401 || authMode !== 'REQUIRED' || requiredUnauthorizedHandler === null) {
    return;
  }

  try {
    requiredUnauthorizedHandler();
  } catch {
    // Session observers cannot change the request error exposed to callers.
  }
}

export async function httpRequest<T, TBody = unknown>(
  config: HttpRequestConfig<TBody>,
): Promise<T> {
  assertAllowedRequestTarget(config);
  const headers: Record<string, string> = {};

  if (config.attemptToken !== undefined) {
    headers['X-CBT-Attempt-Token'] = config.attemptToken;
  }

  if (config.printableToken !== undefined) {
    headers['X-CBT-Printable-Token'] = config.printableToken;
  }

  if (config.idempotencyKey !== undefined) {
    headers['Idempotency-Key'] = config.idempotencyKey;
  }

  if (unsafeMethods.has(config.method)) {
    const csrfToken = readCsrfToken();

    if (csrfToken !== undefined) {
      headers[platformAuthContract.csrfHeaderName] = csrfToken;
    }
  }

  try {
    const response = await client.request<ApiEnvelope<T>>({
      method: config.method,
      url: config.url,
      data: config.data,
      params: config.params,
      headers,
      signal: config.signal,
    });

    return unwrapEnvelope<T>(response.data, response.status);
  } catch (error) {
    const apiError = toApiError(error);
    notifyRequiredUnauthorized(apiError, config.authMode);
    throw apiError;
  }
}
