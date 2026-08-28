export interface ApiSuccess<T> {
  success: true;
  data: T;
}

export interface ApiFailure {
  success: false;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export type ApiEnvelope<T> = ApiSuccess<T> | ApiFailure;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isApiSuccess<T>(value: unknown): value is ApiSuccess<T> {
  return isRecord(value) && value.success === true && 'data' in value;
}

export function isApiFailure(value: unknown): value is ApiFailure {
  if (!isRecord(value) || value.success !== false) {
    return false;
  }

  if (typeof value.code !== 'string' || typeof value.message !== 'string') {
    return false;
  }

  return value.details === undefined || isRecord(value.details);
}
