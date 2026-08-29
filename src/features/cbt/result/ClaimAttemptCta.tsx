import { useLocation } from 'react-router-dom';

import { useAuthSession } from '../../../app/session/AuthSession';
import { pendingClaimStore } from '../session/pendingClaimStore';

export function ClaimAttemptCta({ attemptId }: { attemptId: number }) {
  const location = useLocation();
  const { beginLogin } = useAuthSession();

  const beginClaim = () => {
    const canonicalReturnTo = `/cbt/attempts/${attemptId}/result`;
    const currentReturnTo = `${location.pathname}${location.search}${location.hash}`;
    let returnTo = currentReturnTo;

    try {
      pendingClaimStore.set({ attemptId, returnTo });
    } catch {
      returnTo = canonicalReturnTo;
      pendingClaimStore.set({ attemptId, returnTo });
    }

    beginLogin(returnTo);
  };

  return (
    <section aria-labelledby="claim-attempt-title">
      <h2 id="claim-attempt-title">내 학습 기록에 저장</h2>
      <p>로그인하면 이 응시 결과를 내 학습 기록으로 가져올 수 있습니다.</p>
      <button type="button" onClick={beginClaim}>
        로그인하고 내 기록에 저장
      </button>
    </section>
  );
}
