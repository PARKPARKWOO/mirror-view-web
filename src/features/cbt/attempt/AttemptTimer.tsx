import { useEffect, useRef, useState } from 'react';

import { formatRemainingTime, remainingMilliseconds } from './deadline';

interface AttemptTimerProps {
  deadlineAt: string;
  onExpire(): void;
}

export function AttemptTimer({ deadlineAt, onExpire }: AttemptTimerProps) {
  const [remaining, setRemaining] = useState(() => remainingMilliseconds(deadlineAt));
  const expiredRef = useRef(false);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    expiredRef.current = false;

    const recompute = () => {
      const nextRemaining = remainingMilliseconds(deadlineAt);
      setRemaining(nextRemaining);

      if (nextRemaining === 0 && !expiredRef.current) {
        expiredRef.current = true;
        onExpireRef.current();
      }
    };

    recompute();
    const intervalId = window.setInterval(recompute, 1_000);
    document.addEventListener('visibilitychange', recompute);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', recompute);
    };
  }, [deadlineAt]);

  return (
    <time
      role="timer"
      aria-label="남은 시간"
      dateTime={`PT${Math.ceil(remaining / 1_000)}S`}
    >
      {formatRemainingTime(remaining)}
    </time>
  );
}
