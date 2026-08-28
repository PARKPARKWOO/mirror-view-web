import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { useAuthSession } from './AuthSession';
import { loginReturnStore, sanitizeInternalReturnPath } from './loginReturnStore';

interface LoginLocationState {
  returnTo?: unknown;
}

export function LoginPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { status, beginLogin } = useAuthSession();
  const state = location.state as LoginLocationState | null;
  const returnTo = sanitizeInternalReturnPath(state?.returnTo);
  const authenticatedReturnToRef = useRef<string | null>(null);

  useEffect(() => {
    if (status !== 'authenticated') {
      return;
    }

    authenticatedReturnToRef.current ??= loginReturnStore.consume();
    navigate(authenticatedReturnToRef.current, { replace: true });
  }, [navigate, status]);

  if (status === 'checking' || status === 'authenticated') {
    return <p role="status">로그인 상태를 확인하고 있습니다.</p>;
  }

  return (
    <main>
      <h1>로그인</h1>
      <p>학습 기록과 오답 노트를 이어서 사용하세요.</p>
      <button type="button" onClick={() => beginLogin(returnTo)}>
        카카오로 계속하기
      </button>
    </main>
  );
}
