import { useEffect, useRef } from 'react';

interface SubmitDialogProps {
  open: boolean;
  pending: boolean;
  onCancel(): void;
  onConfirm(): void;
}

export function SubmitDialog({
  open,
  pending,
  onCancel,
  onConfirm,
}: SubmitDialogProps) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) cancelButtonRef.current?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="attempt-submit-dialog-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !pending) onCancel();
      }}
    >
      <h2 id="attempt-submit-dialog-title">응시를 제출하시겠습니까?</h2>
      <p>저장 중인 답안을 모두 반영한 뒤 제출합니다.</p>
      <button ref={cancelButtonRef} type="button" disabled={pending} onClick={onCancel}>
        취소
      </button>
      <button type="button" disabled={pending} onClick={onConfirm}>
        제출 확정
      </button>
    </section>
  );
}
