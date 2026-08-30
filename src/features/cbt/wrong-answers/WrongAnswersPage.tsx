import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { ApiError } from '../../../app/api/apiError';
import { clearIdempotencyKey, getOrCreateIdempotencyKey } from '../../../app/api/idempotency';
import { useAuthSession } from '../../../app/session/AuthSession';
import { cbtApi } from '../api/cbtApi';
import type { WrongAnswerRow, WrongAnswerStatus } from '../api/contracts';
import { MAX_WRONG_ANSWER_SELECTION, toggleWrongAnswerSelection } from './WrongAnswerSelection';

export function wrongAnswersRenderKey(owner: string, status: WrongAnswerStatus | 'ALL', size: number) {
  return `${owner}:${status}:${size}`;
}

type LoadState = 'loading' | 'ready' | 'error';
type RetryState = 'idle' | 'running' | 'uncertain' | 'fresh-key' | 'rejected' | 'approved';

interface ResolveOperation {
  owner: string;
  questionId: number;
  listGeneration: number;
  token: object;
}

interface RetryOperation {
  owner: string;
  ids: number[];
  name: string;
  key: string;
  inFlight: boolean;
  navigated: boolean;
}

interface RetryApproval {
  operation: RetryOperation;
  attemptId: number;
  included: number;
  excluded: number;
}

function sameIds(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export function WrongAnswersPage() {
  const navigate = useNavigate();
  const { user } = useAuthSession();
  const owner = user?.id ?? 'missing';
  const ownerRef = useRef(owner);
  const renderedOwnerRef = useRef(owner);
  const mountedRef = useRef(true);
  const listOperationRef = useRef<string | null>(null);
  const listGenerationRef = useRef(0);
  const resolveOperationsRef = useRef(new Map<string, ResolveOperation>());
  const retryOperationRef = useRef<RetryOperation | null>(null);
  const [statusFilter, setStatusFilter] = useState<WrongAnswerStatus | 'ALL'>('ALL');
  const [size, setSize] = useState(20);
  const renderKey = wrongAnswersRenderKey(owner, statusFilter, size);
  const [loadedRenderKey, setLoadedRenderKey] = useState(renderKey);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [rows, setRows] = useState<WrongAnswerRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selection, setSelection] = useState<number[]>([]);
  const [resolvingKeys, setResolvingKeys] = useState<string[]>([]);
  const [retryState, setRetryState] = useState<RetryState>('idle');
  const [retryApproval, setRetryApproval] = useState<RetryApproval | null>(null);
  ownerRef.current = owner;
  if (renderedOwnerRef.current !== owner) {
    renderedOwnerRef.current = owner;
    retryOperationRef.current = null;
  }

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
      listGenerationRef.current += 1;
      for (const [operationKey, operation] of resolveOperationsRef.current) {
        if (operation.owner === owner && operation.listGeneration < listGenerationRef.current) {
          resolveOperationsRef.current.delete(operationKey);
        }
      }
      setResolvingKeys((current) => current.filter((operationKey) => resolveOperationsRef.current.has(operationKey)));
      setLoadedRenderKey(renderKey);
      setRows([]);
      setSelection([]);
      setNextCursor(null);
      retryOperationRef.current = null;
      setRetryState('idle');
      setRetryApproval(null);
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
    const operationKey = `${owner}:${row.questionId}`;
    if (row.status !== 'ACTIVE' || resolveOperationsRef.current.has(operationKey)) return;
    const operation: ResolveOperation = { owner, questionId: row.questionId, listGeneration: listGenerationRef.current, token: {} };
    resolveOperationsRef.current.set(operationKey, operation);
    setResolvingKeys((current) => current.includes(operationKey) ? current : [...current, operationKey]);
    void cbtApi.resolveWrongAnswer(row.questionId).then(
      (resolved) => {
        if (
          !mountedRef.current || ownerRef.current !== operation.owner ||
          listGenerationRef.current !== operation.listGeneration ||
          resolveOperationsRef.current.get(operationKey) !== operation
        ) return;
        setRows((current) => current.map((item) => item.questionId === row.questionId ? resolved : item));
        if (resolved.status !== 'ACTIVE') setSelection((current) => current.filter((id) => id !== row.questionId));
      },
      () => undefined,
    ).finally(() => {
      if (resolveOperationsRef.current.get(operationKey) === operation) {
        resolveOperationsRef.current.delete(operationKey);
        if (mountedRef.current) setResolvingKeys((current) => current.filter((key) => key !== operationKey));
      }
    });
  };

  const runRetry = (operation: RetryOperation) => {
    if (operation.inFlight || operation.navigated || ownerRef.current !== operation.owner || retryOperationRef.current !== operation || !sameIds(selection, operation.ids)) return;
    operation.inFlight = true;
    setRetryState('running');
    void cbtApi.createWrongRetry(operation.ids, operation.key).then(
      (created) => {
        if (!mountedRef.current || ownerRef.current !== operation.owner || retryOperationRef.current !== operation || !sameIds(selection, operation.ids)) return;
        clearIdempotencyKey(operation.name);
        setRetryApproval({ operation, attemptId: created.attemptId, included: created.includedCount, excluded: created.excludedCount });
        setRetryState('approved');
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
    if (selection.length === 0 || retryOperationRef.current !== null) return;
    const ids = [...selection];
    const name = `wrong-retry:${ids.join(',')}`;
    const operation: RetryOperation = { owner, ids, name, key: getOrCreateIdempotencyKey(name), inFlight: true, navigated: false };
    retryOperationRef.current = operation;
    operation.inFlight = false;
    runRetry(operation);
  };

  const changeSelection = (row: WrongAnswerRow, checked: boolean) => {
    if (retryOperationRef.current !== null) {
      retryOperationRef.current = null;
      setRetryState('idle');
      setRetryApproval(null);
    }
    setSelection((current) => toggleWrongAnswerSelection(
      current,
      row.questionId,
      checked,
      row.status === 'ACTIVE',
    ));
  };

  const continueRetry = (approval: RetryApproval) => {
    const operation = approval.operation;
    if (
      operation.navigated || !mountedRef.current || ownerRef.current !== operation.owner ||
      retryOperationRef.current !== operation || !sameIds(selection, operation.ids)
    ) return;
    operation.navigated = true;
    retryOperationRef.current = null;
    navigate(`/cbt/attempts/${approval.attemptId}`);
  };

  const viewCurrent = loadedRenderKey === renderKey;
  const visibleRows = viewCurrent ? rows : [];
  const visibleSelection = viewCurrent ? selection : [];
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
        {row.status === 'ACTIVE' ? <><label><input type="checkbox" checked={visibleSelection.includes(row.questionId)} disabled={visibleSelection.length >= MAX_WRONG_ANSWER_SELECTION && !visibleSelection.includes(row.questionId)} onChange={(event) => changeSelection(row, event.target.checked)} />{row.bodyPreview} 선택</label><button type="button" disabled={resolvingKeys.includes(`${owner}:${row.questionId}`)} onClick={() => resolveRow(row)}>해결 처리</button></> : <p>해결됨</p>}
      </article></li>)}</ul>
      {nextCursor !== null ? <button type="button" disabled={loadState === 'loading'} onClick={() => load(nextCursor)}>오답 더 보기</button> : null}
      {visibleSelection.length >= MAX_WRONG_ANSWER_SELECTION ? <p role="alert">한 번에 최대 200개까지 선택할 수 있습니다.</p> : null}
      {visibleSelection.length > 0 && retryState === 'idle' ? <button type="button" onClick={submitSelection}>선택 문항 다시 풀기</button> : null}
      {viewCurrent && retryState === 'running' ? <p role="status">재응시를 만들고 있습니다.</p> : null}
      {viewCurrent && retryState === 'uncertain' ? <><p role="alert">재응시 생성 결과를 확인하지 못했습니다.</p><button type="button" onClick={() => retryOperationRef.current && runRetry(retryOperationRef.current)}>같은 요청으로 다시 시도</button></> : null}
      {viewCurrent && retryState === 'fresh-key' ? <><p role="alert">새 요청으로 다시 확인해 주세요.</p><button type="button" onClick={submitSelection}>새 요청 키로 다시 시도</button></> : null}
      {viewCurrent && retryState === 'rejected' ? <p role="alert">선택한 문항으로 재응시를 만들 수 없습니다.</p> : null}
      {viewCurrent && retryState === 'approved' && retryApproval ? <section aria-label="재응시 생성 결과"><p>포함 {retryApproval.included}개, 제외 {retryApproval.excluded}개</p><button type="button" onClick={() => continueRetry(retryApproval)}>재응시 계속하기</button></section> : null}
      {visibleSelection.length > 0 ? <Link to={`/cbt/print-builder?type=WRONG&questionIds=${visibleSelection.join(',')}`}>선택 오답 인쇄 구성</Link> : null}
    </main>
  );
}
