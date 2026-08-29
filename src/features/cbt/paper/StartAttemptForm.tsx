import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';

import { ApiError } from '../../../app/api/apiError';
import {
  clearIdempotencyKey,
  getOrCreateIdempotencyKey,
} from '../../../app/api/idempotency';
import { useAuthSession, type AuthSessionStatus } from '../../../app/session/AuthSession';
import { cbtApi } from '../api/cbtApi';
import { CbtContractError, type AttemptCreated, type AttemptMode } from '../api/contracts';
import { CbtRouteIdError, requirePositiveCbtId } from '../api/cbtId';
import { guestSecretStore } from '../session/guestSecretStore';

export interface StartAttemptRequest {
  paperId: number;
  mode: AttemptMode;
}

interface StartAttemptFormProps {
  paperId: number;
  practiceAvailable: boolean;
  examAvailable: boolean;
  onStart(request: StartAttemptRequest): void;
}

interface AttemptErrorState {
  message: string;
  retryable: boolean;
}

class AttemptInvariantError extends Error {}
class GuestPersistenceError extends Error {}

const retryableError: AttemptErrorState = {
  message: '풀이 시작 요청을 완료하지 못했습니다. 같은 요청을 다시 시도해 주세요.',
  retryable: true,
};

const persistenceError: AttemptErrorState = {
  message: '풀이 정보를 안전하게 저장하지 못했습니다. 같은 요청을 다시 시도해 주세요.',
  retryable: true,
};

const terminalError: AttemptErrorState = {
  message: '풀이를 시작할 수 없습니다. 잠시 후 다시 시도해 주세요.',
  retryable: false,
};

function isValidExpiration(value: string | null): value is string {
  return value !== null && Number.isFinite(Date.parse(value));
}

function isTerminalCreateError(error: unknown): boolean {
  return (
    error instanceof AttemptInvariantError ||
    error instanceof CbtContractError ||
    error instanceof CbtRouteIdError ||
    (error instanceof ApiError &&
      (error.code === 'API_RESPONSE_INVALID' ||
        (error.status >= 400 && error.status < 500)))
  );
}

function errorStateFor(error: unknown): AttemptErrorState {
  if (error instanceof GuestPersistenceError) {
    return persistenceError;
  }

  return isTerminalCreateError(error) ? terminalError : retryableError;
}

function persistGuestAttempt(
  created: AttemptCreated,
  sessionStatus: AuthSessionStatus,
): number {
  const attemptId = requirePositiveCbtId(created.attemptId, 'attemptId');

  if (sessionStatus === 'authenticated') {
    if (created.guestToken !== null) {
      throw new AttemptInvariantError();
    }
    return attemptId;
  }

  if (
    sessionStatus !== 'anonymous' ||
    created.guestToken === null ||
    created.guestToken.length === 0 ||
    !isValidExpiration(created.expiresAt)
  ) {
    throw new AttemptInvariantError();
  }

  try {
    guestSecretStore.putAttempt(attemptId, created.guestToken, created.expiresAt);
  } catch {
    throw new GuestPersistenceError();
  }

  return attemptId;
}

export function StartAttemptForm({
  paperId,
  practiceAvailable,
  examAvailable,
  onStart,
}: StartAttemptFormProps) {
  const navigate = useNavigate();
  const { status: sessionStatus } = useAuthSession();
  const [mode, setMode] = useState<AttemptMode | null>(
    practiceAvailable ? 'PRACTICE' : examAvailable ? 'EXAM' : null,
  );
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<AttemptErrorState | null>(null);
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  if (!practiceAvailable && !examAvailable) {
    return <p role="status">시작 가능한 풀이 모드가 없습니다.</p>;
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (mode === null || sessionStatus === 'checking' || inFlightRef.current) {
      return;
    }

    const request = { paperId, mode };
    const operationKey = `attempt:create:${paperId}:${mode}`;
    inFlightRef.current = true;
    setIsPending(true);
    setError(null);
    onStart(request);

    void (async () => {
      try {
        const idempotencyKey = getOrCreateIdempotencyKey(operationKey);
        const created = await cbtApi.createAttempt(
          { paperId, mode, clientPlatform: 'WEB' },
          idempotencyKey,
        );

        if (!mountedRef.current) {
          return;
        }

        const attemptId = persistGuestAttempt(created, sessionStatus);
        await navigate(`/cbt/attempts/${attemptId}`);
        clearIdempotencyKey(operationKey);
      } catch (requestError) {
        if (!mountedRef.current) {
          return;
        }

        if (isTerminalCreateError(requestError)) {
          clearIdempotencyKey(operationKey);
        }
        setError(errorStateFor(requestError));
      } finally {
        inFlightRef.current = false;
        if (mountedRef.current) {
          setIsPending(false);
        }
      }
    })();
  };

  const selectMode = (nextMode: AttemptMode) => {
    if (inFlightRef.current) {
      return;
    }
    setMode(nextMode);
    setError(null);
  };

  const controlsDisabled = isPending || sessionStatus === 'checking';

  return (
    <form aria-busy={isPending} aria-label="풀이 모드 선택" onSubmit={handleSubmit}>
      <fieldset disabled={controlsDisabled}>
        <legend>풀이 모드</legend>
        {practiceAvailable ? (
          <label>
            <input
              type="radio"
              name="attempt-mode"
              value="PRACTICE"
              checked={mode === 'PRACTICE'}
              onChange={() => selectMode('PRACTICE')}
            />
            연습 모드
          </label>
        ) : null}
        {examAvailable ? (
          <label>
            <input
              type="radio"
              name="attempt-mode"
              value="EXAM"
              checked={mode === 'EXAM'}
              onChange={() => selectMode('EXAM')}
            />
            시험 모드
          </label>
        ) : null}
      </fieldset>
      {error === null ? null : <p role="alert">{error.message}</p>}
      <button type="submit" disabled={controlsDisabled}>
        {isPending
          ? '풀이를 시작하는 중'
          : error?.retryable
            ? '같은 요청 다시 시도'
            : '선택한 모드로 시작'}
      </button>
    </form>
  );
}
