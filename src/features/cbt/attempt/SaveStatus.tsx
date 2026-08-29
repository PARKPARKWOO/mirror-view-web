import type { SaveStatus as SaveStatusValue } from './attemptReducer';

interface SaveStatusProps {
  questionSequence: number;
  status: SaveStatusValue;
  disabled: boolean;
  onRetry(): void;
}

const statusLabels: Record<SaveStatusValue, string> = {
  idle: '선택 전',
  saving: '저장 중',
  saved: '저장됨',
  'retry-needed': '저장 재시도 필요',
};

export function SaveStatus({
  questionSequence,
  status,
  disabled,
  onRetry,
}: SaveStatusProps) {
  return (
    <div role="status" aria-live="polite" aria-atomic="true">
      <span>{statusLabels[status]}</span>
      {status === 'retry-needed' ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onRetry}
          aria-label={`${questionSequence}번 답안 저장 다시 시도`}
        >
          답안 저장 다시 시도
        </button>
      ) : null}
    </div>
  );
}
