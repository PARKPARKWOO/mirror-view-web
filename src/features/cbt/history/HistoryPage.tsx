import { useEffect, useRef, useState } from 'react';

import { useAuthSession } from '../../../app/session/AuthSession';
import { cbtApi } from '../api/cbtApi';
import type { AttemptHistoryItem, AttemptMode, AttemptStatus } from '../api/contracts';

export function historyRenderKey(owner: string, mode: AttemptMode | 'ALL', status: AttemptStatus | 'ALL', size: number) {
  return `${owner}:${mode}:${status}:${size}`;
}

type LoadState = 'loading' | 'ready' | 'error';

const statusLabels: Record<AttemptStatus, string> = {
  IN_PROGRESS: '진행 중',
  SUBMITTED: '제출 완료',
  ABANDONED: '중단됨',
};

export function HistoryPage() {
  const { user } = useAuthSession();
  const ownerKey = user?.id ?? 'missing';
  const ownerRef = useRef(ownerKey);
  const mountedRef = useRef(true);
  const operationRef = useRef<string | null>(null);
  const [mode, setMode] = useState<AttemptMode | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<AttemptStatus | 'ALL'>('ALL');
  const [size, setSize] = useState(20);
  const renderKey = historyRenderKey(ownerKey, mode, statusFilter, size);
  const [loadedRenderKey, setLoadedRenderKey] = useState(renderKey);
  const [state, setState] = useState<LoadState>('loading');
  const [items, setItems] = useState<AttemptHistoryItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  ownerRef.current = ownerKey;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = (cursor?: string) => {
    const key = `${ownerKey}:${mode}:${statusFilter}:${size}:${cursor ?? 'first'}`;
    if (operationRef.current === key) return;
    operationRef.current = key;
    const snapshot = { ownerKey, mode, statusFilter, size, cursor };
    if (cursor === undefined) {
      setLoadedRenderKey(renderKey);
      setItems([]);
      setNextCursor(null);
    }
    setState('loading');
    void cbtApi.listMyAttempts({
      mode: mode === 'ALL' ? undefined : mode,
      status: statusFilter === 'ALL' ? undefined : statusFilter,
      cursor,
      size,
    }).then(
      (page) => {
        if (!mountedRef.current || ownerRef.current !== snapshot.ownerKey || operationRef.current !== key) return;
        setItems((current) => cursor === undefined ? page.items : [...current, ...page.items]);
        setNextCursor(page.nextCursor);
        setState('ready');
      },
      () => {
        if (mountedRef.current && ownerRef.current === snapshot.ownerKey && operationRef.current === key) setState('error');
      },
    );
  };

  useEffect(() => { load(); }, [ownerKey, mode, statusFilter, size]);

  const visibleItems = loadedRenderKey === renderKey ? items : [];
  return (
    <main className="cbt-page" aria-labelledby="history-title">
      <h1 id="history-title">응시 기록</h1>
      <label htmlFor="history-mode">응시 모드</label>
      <select id="history-mode" value={mode} onChange={(event) => setMode(event.target.value as AttemptMode | 'ALL')}>
        <option value="ALL">전체</option><option value="EXAM">시험</option><option value="PRACTICE">연습</option>
      </select>
      <label htmlFor="history-status">응시 상태</label>
      <select id="history-status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as AttemptStatus | 'ALL')}>
        <option value="ALL">전체</option><option value="IN_PROGRESS">진행 중</option><option value="SUBMITTED">제출 완료</option><option value="ABANDONED">중단됨</option>
      </select>
      <label htmlFor="history-size">페이지 크기</label>
      <select id="history-size" value={size} onChange={(event) => setSize(Number(event.target.value))}>
        <option value="20">20</option><option value="50">50</option><option value="100">100</option>
      </select>
      {state === 'loading' && visibleItems.length === 0 ? <p role="status">응시 기록을 불러오는 중입니다.</p> : null}
      {state === 'error' ? <><p role="alert">응시 기록을 불러오지 못했습니다.</p><button type="button" onClick={() => { operationRef.current = null; load(); }}>다시 시도</button></> : null}
      {state === 'ready' && visibleItems.length === 0 ? <p role="status">응시 기록이 없습니다.</p> : null}
      <ul aria-label="응시 기록 목록">
        {visibleItems.map((item) => <li key={item.attemptId}><article>
          <h2>{item.examName ?? '오답 재응시'}</h2><p>{item.paperTitle ?? '선택한 오답 문항'}</p><p>{statusLabels[item.status]}</p>
          <p>제출 시각: {item.submittedAt ?? '없음'}</p><p>점수: {item.score ?? '없음'}</p>
          <p>정답 수: {item.correctCount ?? '없음'} / {item.totalCount}</p>
        </article></li>)}
      </ul>
      {nextCursor !== null ? <button type="button" disabled={state === 'loading'} onClick={() => load(nextCursor)}>기록 더 보기</button> : null}
    </main>
  );
}
