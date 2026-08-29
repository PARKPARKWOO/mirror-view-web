import type { AttemptResult } from '../api/contracts';

export function ResultSummary({ result }: { result: AttemptResult }) {
  return (
    <section aria-labelledby="result-summary-title">
      <h2 id="result-summary-title">결과 요약</h2>
      <dl>
        <div>
          <dt>점수</dt>
          <dd>{result.score}</dd>
        </div>
        <div>
          <dt>정답 수</dt>
          <dd>
            {result.correctCount} / {result.totalCount}
          </dd>
        </div>
        <div>
          <dt>제출 시각</dt>
          <dd>{result.submittedAt}</dd>
        </div>
      </dl>
    </section>
  );
}
