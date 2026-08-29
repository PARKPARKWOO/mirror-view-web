import { fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SubmitDialog } from './SubmitDialog';

function DialogHarness({
  onBackground = vi.fn(),
  onConfirm = vi.fn(),
}: {
  onBackground?: () => void;
  onConfirm?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        제출 열기
      </button>
      <button type="button" onClick={onBackground}>
        배경 작업
      </button>
      <SubmitDialog
        open={open}
        pending={pending}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          onConfirm();
          setPending(true);
        }}
      />
    </>
  );
}

describe('SubmitDialog modal semantics', () => {
  it('wraps Tab and Shift+Tab within the dialog', () => {
    render(<DialogHarness />);
    fireEvent.click(screen.getByRole('button', { name: '제출 열기' }));

    const dialog = screen.getByRole('dialog', { name: '응시를 제출하시겠습니까?' });
    const cancel = within(dialog).getByRole('button', { name: '취소' });
    const confirm = within(dialog).getByRole('button', { name: '제출 확정' });
    expect(cancel).toHaveFocus();

    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true });
    expect(confirm).toHaveFocus();
    fireEvent.keyDown(confirm, { key: 'Tab' });
    expect(cancel).toHaveFocus();
  });

  it('makes the background inert and blocks pointer or programmatic focus interaction', () => {
    const onBackground = vi.fn();
    const view = render(<DialogHarness onBackground={onBackground} />);
    fireEvent.click(screen.getByRole('button', { name: '제출 열기' }));

    const dialog = screen.getByRole('dialog', { name: '응시를 제출하시겠습니까?' });
    const cancel = within(dialog).getByRole('button', { name: '취소' });
    const background = screen.getByRole('button', { name: '배경 작업' });
    expect(view.container).toHaveAttribute('inert');

    fireEvent.click(background);
    background.focus();
    expect(onBackground).not.toHaveBeenCalled();
    expect(cancel).toHaveFocus();
  });

  it('closes with Escape and restores focus to the trigger', () => {
    render(<DialogHarness />);
    const trigger = screen.getByRole('button', { name: '제출 열기' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: '응시를 제출하시겠습니까?' });
    expect(dialog).toHaveAttribute('aria-describedby', 'attempt-submit-dialog-description');
    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('restores trigger focus when the open dialog unmounts under StrictMode', () => {
    function Fixture({ showDialog }: { showDialog: boolean }) {
      return (
        <>
          <button type="button">외부 제출 트리거</button>
          {showDialog ? (
            <SubmitDialog open pending={false} onCancel={vi.fn()} onConfirm={vi.fn()} />
          ) : null}
        </>
      );
    }

    const view = render(
      <StrictMode>
        <Fixture showDialog={false} />
      </StrictMode>,
    );
    const trigger = screen.getByRole('button', { name: '외부 제출 트리거' });
    trigger.focus();
    view.rerender(
      <StrictMode>
        <Fixture showDialog />
      </StrictMode>,
    );
    expect(screen.getByRole('button', { name: '취소' })).toHaveFocus();

    view.rerender(
      <StrictMode>
        <Fixture showDialog={false} />
      </StrictMode>,
    );
    expect(trigger).toHaveFocus();
  });

  it('allows one confirm while pending and ignores Escape and background interaction', () => {
    const onBackground = vi.fn();
    const onConfirm = vi.fn();
    render(<DialogHarness onBackground={onBackground} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: '제출 열기' }));

    const confirm = screen.getByRole('button', { name: '제출 확정' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    const dialog = screen.getByRole('dialog', { name: '응시를 제출하시겠습니까?' });
    expect(dialog).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(dialog).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: '배경 작업' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onBackground).not.toHaveBeenCalled();
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '취소' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: '제출 확정' })).toBeDisabled();
  });
});
