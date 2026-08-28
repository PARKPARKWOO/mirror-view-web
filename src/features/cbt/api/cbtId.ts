export class CbtRouteIdError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CbtRouteIdError';
  }
}

export function requirePositiveCbtId(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new CbtRouteIdError(`${field} is invalid`);
  }

  return value;
}

export function parsePositiveCbtId(raw: string | undefined, field: string): number {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) {
    throw new CbtRouteIdError(`${field} is invalid`);
  }

  return requirePositiveCbtId(Number(raw), field);
}
