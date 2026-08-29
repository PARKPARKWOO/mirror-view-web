import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { useAuthSession, type AuthSessionStatus } from '../../../app/session/AuthSession';
import { cbtApi } from '../api/cbtApi';
import { CbtRouteIdError, parsePositiveCbtId } from '../api/cbtId';
import type { AttemptResult } from '../api/contracts';
import {
  guestSecretStore,
  type StoredGuestSecret,
} from '../session/guestSecretStore';
import { ClaimAttemptCta } from './ClaimAttemptCta';
import { ResultSummary } from './ResultSummary';
import { WrongQuestionList } from './WrongQuestionList';

type ParsedAttemptId =
  | { attemptId: number; error: null }
  | { attemptId: null; error: CbtRouteIdError };

type ResultLoadState =
  | { phase: 'loading' }
  | { phase: 'missing-secret' }
  | { phase: 'error' }
  | { phase: 'ready'; result: AttemptResult; claimAvailable: boolean };

interface ResultLoadOperation {
  key: string;
}

function parseAttemptRouteId(rawAttemptId: string | undefined): ParsedAttemptId {
  try {
    return {
      attemptId: parsePositiveCbtId(rawAttemptId, 'attemptId'),
      error: null,
    };
  } catch (error) {
    if (error instanceof CbtRouteIdError) return { attemptId: null, error };
    throw error;
  }
}

function readExactSecret(attemptId: number): StoredGuestSecret | null {
  return guestSecretStore.getAttempt(attemptId);
}

function ResultContent({ attemptId }: { attemptId: number }) {
  const { status } = useAuthSession();
  const statusRef = useRef<AuthSessionStatus>(status);
  const mountedRef = useRef(false);
  const operationRef = useRef<ResultLoadOperation | null>(null);
  const [retrySequence, setRetrySequence] = useState(0);
  const [loadState, setLoadState] = useState<ResultLoadState>({ phase: 'loading' });
  statusRef.current = status;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (status === 'checking') return;

    const key = `${attemptId}:${status}:${retrySequence}`;
    if (operationRef.current?.key === key) return;
    const operation = { key };
    operationRef.current = operation;

    let secret: StoredGuestSecret | null;
    try {
      secret = readExactSecret(attemptId);
    } catch {
      setLoadState({ phase: 'error' });
      return;
    }

    if (status === 'anonymous' && secret === null) {
      setLoadState({ phase: 'missing-secret' });
      return;
    }

    setLoadState({ phase: 'loading' });
    void cbtApi.getResult(attemptId, secret?.token).then(
      (result) => {
        if (
          !mountedRef.current ||
          operationRef.current !== operation ||
          statusRef.current !== status
        ) {
          return;
        }
        if (result.attemptId !== attemptId) {
          setLoadState({ phase: 'error' });
          return;
        }
        setLoadState({
          phase: 'ready',
          result,
          claimAvailable: status === 'anonymous' && secret !== null,
        });
      },
      () => {
        if (
          mountedRef.current &&
          operationRef.current === operation &&
          statusRef.current === status
        ) {
          setLoadState({ phase: 'error' });
        }
      },
    );
  }, [attemptId, retrySequence, status]);

  if (status === 'checking' || loadState.phase === 'loading') {
    return (
      <main className="cbt-page">
        <p role="status">결과를 불러오는 중입니다.</p>
      </main>
    );
  }

  if (loadState.phase === 'missing-secret') {
    return (
      <main className="cbt-page" aria-labelledby="result-missing-title">
        <h1 id="result-missing-title">응시 결과를 확인할 수 없습니다</h1>
        <p>이 브라우저에 해당 비회원 응시 정보가 없습니다.</p>
        <Link to="/cbt">시험 목록으로 이동</Link>
      </main>
    );
  }

  if (loadState.phase === 'error') {
    return (
      <main className="cbt-page" aria-labelledby="result-error-title">
        <h1 id="result-error-title">응시 결과를 불러오지 못했습니다</h1>
        <p role="alert">응시 결과를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
        <button type="button" onClick={() => setRetrySequence((value) => value + 1)}>
          결과 다시 불러오기
        </button>
      </main>
    );
  }

  return (
    <main className="cbt-page" aria-labelledby="result-title">
      <h1 id="result-title">응시 결과</h1>
      <ResultSummary result={loadState.result} />
      <WrongQuestionList items={loadState.result.items} />
      {loadState.claimAvailable ? <ClaimAttemptCta attemptId={attemptId} /> : null}
    </main>
  );
}

export function ResultPage() {
  const { attemptId: rawAttemptId } = useParams();
  const parsedAttemptId = useMemo(
    () => parseAttemptRouteId(rawAttemptId),
    [rawAttemptId],
  );

  if (parsedAttemptId.error !== null) {
    return (
      <main className="cbt-page">
        <p role="alert">잘못된 결과 주소입니다.</p>
      </main>
    );
  }

  return <ResultContent key={parsedAttemptId.attemptId} attemptId={parsedAttemptId.attemptId} />;
}
