import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

interface SubmitDialogProps {
  open: boolean;
  pending: boolean;
  onCancel(): void;
  onConfirm(): void;
}

const focusableSelector = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function focusableElements(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector)).filter(
    (element) => element.tabIndex >= 0,
  );
}

export function SubmitDialog({
  open,
  pending,
  onCancel,
  onConfirm,
}: SubmitDialogProps) {
  const portalRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const portal = portalRef.current;
    if (portal === null) return;

    const trigger = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const backgroundStates = Array.from(document.body.children)
      .filter((element) => element !== portal)
      .map((element) => ({ element, inert: element.hasAttribute('inert') }));

    for (const { element } of backgroundStates) {
      element.setAttribute('inert', '');
    }

    const blockOutsideInteraction = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node) || portal.contains(target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const containFocus = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof Node && portal.contains(target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const dialog = dialogRef.current;
      const focusTarget = dialog === null
        ? null
        : focusableElements(dialog)[0] ?? dialog;
      focusTarget?.focus();
    };

    document.addEventListener('pointerdown', blockOutsideInteraction, true);
    document.addEventListener('mousedown', blockOutsideInteraction, true);
    document.addEventListener('click', blockOutsideInteraction, true);
    document.addEventListener('keydown', blockOutsideInteraction, true);
    document.addEventListener('focusin', containFocus, true);
    cancelButtonRef.current?.focus();

    return () => {
      document.removeEventListener('pointerdown', blockOutsideInteraction, true);
      document.removeEventListener('mousedown', blockOutsideInteraction, true);
      document.removeEventListener('click', blockOutsideInteraction, true);
      document.removeEventListener('keydown', blockOutsideInteraction, true);
      document.removeEventListener('focusin', containFocus, true);
      for (const { element, inert } of backgroundStates) {
        if (!inert) element.removeAttribute('inert');
      }
      if (trigger?.isConnected) trigger.focus();
    };
  }, [open]);

  useLayoutEffect(() => {
    if (open && pending) dialogRef.current?.focus();
  }, [open, pending]);

  if (!open) return null;

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!pending) onCancel();
      return;
    }
    if (event.key !== 'Tab') return;

    const dialog = dialogRef.current;
    if (dialog === null) return;
    const elements = focusableElements(dialog);
    if (elements.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }

    const first = elements[0];
    const last = elements[elements.length - 1];
    const activeElement = document.activeElement;
    if (event.shiftKey && (activeElement === first || !dialog.contains(activeElement))) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && (activeElement === last || !dialog.contains(activeElement))) {
      event.preventDefault();
      first?.focus();
    }
  };

  return createPortal(
    <div ref={portalRef} className="cbt-submit-dialog-backdrop">
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="attempt-submit-dialog-title"
        aria-describedby="attempt-submit-dialog-description"
        aria-busy={pending}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <h2 id="attempt-submit-dialog-title">응시를 제출하시겠습니까?</h2>
        <p id="attempt-submit-dialog-description">
          저장 중인 답안을 모두 반영한 뒤 제출합니다.
        </p>
        <button ref={cancelButtonRef} type="button" disabled={pending} onClick={onCancel}>
          취소
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (!pending) onConfirm();
          }}
        >
          제출 확정
        </button>
      </section>
    </div>,
    document.body,
  );
}
