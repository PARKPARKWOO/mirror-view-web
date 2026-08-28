import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

import { useAuthSession } from './AuthSession';

export function RequireUser({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { status, beginLogin } = useAuthSession();
  const returnTo = `${location.pathname}${location.search}${location.hash}`;

  if (status === 'checking') {
    return <p role="status">로그인 상태를 확인하고 있습니다.</p>;
  }

  if (status === 'anonymous') {
    return (
      <section aria-labelledby="login-required-title">
        <h1 id="login-required-title">로그인이 필요합니다</h1>
        <p>내 학습 기록을 보려면 로그인해 주세요.</p>
        <button type="button" onClick={() => beginLogin(returnTo)}>
          카카오로 로그인
        </button>
      </section>
    );
  }

  return children;
}
