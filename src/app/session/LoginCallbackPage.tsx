import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ApiError } from '../api/apiError';
import {
  clearIdempotencyKey,
  getOrCreateIdempotencyKey,
} from '../api/idempotency';
import { cbtApi } from '../../features/cbt/api/cbtApi';
import {
  guestSecretStore,
  type StoredGuestSecret,
} from '../../features/cbt/session/guestSecretStore';
import {
  pendingClaimStore,
  type PendingClaim,
} from '../../features/cbt/session/pendingClaimStore';
import { useAuthSession } from './AuthSession';
import { loginReturnStore } from './loginReturnStore';

type ClaimState = 'idle' | 'claiming' | 'retry' | 'conflict' | 'expired' | 'rejected';
type OperationOwnership = 'owned' | 'superseded' | 'stale';

interface ClaimOperation {
  identity: string;
  identityEpoch: number;
  pending: PendingClaim;
  secret: StoredGuestSecret | null;
  operationName: string;
  idempotencyKey: string;
  inFlight: Promise<void> | null;
}

function samePending(left: PendingClaim | null, right: PendingClaim): boolean {
  return (
    left !== null &&
    left.attemptId === right.attemptId &&
    left.returnTo === right.returnTo
  );
}

function sameSecret(
  left: StoredGuestSecret | null,
  right: StoredGuestSecret | null,
): boolean {
  if (left === null || right === null) return left === right;
  return left.token === right.token && left.expiresAt === right.expiresAt;
}

function removeSecretIfMatches(attemptId: number, expected: StoredGuestSecret | null): void {
  if (expected === null) return;
  const current = guestSecretStore.getAttempt(attemptId);
  if (sameSecret(current, expected)) guestSecretStore.removeAttempt(attemptId);
}

function terminalClaimState(error: unknown): 'conflict' | 'expired' | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === 'CBT_ATTEMPT_CLAIM_CONFLICT') return 'conflict';
  if (error.code === 'CBT_ATTEMPT_EXPIRED') return 'expired';
  return null;
}

function claimFailureKind(error: unknown): 'uncertain' | 'idempotency-conflict' | 'rejected' {
  if (!(error instanceof ApiError)) return 'uncertain';
  if (error.code === 'CBT_IDEMPOTENCY_CONFLICT') return 'idempotency-conflict';
  if (error.status === 0 || error.status === 408 || error.status >= 500) return 'uncertain';
  return 'rejected';
}

export function LoginCallbackPage() {
  const navigate = useNavigate();
  const { status, user, beginLogin } = useAuthSession();
  const identity = status === 'authenticated' ? (user?.id ?? null) : null;
  const identityRef = useRef<string | null>(identity);
  const renderedIdentityRef = useRef<string | null>(identity);
  const identityEpochRef = useRef(0);
  const mountedRef = useRef(true);
  const authenticatedReturnToRef = useRef<string | null>(null);
  const operationRef = useRef<ClaimOperation | null>(null);
  const [claimState, setClaimState] = useState<ClaimState>('idle');
  identityRef.current = identity;
  if (renderedIdentityRef.current !== identity) {
    renderedIdentityRef.current = identity;
    identityEpochRef.current += 1;
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const operationOwnership = useCallback((operation: ClaimOperation): OperationOwnership => {
    if (
      !mountedRef.current ||
      operationRef.current !== operation ||
      identityRef.current !== operation.identity ||
      identityEpochRef.current !== operation.identityEpoch
    ) {
      return 'stale';
    }

    try {
      return (
        samePending(pendingClaimStore.get(), operation.pending) &&
        sameSecret(
          guestSecretStore.getAttempt(operation.pending.attemptId),
          operation.secret,
        )
      ) ? 'owned' : 'superseded';
    } catch {
      return 'superseded';
    }
  }, []);

  const runClaim = useCallback((operation: ClaimOperation): void => {
    if (operation.inFlight !== null) return;
    const startingOwnership = operationOwnership(operation);
    if (startingOwnership === 'stale') return;
    if (startingOwnership === 'superseded') {
      operationRef.current = null;
      setClaimState('retry');
      return;
    }

    setClaimState('claiming');
    const request = cbtApi
      .claimAttempt(
        operation.pending.attemptId,
        operation.secret?.token ?? null,
        operation.idempotencyKey,
      )
      .then(
        (result) => {
          const ownership = operationOwnership(operation);
          if (ownership === 'stale') return;
          if (ownership === 'superseded') {
            operationRef.current = null;
            setClaimState('retry');
            return;
          }
          if (result.attemptId !== operation.pending.attemptId) {
            clearIdempotencyKey(operation.operationName);
            operationRef.current = null;
            setClaimState('rejected');
            return;
          }

          pendingClaimStore.removeIfMatches(operation.pending);
          removeSecretIfMatches(operation.pending.attemptId, operation.secret);
          clearIdempotencyKey(operation.operationName);
          operationRef.current = null;
          navigate(operation.pending.returnTo, { replace: true });
        },
        (error: unknown) => {
          const ownership = operationOwnership(operation);
          if (ownership === 'stale') return;
          if (ownership === 'superseded') {
            operationRef.current = null;
            setClaimState('retry');
            return;
          }
          const terminalState = terminalClaimState(error);
          if (terminalState !== null) {
            pendingClaimStore.removeIfMatches(operation.pending);
            removeSecretIfMatches(operation.pending.attemptId, operation.secret);
            clearIdempotencyKey(operation.operationName);
            operationRef.current = null;
            setClaimState(terminalState);
            return;
          }

          const failureKind = claimFailureKind(error);
          if (failureKind === 'uncertain') {
            setClaimState('retry');
            return;
          }

          clearIdempotencyKey(operation.operationName);
          operationRef.current = null;
          setClaimState(failureKind === 'idempotency-conflict' ? 'retry' : 'rejected');
        },
      )
      .finally(() => {
        if (operation.inFlight === request) operation.inFlight = null;
      });

    operation.inFlight = request;
  }, [navigate, operationOwnership]);

  const createOperation = useCallback((currentIdentity: string): ClaimOperation | null => {
    try {
      const pending = pendingClaimStore.get();
      if (pending === null) return null;
      const operationName = `attempt:claim:${pending.attemptId}`;
      const operation: ClaimOperation = {
        identity: currentIdentity,
        identityEpoch: identityEpochRef.current,
        pending,
        secret: guestSecretStore.getAttempt(pending.attemptId),
        operationName,
        idempotencyKey: getOrCreateIdempotencyKey(operationName),
        inFlight: null,
      };
      operationRef.current = operation;
      return operation;
    } catch {
      setClaimState('retry');
      return null;
    }
  }, []);

  const retryClaim = useCallback((): void => {
    if (identity === null) return;
    const existing = operationRef.current;
    if (existing !== null && existing.identity === identity) {
      runClaim(existing);
      return;
    }
    const operation = createOperation(identity);
    if (operation !== null) runClaim(operation);
  }, [createOperation, identity, runClaim]);

  useEffect(() => {
    if (identity === null) return;
    authenticatedReturnToRef.current ??= loginReturnStore.consume();

    const existing = operationRef.current;
    if (existing !== null) {
      if (existing.identity === identity) {
        runClaim(existing);
      } else {
        operationRef.current = null;
        setClaimState('retry');
      }
      return;
    }

    let pending: PendingClaim | null;
    try {
      pending = pendingClaimStore.get();
    } catch {
      setClaimState('retry');
      return;
    }

    if (pending === null) {
      navigate(authenticatedReturnToRef.current, { replace: true });
      return;
    }

    const operation = createOperation(identity);
    if (operation !== null) runClaim(operation);
  }, [createOperation, identity, navigate, runClaim]);

  if (status === 'checking' || (status === 'authenticated' && claimState !== 'retry')) {
    if (claimState === 'conflict') {
      return (
        <main aria-labelledby="claim-conflict-title">
          <h1 id="claim-conflict-title">내 기록으로 가져올 수 없습니다</h1>
          <p role="alert">
            이 응시는 다른 계정에 이미 저장되어 내 기록으로 가져올 수 없습니다.
          </p>
        </main>
      );
    }

    if (claimState === 'expired') {
      return (
        <main aria-labelledby="claim-expired-title">
          <h1 id="claim-expired-title">응시 보관 기간이 지났습니다</h1>
          <p role="alert">응시 보관 기간이 지나 내 기록으로 저장할 수 없습니다.</p>
        </main>
      );
    }

    if (claimState === 'rejected') {
      return (
        <main aria-labelledby="claim-rejected-title">
          <h1 id="claim-rejected-title">내 기록으로 저장할 수 없습니다</h1>
          <p role="alert">현재 응시는 내 기록으로 저장할 수 없습니다.</p>
        </main>
      );
    }

    return <p role="status">로그인 결과와 학습 기록을 확인하고 있습니다.</p>;
  }

  if (status === 'authenticated' && claimState === 'retry') {
    return (
      <main aria-labelledby="claim-retry-title">
        <h1 id="claim-retry-title">내 기록 저장 재시도 필요</h1>
        <p role="alert">
          내 기록으로 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
        <button type="button" onClick={retryClaim}>
          내 기록 저장 다시 시도
        </button>
      </main>
    );
  }

  return (
    <main>
      <h1>로그인을 완료하지 못했습니다</h1>
      <p>카카오 로그인을 다시 시도해 주세요.</p>
      <button type="button" onClick={() => beginLogin(loginReturnStore.load())}>
        카카오 로그인 다시 시도
      </button>
    </main>
  );
}
