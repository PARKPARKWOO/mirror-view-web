import { Link } from 'react-router-dom';

import type { ExamCategory } from '../api/contracts';
import { useCatalogSearch } from './useCatalogSearch';

const categoryLabels: Record<ExamCategory, string> = {
  PUBLIC_SERVICE: '공무원',
  CERTIFICATION: '자격증',
};

export function CatalogPage() {
  const catalog = useCatalogSearch();

  return (
    <main className="cbt-page" aria-labelledby="catalog-title">
      <h1 id="catalog-title">시험 찾기</h1>

      <form role="search" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor="catalog-query">시험명 검색</label>
        <input
          id="catalog-query"
          type="search"
          value={catalog.query}
          onChange={(event) => catalog.setQuery(event.target.value)}
        />

        <label htmlFor="catalog-category">시험 분류</label>
        <select
          id="catalog-category"
          value={catalog.category}
          onChange={(event) =>
            catalog.setCategory(event.target.value as ExamCategory | 'ALL')
          }
        >
          <option value="ALL">전체</option>
          <option value="PUBLIC_SERVICE">공무원</option>
          <option value="CERTIFICATION">자격증</option>
        </select>
      </form>

      {catalog.status === 'loading' && catalog.exams.length === 0 ? (
        <p role="status">시험을 불러오는 중입니다.</p>
      ) : null}
      {catalog.status === 'error' ? (
        <p role="alert">시험 목록을 불러오지 못했습니다.</p>
      ) : null}
      {catalog.status === 'success' && catalog.exams.length === 0 ? (
        <p role="status">검색 결과가 없습니다.</p>
      ) : null}

      {catalog.exams.length > 0 ? (
        <ul aria-label="시험 목록">
          {catalog.exams.map((exam) => (
            <li key={exam.slug}>
              <article>
                <h2>
                  <Link to={`/cbt/exams/${encodeURIComponent(exam.slug)}`}>{exam.name}</Link>
                </h2>
                <p>{categoryLabels[exam.category]}</p>
                <p>{exam.organization}</p>
                <dl>
                  <div>
                    <dt>공개 시험지 수</dt>
                    <dd>{exam.publishedPaperCount}</dd>
                  </div>
                </dl>
              </article>
            </li>
          ))}
        </ul>
      ) : null}

      {catalog.nextCursor !== null ? (
        <button
          type="button"
          disabled={catalog.status === 'loading'}
          onClick={() => void catalog.loadNext()}
        >
          시험 더 보기
        </button>
      ) : null}
    </main>
  );
}
