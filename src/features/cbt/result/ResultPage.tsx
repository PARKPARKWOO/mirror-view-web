import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { useAuthSession } from '../../../app/session/AuthSession';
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
  | { phase: 'loading'; ownerKey: string }
  | { phase: 'missing-secret'; ownerKey: string }
  | { phase: 'error'; ownerKey: string }
  | { phase: 'ready'; ownerKey: string; result: AttemptResult; claimAvailable: boolean };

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
  const { status, user } = useAuthSession();
  const ownerKey = status === 'authenticated' ? `authenticated:${user?.id ?? 'missing'}` : status;
  const ownerKeyRef = useRef(ownerKey);
  const mountedRef = useRef(false);
  const operationRef = useRef<ResultLoadOperation | null>(null);
  const [retrySequence, setRetrySequence] = useState(0);
  const [loadState, setLoadState] = useState<ResultLoadState>({ phase: 'loading', ownerKey });
  ownerKeyRef.current = ownerKey;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (status === 'checking') return;

    const key = `${attemptId}:${ownerKey}:${retrySequence}`;
    if (operationRef.current?.key === key) return;
    const operation = { key };
    operationRef.current = operation;

    let secret: StoredGuestSecret | null = null;
    if (status === 'anonymous') {
      try {
        secret = readExactSecret(attemptId);
      } catch {
        setLoadState({ phase: 'error', ownerKey });
        return;
      }
    }

    if (status === 'anonymous' && secret === null) {
      setLoadState({ phase: 'missing-secret', ownerKey });
      return;
    }

    setLoadState({ phase: 'loading', ownerKey });
    void cbtApi.getResult(attemptId, status === 'anonymous' ? secret?.token : undefined).then(
      (result) => {
        if (
          !mountedRef.current ||
          operationRef.current !== operation ||
          ownerKeyRef.current !== ownerKey
        ) {
          return;
        }
        if (result.attemptId !== attemptId) {
          setLoadState({ phase: 'error', ownerKey });
          return;
        }
        setLoadState({
          phase: 'ready',
          ownerKey,
          result,
          claimAvailable: status === 'anonymous' && secret !== null,
        });
      },
      () => {
        if (
          mountedRef.current &&
          operationRef.current === operation &&
          ownerKeyRef.current === ownerKey
        ) {
          setLoadState({ phase: 'error', ownerKey });
        }
      },
    );
  }, [attemptId, ownerKey, retrySequence, status]);

  const visibleLoadState: ResultLoadState = loadState.ownerKey === ownerKey
    ? loadState
    : { phase: 'loading', ownerKey };

  if (status === 'checking' || visibleLoadState.phase === 'loading') {
    return (
      <main className="cbt-page">
        <p role="status">결과를 불러오는 중입니다.</p>
      </main>
    );
  }

  if (visibleLoadState.phase === 'missing-secret') {
    return (
      <main className="cbt-page" aria-labelledby="result-missing-title">
        <h1 id="result-missing-title">응시 결과를 확인할 수 없습니다</h1>
        <p>이 브라우저에 해당 비회원 응시 정보가 없습니다.</p>
        <Link to="/cbt">시험 목록으로 이동</Link>
      </main>
    );
  }

  if (visibleLoadState.phase === 'error') {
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
      <ResultSummary result={visibleLoadState.result} />
      <WrongQuestionList items={visibleLoadState.result.items} />
      {visibleLoadState.claimAvailable ? <ClaimAttemptCta attemptId={attemptId} /> : null}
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
