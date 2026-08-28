import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

import { useAuthSession } from './AuthSession';
import { loginReturnStore } from './loginReturnStore';

export function LoginCallbackPage() {
  const navigate = useNavigate();
  const { status, beginLogin } = useAuthSession();
  const authenticatedReturnToRef = useRef<string | null>(null);

  useEffect(() => {
    if (status === 'authenticated') {
      authenticatedReturnToRef.current ??= loginReturnStore.consume();
      navigate(authenticatedReturnToRef.current, { replace: true });
    }
  }, [navigate, status]);

  if (status === 'checking' || status === 'authenticated') {
    return <p role="status">로그인 결과를 확인하고 있습니다.</p>;
  }

  return (
    <main>
      <h1>로그인을 완료하지 못했습니다</h1>
      <p>카카오 로그인을 다시 시도해 주세요.</p>
      <button type="button" onClick={() => beginLogin(loginReturnStore.load())}>
        카카오 로그인 다시 시도
      </button>
    </main>
  );
}
