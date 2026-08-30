const IDEMPOTENCY_STORAGE_KEY = 'mirror-view.cbt.idempotency.v1';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const MAX_IDEMPOTENCY_OPERATION_KEY_LENGTH = 1_200_000;

type StoredIdempotencyKeys = Record<string, string>;

function readStoredKeys(): StoredIdempotencyKeys {
  try {
    const raw = window.sessionStorage.getItem(IDEMPOTENCY_STORAGE_KEY);

    if (raw === null) {
      return {};
    }

    const parsed: unknown = JSON.parse(raw);

    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] =>
          typeof entry[1] === 'string' && UUID_PATTERN.test(entry[1]),
      ),
    );
  } catch {
    return {};
  }
}

function writeStoredKeys(keys: StoredIdempotencyKeys): void {
  window.sessionStorage.setItem(IDEMPOTENCY_STORAGE_KEY, JSON.stringify(keys));
}

function requireOperationKey(operationKey: string): string {
  const normalized = operationKey.trim();

  if (
    normalized.length === 0 ||
    normalized.length > MAX_IDEMPOTENCY_OPERATION_KEY_LENGTH
  ) {
    throw new Error('Idempotency operation key is invalid');
  }

  return normalized;
}

export function getOrCreateIdempotencyKey(operationKey: string): string {
  const key = requireOperationKey(operationKey);
  const stored = readStoredKeys();
  const existing = stored[key];

  if (existing !== undefined) {
    return existing;
  }

  const created = crypto.randomUUID();
  writeStoredKeys({ ...stored, [key]: created });
  return created;
}

export function clearIdempotencyKey(operationKey: string): void {
  const key = requireOperationKey(operationKey);
  const stored = readStoredKeys();

  if (!(key in stored)) {
    return;
  }

  delete stored[key];
  writeStoredKeys(stored);
}

export function clearIdempotencyKeyIfMatches(
  operationKey: string,
  expectedIdempotencyKey: string,
): boolean {
  const key = requireOperationKey(operationKey);

  if (!UUID_PATTERN.test(expectedIdempotencyKey)) {
    throw new Error('Expected idempotency key is invalid');
  }

  const stored = readStoredKeys();

  if (stored[key] !== expectedIdempotencyKey) {
    return false;
  }

  delete stored[key];
  writeStoredKeys(stored);
  return true;
}
