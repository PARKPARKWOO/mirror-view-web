const IDEMPOTENCY_STORAGE_KEY = 'mirror-view.cbt.idempotency.v1';
const COMPACT_IDEMPOTENCY_STORAGE_KEY =
  'mirror-view.cbt.idempotency.sha256.v1';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_IDENTITY_PATTERN = /^sha256:[0-9a-f]{64}$/;
export const MAX_IDEMPOTENCY_OPERATION_KEY_LENGTH = 1_200_000;
// Derived semantic-domain maximum: 120 persisted slug characters, 10,000
// 80-character rounds at six JSON characters each, 10,000 16-digit safe IDs,
// all 8,100 four-digit years, and the longest fixed fields/delimiters. This is
// evidence, not an enforced parser limit: the current API schema omits the
// database slug maxLength, while compact identities never enter Web Storage.
export const DERIVED_MAX_RANDOM_IDEMPOTENCY_OPERATION_KEY_LENGTH = 5_040_887;

export interface PreparedIdempotencyOperation {
  readonly logicalOperationKey: string;
  readonly storageIdentity: string;
}

type StoredIdempotencyKeys = Record<string, string>;
const preparedOperations = new WeakSet<object>();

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

function readCompactStoredKeys(): StoredIdempotencyKeys {
  try {
    const raw = window.sessionStorage.getItem(COMPACT_IDEMPOTENCY_STORAGE_KEY);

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
          SHA256_IDENTITY_PATTERN.test(entry[0]) &&
          typeof entry[1] === 'string' &&
          UUID_PATTERN.test(entry[1]),
      ),
    );
  } catch {
    return {};
  }
}

function writeCompactStoredKeys(keys: StoredIdempotencyKeys): void {
  window.sessionStorage.setItem(
    COMPACT_IDEMPOTENCY_STORAGE_KEY,
    JSON.stringify(keys),
  );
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

function requireCompactOperationKey(operationKey: string): string {
  const normalized = operationKey.trim();

  if (normalized.length === 0) {
    throw new Error('Idempotency operation key is invalid');
  }

  return normalized;
}

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export async function prepareIdempotencyOperation(
  operationKey: string,
): Promise<PreparedIdempotencyOperation> {
  const logicalOperationKey = requireCompactOperationKey(operationKey);
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(logicalOperationKey),
  );

  const prepared = Object.freeze({
    logicalOperationKey,
    storageIdentity: `sha256:${hex(digest)}`,
  });
  preparedOperations.add(prepared);
  return prepared;
}

function requirePreparedOperation(
  prepared: PreparedIdempotencyOperation,
): PreparedIdempotencyOperation {
  if (
    typeof prepared !== 'object' ||
    prepared === null ||
    !preparedOperations.has(prepared)
  ) {
    throw new Error('Prepared idempotency operation is invalid');
  }

  const logicalOperationKey = requireCompactOperationKey(
    prepared.logicalOperationKey,
  );

  if (
    logicalOperationKey !== prepared.logicalOperationKey ||
    !SHA256_IDENTITY_PATTERN.test(prepared.storageIdentity)
  ) {
    throw new Error('Prepared idempotency operation is invalid');
  }

  return prepared;
}

export function getOrCreatePreparedIdempotencyKey(
  prepared: PreparedIdempotencyOperation,
): string {
  const operation = requirePreparedOperation(prepared);
  const stored = readCompactStoredKeys();
  const existing = stored[operation.storageIdentity];

  if (existing !== undefined) {
    return existing;
  }

  const created = crypto.randomUUID();
  writeCompactStoredKeys({ ...stored, [operation.storageIdentity]: created });
  return created;
}

export function clearPreparedIdempotencyKeyIfMatches(
  prepared: PreparedIdempotencyOperation,
  expectedIdempotencyKey: string,
): boolean {
  const operation = requirePreparedOperation(prepared);

  if (!UUID_PATTERN.test(expectedIdempotencyKey)) {
    throw new Error('Expected idempotency key is invalid');
  }

  const stored = readCompactStoredKeys();

  if (stored[operation.storageIdentity] !== expectedIdempotencyKey) {
    return false;
  }

  delete stored[operation.storageIdentity];
  writeCompactStoredKeys(stored);
  return true;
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
