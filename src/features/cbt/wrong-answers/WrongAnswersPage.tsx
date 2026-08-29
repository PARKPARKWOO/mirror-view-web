import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ApiError } from '../../../app/api/apiError';
import { clearIdempotencyKey, getOrCreateIdempotencyKey } from '../../../app/api/idempotency';
import { useAuthSession } from '../../../app/session/AuthSession';
import { cbtApi } from '../api/cbtApi';
import type { WrongAnswerRow, WrongAnswerStatus } from '../api/contracts';
import { toggleWrongAnswerSelection } from './WrongAnswerSelection';

type LoadState = 'loading' | 'ready' | 'error';
type RetryState = 'idle' | 'running' | 'uncertain' | 'fresh-key' | 'rejected';

interface RetryOperation {
  owner: string;
  ids: number[];
  name: string;
  key: string;
  inFlight: boolean;
}

function sameIds(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export function WrongAnswersPage() {
  const navigate = useNavigate();
  const { user } = useAuthSession();
  const owner = user?.id ?? 'missing';
  const ownerRef = useRef(owner);
  const mountedRef = useRef(true);
  const listOperationRef = useRef<string | null>(null);
  const resolveOperationsRef = useRef(new Set<number>());
  const retryOperationRef = useRef<RetryOperation | null>(null);
  const [statusFilter, setStatusFilter] = useState<WrongAnswerStatus | 'ALL'>('ALL');
  const [size, setSize] = useState(20);
  const [ownerState, setOwnerState] = useState(owner);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [rows, setRows] = useState<WrongAnswerRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selection, setSelection] = useState<number[]>([]);
  const [retryState, setRetryState] = useState<RetryState>('idle');
  const [retryCounts, setRetryCounts] = useState<{ included: number; excluded: number } | null>(null);
  ownerRef.current = owner;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = (cursor?: string) => {
    const key = `${owner}:${statusFilter}:${size}:${cursor ?? 'first'}`;
    if (listOperationRef.current === key) return;
    listOperationRef.current = key;
    const snapshotOwner = owner;
    if (cursor === undefined) {
      setOwnerState(owner);
      setRows([]);
      setSelection([]);
      setNextCursor(null);
      retryOperationRef.current = null;
      setRetryState('idle');
    }
    setLoadState('loading');
    void cbtApi.listWrongAnswers({
      status: statusFilter === 'ALL' ? undefined : statusFilter,
      cursor,
      size,
    }).then(
      (page) => {
        if (!mountedRef.current || ownerRef.current !== snapshotOwner || listOperationRef.current !== key) return;
        setRows((current) => cursor === undefined ? page.items : [...current, ...page.items]);
        setNextCursor(page.nextCursor);
        setLoadState('ready');
      },
      () => {
        if (mountedRef.current && ownerRef.current === snapshotOwner && listOperationRef.current === key) setLoadState('error');
      },
    );
  };

  useEffect(() => { load(); }, [owner, statusFilter, size]);

  const resolveRow = (row: WrongAnswerRow) => {
    if (row.status !== 'ACTIVE' || resolveOperationsRef.current.has(row.questionId)) return;
    resolveOperationsRef.current.add(row.questionId);
    const snapshotOwner = owner;
    void cbtApi.resolveWrongAnswer(row.questionId).then(
      (resolved) => {
        if (!mountedRef.current || ownerRef.current !== snapshotOwner) return;
        setRows((current) => current.map((item) => item.questionId === row.questionId ? resolved : item));
        if (resolved.status !== 'ACTIVE') setSelection((current) => current.filter((id) => id !== row.questionId));
      },
      () => undefined,
    ).finally(() => {
      if (ownerRef.current === snapshotOwner) resolveOperationsRef.current.delete(row.questionId);
    });
  };

  const runRetry = (operation: RetryOperation) => {
    if (operation.inFlight || ownerRef.current !== operation.owner || !sameIds(selection, operation.ids)) return;
    operation.inFlight = true;
    setRetryState('running');
    void cbtApi.createWrongRetry(operation.ids, operation.key).then(
      (created) => {
        if (!mountedRef.current || ownerRef.current !== operation.owner || retryOperationRef.current !== operation || !sameIds(selection, operation.ids)) return;
        clearIdempotencyKey(operation.name);
        retryOperationRef.current = null;
        setRetryCounts({ included: created.includedCount, excluded: created.excludedCount });
        navigate(`/cbt/attempts/${created.attemptId}`);
      },
      (error: unknown) => {
        if (!mountedRef.current || ownerRef.current !== operation.owner || retryOperationRef.current !== operation || !sameIds(selection, operation.ids)) return;
        if (error instanceof ApiError && (error.status === 0 || error.status === 408 || error.status >= 500)) {
          setRetryState('uncertain');
          return;
        }
        clearIdempotencyKey(operation.name);
        retryOperationRef.current = null;
        setRetryState(error instanceof ApiError && error.code === 'CBT_IDEMPOTENCY_CONFLICT' ? 'fresh-key' : 'rejected');
      },
    ).finally(() => { operation.inFlight = false; });
  };

  const submitSelection = () => {
    if (selection.length === 0) return;
    const ids = [...selection];
    const name = `wrong-retry:${ids.join(',')}`;
    const operation: RetryOperation = { owner, ids, name, key: getOrCreateIdempotencyKey(name), inFlight: false };
    retryOperationRef.current = operation;
    runRetry(operation);
  };

  const changeSelection = (row: WrongAnswerRow, checked: boolean) => {
    if (retryOperationRef.current !== null) {
      retryOperationRef.current = null;
      setRetryState('idle');
    }
    setSelection((current) => toggleWrongAnswerSelection(
      current,
      row.questionId,
      checked,
      row.status === 'ACTIVE',
    ));
  };

  const visibleRows = ownerState === owner ? rows : [];
  return (
    <main className="cbt-page" aria-labelledby="wrong-title">
      <h1 id="wrong-title">오답 노트</h1>
      <label htmlFor="wrong-status">오답 상태</label>
      <select id="wrong-status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as WrongAnswerStatus | 'ALL')}>
        <option value="ALL">전체</option><option value="ACTIVE">학습 중</option><option value="RESOLVED">해결됨</option>
      </select>
      <label htmlFor="wrong-size">페이지 크기</label>
      <select id="wrong-size" value={size} onChange={(event) => setSize(Number(event.target.value))}>
        <option value="20">20</option><option value="50">50</option><option value="100">100</option>
      </select>
      {loadState === 'loading' && visibleRows.length === 0 ? <p role="status">오답을 불러오는 중입니다.</p> : null}
      {loadState === 'error' ? <><p role="alert">오답을 불러오지 못했습니다.</p><button type="button" onClick={() => { listOperationRef.current = null; load(); }}>다시 시도</button></> : null}
      {loadState === 'ready' && visibleRows.length === 0 ? <p role="status">오답이 없습니다.</p> : null}
      <ul aria-label="오답 목록">{visibleRows.map((row) => <li key={row.questionId}><article>
        <h2>{row.bodyPreview}</h2><p>{row.subjectName}</p><p>오답 횟수: {row.wrongCount}</p><p>마지막 오답: {row.lastWrongAt}</p>
        {row.correctedSinceLastWrong ? <p>정답이 정정된 문항</p> : null}
        {row.status === 'ACTIVE' ? <><label><input type="checkbox" checked={selection.includes(row.questionId)} onChange={(event) => changeSelection(row, event.target.checked)} />{row.bodyPreview} 선택</label><button type="button" disabled={resolveOperationsRef.current.has(row.questionId)} onClick={() => resolveRow(row)}>해결 처리</button></> : <p>해결됨</p>}
      </article></li>)}</ul>
      {nextCursor !== null ? <button type="button" disabled={loadState === 'loading'} onClick={() => load(nextCursor)}>오답 더 보기</button> : null}
      {selection.length > 0 && retryState === 'idle' ? <button type="button" onClick={submitSelection}>선택 문항 다시 풀기</button> : null}
      {retryState === 'running' ? <p role="status">재응시를 만들고 있습니다.</p> : null}
      {retryState === 'uncertain' ? <><p role="alert">재응시 생성 결과를 확인하지 못했습니다.</p><button type="button" onClick={() => retryOperationRef.current && runRetry(retryOperationRef.current)}>같은 요청으로 다시 시도</button></> : null}
      {retryState === 'fresh-key' ? <><p role="alert">새 요청으로 다시 확인해 주세요.</p><button type="button" onClick={submitSelection}>새 요청 키로 다시 시도</button></> : null}
      {retryState === 'rejected' ? <p role="alert">선택한 문항으로 재응시를 만들 수 없습니다.</p> : null}
      {retryCounts ? <p>포함 {retryCounts.included}개, 제외 {retryCounts.excluded}개</p> : null}
    </main>
  );
}
