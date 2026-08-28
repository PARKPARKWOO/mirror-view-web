import { requirePositiveCbtId } from '../api/cbtId';

const PENDING_CLAIM_KEY = 'mirror-view.cbt.pending-claim.v1';
const invalidReturnPath = /[\\\u0000-\u001f\u007f]/;

export interface PendingClaim {
  attemptId: number;
  returnTo: string;
}

export interface PendingClaimStore {
  set(value: PendingClaim): void;
  get(): PendingClaim | null;
  remove(): void;
}

function requireReturnPath(value: unknown): string {
  if (typeof value !== 'string' || value.startsWith('//') || invalidReturnPath.test(value)) {
    throw new Error('Pending claim return path is invalid');
  }

  try {
    const parsed = new URL(value, window.location.origin);
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (
      parsed.origin !== window.location.origin ||
      (parsed.pathname !== '/cbt' && !parsed.pathname.startsWith('/cbt/')) ||
      normalized.startsWith('//') ||
      invalidReturnPath.test(normalized)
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
    const pending = {
      attemptId: requirePositiveCbtId(value.attemptId, 'attemptId'),
      returnTo: requireReturnPath(value.returnTo),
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
      return {
        attemptId: requirePositiveCbtId(record.attemptId, 'attemptId'),
        returnTo: requireReturnPath(record.returnTo),
      };
    } catch {
      window.sessionStorage.removeItem(PENDING_CLAIM_KEY);
      return null;
    }
  },
  remove() {
    window.sessionStorage.removeItem(PENDING_CLAIM_KEY);
  },
};
