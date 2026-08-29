import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { ApiError } from '../../../app/api/apiError';
import { cbtApi, type PaperFilters } from '../api/cbtApi';
import type { ExamDetail, PaperSummary } from '../api/contracts';

const PAPER_PAGE_SIZE = 20;

interface PaperFilterSnapshot {
  year: string;
  round: string;
  subjectId: string;
}

interface PaperGeneration {
  id: number;
  examSlug: string;
  filters: PaperFilterSnapshot;
  controller: AbortController;
  loading: boolean;
  requestedCursors: Set<string>;
}

function buildPaperFilters(snapshot: PaperFilterSnapshot, cursor?: string): PaperFilters {
  const filters: PaperFilters = { size: PAPER_PAGE_SIZE };

  if (snapshot.year !== '') {
    filters.year = Number(snapshot.year);
  }
  if (snapshot.round !== '') {
    filters.round = snapshot.round;
  }
  if (snapshot.subjectId !== '') {
    filters.subjectId = Number(snapshot.subjectId);
  }
  if (cursor !== undefined) {
    filters.cursor = cursor;
  }

  return filters;
}

export function ExamDetailPage() {
  const { examSlug = '' } = useParams();
  const [exam, setExam] = useState<ExamDetail | null>(null);
  const [examStatus, setExamStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [examError, setExamError] = useState<ApiError | null>(null);
  const [year, setYear] = useState('');
  const [round, setRound] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [paperStatus, setPaperStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const mountedRef = useRef(false);
  const paperGenerationIdRef = useRef(0);
  const activePaperGenerationRef = useRef<PaperGeneration | null>(null);
  const nextCursorRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setExam(null);
    setExamError(null);
    setExamStatus('loading');

    void cbtApi
      .getExam(examSlug, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted && mountedRef.current) {
          setExam(value);
          setExamStatus('success');
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && mountedRef.current) {
          setExamError(
            error instanceof ApiError
              ? error
              : new ApiError(0, 'NETWORK_ERROR', '시험을 불러오지 못했습니다.'),
          );
          setExamStatus('error');
        }
      });

    return () => controller.abort();
  }, [examSlug]);

  const isCurrentPaperGeneration = useCallback((generation: PaperGeneration) => {
    return (
      mountedRef.current &&
      activePaperGenerationRef.current === generation &&
      !generation.controller.signal.aborted
    );
  }, []);

  const requestPaperPage = useCallback(
    async (generation: PaperGeneration, cursor: string | undefined, append: boolean) => {
      generation.loading = true;
      setPaperStatus('loading');

      try {
        const page = await cbtApi.listPapers(
          generation.examSlug,
          buildPaperFilters(generation.filters, cursor),
          generation.controller.signal,
        );

        if (!isCurrentPaperGeneration(generation)) {
          return;
        }

        setPapers((current) => (append ? [...current, ...page.items] : [...page.items]));
        nextCursorRef.current = page.nextCursor;
        setNextCursor(page.nextCursor);
        setPaperStatus('success');
      } catch {
        if (!isCurrentPaperGeneration(generation)) {
          return;
        }

        nextCursorRef.current = null;
        setNextCursor(null);
        setPaperStatus('error');
      } finally {
        generation.loading = false;
      }
    },
    [isCurrentPaperGeneration],
  );

  useEffect(() => {
    activePaperGenerationRef.current?.controller.abort();
    const generation: PaperGeneration = {
      id: paperGenerationIdRef.current + 1,
      examSlug,
      filters: { year, round, subjectId },
      controller: new AbortController(),
      loading: false,
      requestedCursors: new Set<string>(),
    };
    paperGenerationIdRef.current = generation.id;
    activePaperGenerationRef.current = generation;
    nextCursorRef.current = null;
    setPapers([]);
    setNextCursor(null);
    setPaperStatus('loading');
    void requestPaperPage(generation, undefined, false);

    return () => generation.controller.abort();
  }, [examSlug, requestPaperPage, round, subjectId, year]);

  const loadNext = useCallback(async () => {
    const generation = activePaperGenerationRef.current;
    const cursor = nextCursorRef.current;

    if (
      generation === null ||
      cursor === null ||
      generation.loading ||
      generation.requestedCursors.has(cursor) ||
      !isCurrentPaperGeneration(generation)
    ) {
      return;
    }

    generation.requestedCursors.add(cursor);
    await requestPaperPage(generation, cursor, true);
  }, [isCurrentPaperGeneration, requestPaperPage]);

  const examNotFound = examError?.code === 'CBT_EXAM_NOT_FOUND';

  return (
    <main className="cbt-page" aria-labelledby="exam-title">
      {examStatus === 'loading' ? <p role="status">시험 정보를 불러오는 중입니다.</p> : null}
      {examStatus === 'error' ? (
        <div role="alert">
          <h1 id="exam-title">
            {examNotFound ? '시험을 찾을 수 없습니다.' : '시험 정보를 불러오지 못했습니다.'}
          </h1>
        </div>
      ) : null}

      {exam !== null ? (
        <>
          <h1 id="exam-title">{exam.name}</h1>
          <p>{exam.organization}</p>
          <dl>
            <div>
              <dt>공개 시험지 수</dt>
              <dd>{exam.publishedPaperCount}</dd>
            </div>
          </dl>

          <form aria-label="시험지 필터" onSubmit={(event) => event.preventDefault()}>
            <label htmlFor="paper-year">연도</label>
            <select id="paper-year" value={year} onChange={(event) => setYear(event.target.value)}>
              <option value="">전체 연도</option>
              {exam.years.map((examYear) => (
                <option key={examYear} value={examYear}>
                  {examYear}
                </option>
              ))}
            </select>

            <label htmlFor="paper-round">회차</label>
            <input
              id="paper-round"
              type="text"
              value={round}
              onChange={(event) => setRound(event.target.value)}
            />

            <label htmlFor="paper-subject">과목</label>
            <select
              id="paper-subject"
              value={subjectId}
              onChange={(event) => setSubjectId(event.target.value)}
            >
              <option value="">전체 과목</option>
              {exam.subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
          </form>
        </>
      ) : null}

      {examStatus !== 'error' && paperStatus === 'loading' && papers.length === 0 ? (
        <p role="status">시험지를 불러오는 중입니다.</p>
      ) : null}
      {examStatus !== 'error' && paperStatus === 'error' ? (
        <p role="alert">시험지 목록을 불러오지 못했습니다.</p>
      ) : null}
      {examStatus !== 'error' && paperStatus === 'success' && papers.length === 0 ? (
        <p role="status">등록된 시험지가 없습니다.</p>
      ) : null}

      {examStatus !== 'error' && papers.length > 0 ? (
        <ul aria-label="시험지 목록">
          {papers.map((paper) => (
            <li key={paper.id}>
              <article>
                <h2>
                  <Link to={`/cbt/papers/${paper.id}`}>{paper.title}</Link>
                </h2>
                <dl>
                  <div>
                    <dt>연도</dt>
                    <dd>{paper.year}</dd>
                  </div>
                  <div>
                    <dt>회차</dt>
                    <dd>{paper.round}</dd>
                  </div>
                  <div>
                    <dt>시험 시간(분)</dt>
                    <dd>{paper.durationMinutes}</dd>
                  </div>
                  <div>
                    <dt>문항 수</dt>
                    <dd>{paper.questionCount}</dd>
                  </div>
                </dl>
              </article>
            </li>
          ))}
        </ul>
      ) : null}

      {examStatus !== 'error' && nextCursor !== null ? (
        <button type="button" disabled={paperStatus === 'loading'} onClick={() => void loadNext()}>
          시험지 더 보기
        </button>
      ) : null}
    </main>
  );
}
