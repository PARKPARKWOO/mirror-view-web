import type { ISO8601 } from '../api/contracts';
import { requirePositiveCbtId } from '../api/cbtId';
import { isCanonicalUtcInstant } from '../api/isoInstant';

const ATTEMPT_KEY = 'mirror-view.cbt.attempt-secrets.v1';
const PRINTABLE_KEY = 'mirror-view.cbt.printable-secrets.v1';

export interface StoredGuestSecret {
  token: string;
  expiresAt: ISO8601;
}

export interface GuestSecretStore {
  putAttempt(id: number, token: string, expiresAt: ISO8601): void;
  getAttempt(id: number): StoredGuestSecret | null;
  removeAttempt(id: number): void;
  putPrintable(id: number, token: string, expiresAt: ISO8601): void;
  getPrintable(id: number): StoredGuestSecret | null;
  removePrintable(id: number): void;
  removePrintableIfMatches(id: number, expected: StoredGuestSecret): boolean;
  pruneExpired(now: Date): void;
}

type StoredGuestSecrets = Record<string, StoredGuestSecret>;

function validExpiration(value: unknown): value is ISO8601 {
  return isCanonicalUtcInstant(value);
}

function writeSecrets(storageKey: string, secrets: StoredGuestSecrets): void {
  if (Object.keys(secrets).length === 0) {
    window.sessionStorage.removeItem(storageKey);
    return;
  }
  window.sessionStorage.setItem(storageKey, JSON.stringify(secrets));
}

function readSecrets(storageKey: string): StoredGuestSecrets {
  const raw = window.sessionStorage.getItem(storageKey);
  if (raw === null) return {};

  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      window.sessionStorage.removeItem(storageKey);
      return {};
    }

    const clean: StoredGuestSecrets = {};
    let changed = false;
    Object.entries(parsed).forEach(([key, value]) => {
      const numericId = Number(key);
      const canonicalKey = Number.isSafeInteger(numericId) && numericId > 0 && String(numericId) === key;
      const entry = value as Record<string, unknown> | null;
      if (
        !canonicalKey ||
        entry === null ||
        typeof entry !== 'object' ||
        Array.isArray(entry) ||
        Object.keys(entry).sort().join(',') !== 'expiresAt,token' ||
        typeof entry.token !== 'string' ||
        !validExpiration(entry.expiresAt)
      ) {
        changed = true;
        return;
      }
      clean[key] = { token: entry.token, expiresAt: entry.expiresAt };
    });

    if (changed) writeSecrets(storageKey, clean);
    return clean;
  } catch {
    window.sessionStorage.removeItem(storageKey);
    return {};
  }
}

function put(storageKey: string, id: number, token: string, expiresAt: ISO8601): void {
  const resourceId = requirePositiveCbtId(id, 'resourceId');
  if (typeof token !== 'string' || !validExpiration(expiresAt)) {
    throw new Error('Guest secret is invalid');
  }
  const secrets = readSecrets(storageKey);
  secrets[String(resourceId)] = { token, expiresAt };
  writeSecrets(storageKey, secrets);
}

function get(storageKey: string, id: number): StoredGuestSecret | null {
  const resourceId = requirePositiveCbtId(id, 'resourceId');
  return readSecrets(storageKey)[String(resourceId)] ?? null;
}

function remove(storageKey: string, id: number): void {
  const resourceId = requirePositiveCbtId(id, 'resourceId');
  const secrets = readSecrets(storageKey);
  delete secrets[String(resourceId)];
  writeSecrets(storageKey, secrets);
}

function removeIfMatches(
  storageKey: string,
  id: number,
  expected: StoredGuestSecret,
): boolean {
  const resourceId = requirePositiveCbtId(id, 'resourceId');
  if (
    expected === null ||
    typeof expected !== 'object' ||
    typeof expected.token !== 'string' ||
    !validExpiration(expected.expiresAt)
  ) {
    throw new Error('Guest secret is invalid');
  }

  const secrets = readSecrets(storageKey);
  const current = secrets[String(resourceId)];
  if (
    current === undefined ||
    current.token !== expected.token ||
    current.expiresAt !== expected.expiresAt
  ) {
    return false;
  }

  delete secrets[String(resourceId)];
  writeSecrets(storageKey, secrets);
  return true;
}

function prune(storageKey: string, now: Date): void {
  const nowMillis = now.getTime();
  if (!Number.isFinite(nowMillis)) throw new Error('Prune time is invalid');
  const secrets = readSecrets(storageKey);
  Object.entries(secrets).forEach(([id, value]) => {
    if (Date.parse(value.expiresAt) <= nowMillis) delete secrets[id];
  });
  writeSecrets(storageKey, secrets);
}

export const guestSecretStore: GuestSecretStore = {
  putAttempt(id, token, expiresAt) {
    put(ATTEMPT_KEY, id, token, expiresAt);
  },
  getAttempt(id) {
    return get(ATTEMPT_KEY, id);
  },
  removeAttempt(id) {
    remove(ATTEMPT_KEY, id);
  },
  putPrintable(id, token, expiresAt) {
    put(PRINTABLE_KEY, id, token, expiresAt);
  },
  getPrintable(id) {
    return get(PRINTABLE_KEY, id);
  },
  removePrintable(id) {
    remove(PRINTABLE_KEY, id);
  },
  removePrintableIfMatches(id, expected) {
    return removeIfMatches(PRINTABLE_KEY, id, expected);
  },
  pruneExpired(now) {
    prune(ATTEMPT_KEY, now);
    prune(PRINTABLE_KEY, now);
  },
};
