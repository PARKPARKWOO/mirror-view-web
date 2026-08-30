import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { cbtApi } from '../api/cbtApi';
import { CbtRouteIdError, parsePositiveCbtId } from '../api/cbtId';
import type { PaperDetail } from '../api/contracts';
import { StartAttemptForm, type StartAttemptRequest } from './StartAttemptForm';

interface PaperDetailPageProps {
  onStartAttempt?(request: StartAttemptRequest): void;
}

type ParsedPaperId = { paperId: number; error: null } | { paperId: null; error: CbtRouteIdError };

function parsePaperRouteId(rawPaperId: string | undefined): ParsedPaperId {
  try {
    return { paperId: parsePositiveCbtId(rawPaperId, 'paperId'), error: null };
  } catch (error) {
    if (error instanceof CbtRouteIdError) {
      return { paperId: null, error };
    }
    throw error;
  }
}

const ignoreStartAttempt = () => undefined;

export function PaperDetailPage({ onStartAttempt = ignoreStartAttempt }: PaperDetailPageProps) {
  const { paperId: rawPaperId } = useParams();
  const parsedPaperId = useMemo(() => parsePaperRouteId(rawPaperId), [rawPaperId]);
  const [paper, setPaper] = useState<PaperDetail | null>(null);
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>(
    parsedPaperId.error === null ? 'loading' : 'error',
  );

  useEffect(() => {
    if (parsedPaperId.paperId === null) {
      setPaper(null);
      setStatus('error');
      return;
    }

    const controller = new AbortController();
    setPaper(null);
    setStatus('loading');
    void cbtApi
      .getPaper(parsedPaperId.paperId, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) {
          setPaper(value);
          setStatus('success');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStatus('error');
        }
      });

    return () => controller.abort();
  }, [parsedPaperId]);

  if (parsedPaperId.error !== null) {
    return (
      <main className="cbt-page">
        <p role="alert">잘못된 시험지 주소입니다.</p>
      </main>
    );
  }

  return (
    <main className="cbt-page" aria-labelledby="paper-title">
      {status === 'loading' ? <p role="status">시험지를 불러오는 중입니다.</p> : null}
      {status === 'error' ? <p role="alert">시험지를 불러오지 못했습니다.</p> : null}

      {paper !== null ? (
        <>
          <h1 id="paper-title">{paper.title}</h1>
          <dl>
            <div>
              <dt>시험지 식별자</dt>
              <dd>{paper.id}</dd>
            </div>
            <div>
              <dt>시험</dt>
              <dd>
                <Link to={`/cbt/exams/${encodeURIComponent(paper.examSlug)}`}>{paper.examSlug}</Link>
              </dd>
            </div>
            <div>
              <dt>연도</dt>
              <dd>{paper.year}</dd>
            </div>
            <div>
              <dt>회차</dt>
              <dd>{paper.round}</dd>
            </div>
            <div>
              <dt>시험일</dt>
              <dd>{paper.examDate}</dd>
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

          <section aria-labelledby="paper-subjects-title">
            <h2 id="paper-subjects-title">과목</h2>
            <ul>
              {paper.subjects.map((subject) => (
                <li key={subject.id}>
                  <span>{subject.name}</span> <span>{subject.questionCount}</span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="paper-sources-title">
            <h2 id="paper-sources-title">출처</h2>
            <ul>
              {paper.sourceLabels.map((sourceLabel) => (
                <li key={sourceLabel}>{sourceLabel}</li>
              ))}
            </ul>
          </section>

          <StartAttemptForm
            key={paper.id}
            paperId={paper.id}
            practiceAvailable={paper.practiceAvailable}
            examAvailable={paper.examAvailable}
            onStart={onStartAttempt}
          />
          <Link to={`/cbt/print-builder?type=FULL_PAPER&paperId=${paper.id}`}>인쇄 구성</Link>
        </>
      ) : null}
    </main>
  );
}
