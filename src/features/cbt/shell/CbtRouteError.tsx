import { isRouteErrorResponse, useRouteError } from 'react-router-dom';

export function CbtRouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? '요청한 페이지를 불러오지 못했습니다.'
    : '일시적인 오류가 발생했습니다.';

  return (
    <main className="cbt-page" aria-labelledby="cbt-route-error-title">
      <h1 id="cbt-route-error-title">페이지를 불러올 수 없습니다</h1>
      <p>{message}</p>
    </main>
  );
}
