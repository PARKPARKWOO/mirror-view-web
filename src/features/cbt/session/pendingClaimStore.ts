import { requirePositiveCbtId } from '../api/cbtId';

const PENDING_CLAIM_KEY = 'mirror-view.cbt.pending-claim.v1';
const invalidReturnPath = /[\\\u0000-\u001f\u007f]/;
const encodedInvalidReturnPath = /%(?:0[0-9a-f]|1[0-9a-f]|5c|7f)/i;

export interface PendingClaim {
  attemptId: number;
  returnTo: string;
}

export interface PendingClaimStore {
  set(value: PendingClaim): void;
  get(): PendingClaim | null;
  remove(): void;
  removeIfMatches(value: PendingClaim): boolean;
}

function requireReturnPath(value: unknown, attemptId: number): string {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    invalidReturnPath.test(value) ||
    encodedInvalidReturnPath.test(value)
  ) {
    throw new Error('Pending claim return path is invalid');
  }

  try {
    const parsed = new URL(value, window.location.origin);
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (
      parsed.origin !== window.location.origin ||
      parsed.pathname !== `/cbt/attempts/${attemptId}/result` ||
      normalized.startsWith('//') ||
      invalidReturnPath.test(normalized) ||
      encodedInvalidReturnPath.test(normalized)
    ) {
      throw new Error('Pending claim return path is invalid');
    }
    return normalized;
  } catch {
    throw new Error('Pending claim return path is invalid');
  }
}

export const pendingClaimStore: PendingClaimStore = {
  set(value) {
    const attemptId = requirePositiveCbtId(value.attemptId, 'attemptId');
    const pending = {
      attemptId,
      returnTo: requireReturnPath(value.returnTo, attemptId),
    };
    window.sessionStorage.setItem(PENDING_CLAIM_KEY, JSON.stringify(pending));
  },
  get() {
    const raw = window.sessionStorage.getItem(PENDING_CLAIM_KEY);
    if (raw === null) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      const record = parsed as Record<string, unknown>;
      if (Object.keys(record).sort().join(',') !== 'attemptId,returnTo') throw new Error();
      const attemptId = requirePositiveCbtId(record.attemptId, 'attemptId');
      return {
        attemptId,
        returnTo: requireReturnPath(record.returnTo, attemptId),
      };
    } catch {
      window.sessionStorage.removeItem(PENDING_CLAIM_KEY);
      return null;
    }
  },
  remove() {
    window.sessionStorage.removeItem(PENDING_CLAIM_KEY);
  },
  removeIfMatches(value) {
    const attemptId = requirePositiveCbtId(value.attemptId, 'attemptId');
    const expected = {
      attemptId,
      returnTo: requireReturnPath(value.returnTo, attemptId),
    };
    const current = this.get();
    if (
      current === null ||
      current.attemptId !== expected.attemptId ||
      current.returnTo !== expected.returnTo
    ) {
      return false;
    }
    window.sessionStorage.removeItem(PENDING_CLAIM_KEY);
    return true;
  },
};
