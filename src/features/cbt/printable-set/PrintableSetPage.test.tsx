import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { parse } from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../app/api/apiError';
import {
  printableAnswerKeyContract,
  printableExplanationsContract,
  printableQuestionsOnlyContract,
} from '../../../test/fixtures/cbtFixtures';
import { renderAppAt } from '../../../test/render';
import { cbtApi } from '../api/cbtApi';
import { CbtContractError, type PrintablePreview } from '../api/contracts';
import { guestSecretStore } from '../session/guestSecretStore';

const printStyles = readFileSync(
  'src/features/cbt/printable-set/print.css',
  'utf8',
);
const FUTURE_EXPIRY = '2099-08-12T00:00:00Z';
const TOKEN = 'opaque-print-token-that-must-never-render';
const originalDocumentFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
const originalDecode = Object.getOwnPropertyDescriptor(
  HTMLImageElement.prototype,
  'decode',
);

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function preview(value: unknown): PrintablePreview {
  return structuredClone(value) as PrintablePreview;
}

function questionsOnly(): PrintablePreview {
  return preview(printableQuestionsOnlyContract.data);
}

function answerKey(): PrintablePreview {
  return preview(printableAnswerKeyContract.data);
}

function explanations(): PrintablePreview {
  return preview(printableExplanationsContract.data);
}

function installFontsReady(ready: Promise<unknown>): void {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { ready },
  });
}

function installImageDecode(decode: () => Promise<void>): void {
  Object.defineProperty(HTMLImageElement.prototype, 'decode', {
    configurable: true,
    value: decode,
  });
}

beforeEach(() => {
  window.sessionStorage.clear();
  installFontsReady(Promise.resolve());
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
});

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });

  if (originalDocumentFonts === undefined) {
    Reflect.deleteProperty(document, 'fonts');
  } else {
    Object.defineProperty(document, 'fonts', originalDocumentFonts);
  }

  if (originalDecode === undefined) {
    Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
  } else {
    Object.defineProperty(HTMLImageElement.prototype, 'decode', originalDecode);
  }
});

describe('PrintableSet route security boundary', () => {
  it.each([
    '0',
    '01',
    '+1',
    '-1',
    '1.5',
    '1e3',
    `${Number.MAX_SAFE_INTEGER + 1}`,
  ])('rejects invalid route id %s before secret or API access', async (rawId) => {
    const readSecret = vi.spyOn(guestSecretStore, 'getPrintable');
    const getPreview = vi.spyOn(cbtApi, 'getPrintablePreview');

    renderAppAt(`/cbt/print/${encodeURIComponent(rawId)}`);

    expect(await screen.findByRole('alert')).toHaveTextContent('잘못된 인쇄 주소입니다.');
    expect(readSecret).not.toHaveBeenCalled();
    expect(getPreview).not.toHaveBeenCalled();
  });

  it('snapshots and sends the exact stored guest token even while authenticated', async () => {
    guestSecretStore.putPrintable(71, TOKEN, FUTURE_EXPIRY);
    const readSecret = vi.spyOn(guestSecretStore, 'getPrintable');
    const getPreview = vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(questionsOnly());

    renderAppAt('/cbt/print/71', { session: 'authenticated' });

    expect(await screen.findByRole('heading', {
      name: 'Example Certification · 2026 1회',
    })).toBeVisible();
    expect(readSecret).toHaveBeenCalledWith(71);
    expect(getPreview).toHaveBeenCalledTimes(1);
    expect(getPreview.mock.calls[0]?.[0]).toBe(71);
    expect(getPreview.mock.calls[0]?.[1]).toBe(TOKEN);
    expect(getPreview.mock.calls[0]?.[2]).toEqual(expect.objectContaining({ aborted: false }));
    expect(document.documentElement.innerHTML).not.toContain(TOKEN);
  });

  it('reads a USER-owned set without inventing a printable token', async () => {
    const getPreview = vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(questionsOnly());

    renderAppAt('/cbt/print/71', { session: 'authenticated' });

    expect(await screen.findByRole('heading', {
      name: 'Example Certification · 2026 1회',
    })).toBeVisible();
    expect(getPreview.mock.calls[0]?.[1]).toBeUndefined();
    expect(getPreview.mock.calls[0]?.[2]).toEqual(expect.objectContaining({ aborted: false }));
  });

  it('aborts and ignores a stale route completion', async () => {
    const first = deferred<PrintablePreview>();
    const second = deferred<PrintablePreview>();
    const getPreview = vi
      .spyOn(cbtApi, 'getPrintablePreview')
      .mockImplementation((id) => (id === 71 ? first.promise : second.promise));
    const { router } = renderAppAt('/cbt/print/71');
    await waitFor(() => expect(getPreview).toHaveBeenCalledTimes(1));
    const firstSignal = getPreview.mock.calls[0]?.[2];

    await act(async () => {
      await router.navigate('/cbt/print/72');
    });
    await waitFor(() => expect(getPreview).toHaveBeenCalledTimes(2));
    const newer = questionsOnly();
    newer.set.printableSetId = 72;
    newer.set.title = '새 인쇄 세트';
    await act(async () => second.resolve(newer));

    expect(await screen.findByRole('heading', { name: '새 인쇄 세트' })).toBeVisible();
    expect(firstSignal?.aborted).toBe(true);

    const stale = questionsOnly();
    stale.set.title = '절대 보이면 안 되는 이전 세트';
    await act(async () => first.resolve(stale));
    expect(screen.queryByText('절대 보이면 안 되는 이전 세트')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '새 인쇄 세트' })).toBeVisible();
  });

  it('aborts on unmount and ignores the late completion', async () => {
    const pending = deferred<PrintablePreview>();
    const getPreview = vi.spyOn(cbtApi, 'getPrintablePreview').mockReturnValue(pending.promise);
    const view = renderAppAt('/cbt/print/71');
    await waitFor(() => expect(getPreview).toHaveBeenCalledTimes(1));
    const signal = getPreview.mock.calls[0]?.[2];

    view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => pending.resolve(questionsOnly()));
    expect(document.querySelector('.print-document')).not.toBeInTheDocument();
  });

  it('keeps a post-commit font failure terminal and retries with a fresh wait', async () => {
    const firstFonts = deferred<void>();
    const secondFonts = deferred<void>();
    let fontReadCount = 0;
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      get: () => ({ ready: fontReadCount++ === 0 ? firstFonts.promise : secondFonts.promise }),
    });
    const getPreview = vi
      .spyOn(cbtApi, 'getPrintablePreview')
      .mockResolvedValue(questionsOnly());
    renderAppAt('/cbt/print/71');
    const firstAction = await screen.findByRole('button', { name: '인쇄 / PDF로 저장' });
    expect(firstAction).toBeDisabled();
    expect(fontReadCount).toBe(1);
    const signal = getPreview.mock.calls[0]?.[2];

    await act(async () => firstFonts.reject(new Error('font internals')));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '인쇄 세트를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(signal?.aborted).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    await waitFor(() => expect(getPreview).toHaveBeenCalledTimes(2));
    const retryAction = await screen.findByRole('button', { name: '인쇄 / PDF로 저장' });
    expect(retryAction).toBeDisabled();
    expect(fontReadCount).toBe(2);

    await act(async () => secondFonts.resolve());
    await waitFor(() => expect(retryAction).toBeEnabled());
  });
});

describe('PrintDocument structural rendering', () => {
  it('renders QUESTIONS_ONLY without any hidden or data answer disclosure', async () => {
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(questionsOnly());

    renderAppAt('/cbt/print/71');

    expect(await screen.findByRole('heading', {
      name: 'Example Certification · 2026 1회',
    })).toBeVisible();
    expect(screen.getByText('1번')).toBeVisible();
    expect(screen.getByText('Which option is correct?')).toBeVisible();
    expect(screen.getByText('1번 Alpha')).toBeVisible();
    expect(screen.getByText('2번 Beta')).toBeVisible();
    expect(screen.getAllByText('출처: Example Authority archive')).toHaveLength(2);
    expect(screen.getByRole('img', { name: 'Reference diagram' })).toHaveAttribute(
      'src',
      '/api/v1/cbt/assets/81',
    );
    expect(document.querySelector('.print-document')).toHaveClass(
      'print-document--numbered',
    );
    expect(document.querySelector('.print-page-number')).toBeInTheDocument();
    expect(document.querySelector('.answer-section')).not.toBeInTheDocument();
    expect(document.querySelector('[hidden]')).not.toBeInTheDocument();
    expect(document.querySelector('[data-answer], [data-correct-choice]')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('answerKey');
    expect(document.body.innerHTML).not.toContain('correctChoiceNo');
  });

  it('renders the separate answer key with server-provided sequence and choice numbers', async () => {
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(answerKey());

    renderAppAt('/cbt/print/71');

    expect(await screen.findByRole('heading', { name: '정답표' })).toBeVisible();
    const section = document.querySelector('.answer-section');
    expect(section).toHaveTextContent('1번 문제 정답: 1번');
    expect(section).toHaveTextContent('2번 문제 정답: 2번');
    expect(section).not.toHaveTextContent('해설');
    expect(section).not.toHaveTextContent('내가 선택한 답');
  });

  it('renders non-contiguous answer-key sequences exactly once without ordered-list markers', async () => {
    const value = answerKey();
    value.questions[0]!.sequence = 2;
    value.questions[1]!.sequence = 10;
    value.answerKey[0]!.sequence = 2;
    value.answerKey[1]!.sequence = 10;
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(value);

    renderAppAt('/cbt/print/71');

    expect(await screen.findByRole('heading', { name: '정답표' })).toBeVisible();
    const section = document.querySelector('.answer-section');
    expect(section?.querySelector('ol')).not.toBeInTheDocument();
    expect(section?.textContent?.match(/2번 문제/g)).toHaveLength(1);
    expect(section?.textContent?.match(/10번 문제/g)).toHaveLength(1);
  });

  it('renders explanations and gates nullable user answers with the server option', async () => {
    const withUserAnswer = explanations();
    const withoutUserAnswer = explanations();
    withoutUserAnswer.set.printableSetId = 72;
    withoutUserAnswer.set.options.showUserAnswer = false;
    const getPreview = vi
      .spyOn(cbtApi, 'getPrintablePreview')
      .mockResolvedValueOnce(withUserAnswer)
      .mockResolvedValueOnce(withoutUserAnswer);

    const { router } = renderAppAt('/cbt/print/71');

    expect(await screen.findByRole('heading', { name: '정답 및 해설' })).toBeVisible();
    const section = document.querySelector('.answer-section');
    expect(section).toHaveTextContent('1번 문제 정답: 1번');
    expect(section).toHaveTextContent('내가 선택한 답: 2번');
    expect(section).toHaveTextContent('2번 문제 정답: 2번');
    expect(section).toHaveTextContent('해설: Delta is correct.');
    expect(section).toHaveTextContent('내가 선택한 답: 1번');

    await act(async () => router.navigate('/cbt/print/72'));
    expect(await screen.findByRole('heading', { name: '정답 및 해설' })).toBeVisible();
    expect(document.body).not.toHaveTextContent('내가 선택한 답:');
    expect(getPreview).toHaveBeenCalledTimes(2);
  });

  it('renders non-contiguous explanation sequences exactly once without ordered-list markers', async () => {
    const value = explanations();
    value.questions[0]!.sequence = 2;
    value.questions[1]!.sequence = 10;
    value.answers[0]!.sequence = 2;
    value.answers[1]!.sequence = 10;
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(value);

    renderAppAt('/cbt/print/71');

    expect(await screen.findByRole('heading', { name: '정답 및 해설' })).toBeVisible();
    const section = document.querySelector('.answer-section');
    expect(section?.querySelector('ol')).not.toBeInTheDocument();
    expect(section?.textContent?.match(/2번 문제/g)).toHaveLength(1);
    expect(section?.textContent?.match(/10번 문제/g)).toHaveLength(1);
  });

  it('applies source, page-number, working-space options without reordering choices', async () => {
    const value = questionsOnly();
    value.set.options.showSource = false;
    value.set.options.showPageNumber = false;
    value.set.options.showWorkingSpace = true;
    value.set.options.shuffleChoices = true;
    value.questions[0]!.choices.reverse();
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(value);

    renderAppAt('/cbt/print/71');

    expect(await screen.findByRole('heading', {
      name: 'Example Certification · 2026 1회',
    })).toBeVisible();
    const firstQuestion = document.querySelectorAll('.print-question')[0];
    expect(firstQuestion).toHaveTextContent('2번 Beta');
    expect(firstQuestion).toHaveTextContent('1번 Alpha');
    expect(firstQuestion?.textContent?.indexOf('2번 Beta')).toBeLessThan(
      firstQuestion?.textContent?.indexOf('1번 Alpha') ?? 0,
    );
    expect(screen.queryByText(/출처:/)).not.toBeInTheDocument();
    expect(document.querySelector('.print-document')).not.toHaveClass(
      'print-document--numbered',
    );
    expect(document.querySelector('.print-page-number')).not.toBeInTheDocument();
    expect(document.querySelectorAll('.working-space')).toHaveLength(2);
  });

  it('renders backend strings only as text nodes', async () => {
    const value = explanations();
    value.set.title = '<svg onload="window.print()">unsafe title</svg>';
    value.questions[0]!.body = '<script>window.print()</script>';
    value.questions[0]!.choices[0]!.content = '<img alt="injected">';
    value.answers[1]!.explanation = '<b>unsafe explanation</b>';
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(value);

    renderAppAt('/cbt/print/71');

    expect(await screen.findByText('<script>window.print()</script>')).toBeVisible();
    expect(screen.getByText('1번 <img alt="injected">')).toBeVisible();
    expect(screen.getByText('해설: <b>unsafe explanation</b>')).toBeVisible();
    expect(document.querySelector('.print-document script')).not.toBeInTheDocument();
    expect(document.querySelector('.print-document svg')).not.toBeInTheDocument();
    expect(document.querySelector('.print-document b')).not.toBeInTheDocument();
    expect(document.querySelectorAll('.print-document img')).toHaveLength(1);
  });

  it('commits no image when a mocked preview bypasses API validation with one invalid asset', async () => {
    const value = questionsOnly();
    value.questions[1]!.assets = [{
      id: 82,
      url: `https://evil.example/${TOKEN}`,
      alt: 'must not commit',
      mimeType: 'image/png',
    }];
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(value);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    renderAppAt('/cbt/print/71');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '인쇄 세트 응답을 안전하게 표시할 수 없습니다.',
    );
    expect(document.querySelectorAll('img')).toHaveLength(0);
    expect(document.body).not.toHaveTextContent(TOKEN);
    expect(consoleError.mock.calls.flat().map(String).join(' ')).not.toContain(TOKEN);
  });
});

describe('PrintableSet errors and secret lifecycle', () => {
  it('removes only the expired request snapshot and preserves a newer token', async () => {
    const pending = deferred<PrintablePreview>();
    guestSecretStore.putPrintable(71, TOKEN, FUTURE_EXPIRY);
    vi.spyOn(cbtApi, 'getPrintablePreview').mockReturnValue(pending.promise);
    renderAppAt('/cbt/print/71');
    await waitFor(() => expect(cbtApi.getPrintablePreview).toHaveBeenCalledTimes(1));
    guestSecretStore.putPrintable(71, 'newer-token', '2099-08-13T00:00:00Z');

    await act(async () => pending.reject(
      new ApiError(410, 'CBT_PRINTABLE_SET_EXPIRED', `raw ${TOKEN}`),
    ));

    expect(await screen.findByRole('alert')).toHaveTextContent('인쇄 세트가 만료되었습니다.');
    expect(screen.getByRole('link', { name: '인쇄 세트 다시 만들기' })).toHaveAttribute(
      'href',
      '/cbt/print-builder',
    );
    expect(guestSecretStore.getPrintable(71)?.token).toBe('newer-token');
    expect(document.body).not.toHaveTextContent(TOKEN);
    expect(document.querySelector('.print-document')).not.toBeInTheDocument();
  });

  it('compare-removes an exactly matching invalid token', async () => {
    guestSecretStore.putPrintable(71, TOKEN, FUTURE_EXPIRY);
    vi.spyOn(cbtApi, 'getPrintablePreview').mockRejectedValue(
      new ApiError(403, 'CBT_PRINTABLE_TOKEN_INVALID', `raw ${TOKEN}`),
    );

    renderAppAt('/cbt/print/71');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '이 인쇄 세트의 접근 정보가 유효하지 않습니다.',
    );
    expect(guestSecretStore.getPrintable(71)).toBeNull();
    expect(document.body).not.toHaveTextContent(TOKEN);
  });

  it('blocks changed content and links to a fresh builder', async () => {
    vi.spyOn(cbtApi, 'getPrintablePreview').mockRejectedValue(
      new ApiError(409, 'CBT_PRINTABLE_SET_CONTENT_CHANGED', 'raw corrected answer'),
    );

    renderAppAt('/cbt/print/71');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '문항 내용이 변경되어 이 세트를 인쇄할 수 없습니다.',
    );
    expect(screen.getByRole('link', { name: '변경된 내용으로 다시 만들기' })).toHaveAttribute(
      'href',
      '/cbt/print-builder',
    );
    expect(document.body).not.toHaveTextContent('raw corrected answer');
    expect(document.querySelector('.print-document')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '인쇄 / PDF로 저장' })).not.toBeInTheDocument();
  });

  it('retains a secret on transient failure, sanitizes the error, and retries', async () => {
    guestSecretStore.putPrintable(71, TOKEN, FUTURE_EXPIRY);
    const getPreview = vi
      .spyOn(cbtApi, 'getPrintablePreview')
      .mockRejectedValueOnce(new ApiError(503, 'UPSTREAM_RAW', `raw ${TOKEN}`))
      .mockResolvedValueOnce(questionsOnly());
    const consoleLog = vi.spyOn(console, 'log');
    const consoleError = vi.spyOn(console, 'error');
    renderAppAt('/cbt/print/71');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '인쇄 세트를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(document.body).not.toHaveTextContent('UPSTREAM_RAW');
    expect(document.body).not.toHaveTextContent(TOKEN);
    expect(guestSecretStore.getPrintable(71)?.token).toBe(TOKEN);
    expect(consoleLog).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    expect(await screen.findByRole('heading', {
      name: 'Example Certification · 2026 1회',
    })).toBeVisible();
    expect(getPreview).toHaveBeenCalledTimes(2);
    expect(getPreview.mock.calls[1]?.[1]).toBe(TOKEN);
  });

  it.each([
    {
      name: 'authentication-required',
      error: new ApiError(401, 'UNAUTHORIZED', `raw ${TOKEN}`),
      message: '이 인쇄 세트를 보려면 로그인이 필요합니다.',
    },
    {
      name: 'generic-forbidden',
      error: new ApiError(403, 'FORBIDDEN', `raw ${TOKEN}`),
      message: '이 인쇄 세트에 접근할 수 없습니다.',
    },
    {
      name: 'not-found',
      error: new ApiError(404, 'CBT_EXAM_NOT_FOUND', `raw ${TOKEN}`),
      message: '인쇄 세트를 찾을 수 없습니다.',
    },
    {
      name: 'invalid-parser-response',
      error: new CbtContractError(`raw ${TOKEN}`),
      message: '인쇄 세트 응답을 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.',
    },
  ])('blocks document/action with a sanitized $name message', async ({ error, message }) => {
    guestSecretStore.putPrintable(71, TOKEN, FUTURE_EXPIRY);
    vi.spyOn(cbtApi, 'getPrintablePreview').mockRejectedValue(error);

    renderAppAt('/cbt/print/71');

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(document.body).not.toHaveTextContent(TOKEN);
    expect(document.querySelector('.print-document')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '인쇄 / PDF로 저장' })).not.toBeInTheDocument();
    expect(guestSecretStore.getPrintable(71)?.token).toBe(TOKEN);
  });
});

describe('explicit browser printing readiness', () => {
  it('starts a fresh font wait only after the preview document is committed', async () => {
    const pendingPreview = deferred<PrintablePreview>();
    const committedFonts = deferred<void>();
    let currentReadiness: Promise<void> = Promise.resolve();
    let fontReadCount = 0;
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      get: () => {
        fontReadCount += 1;
        return { ready: currentReadiness };
      },
    });
    const getPreview = vi
      .spyOn(cbtApi, 'getPrintablePreview')
      .mockReturnValue(pendingPreview.promise);
    renderAppAt('/cbt/print/71');
    await waitFor(() => expect(getPreview).toHaveBeenCalledTimes(1));

    expect(screen.getByRole('status')).toHaveTextContent('인쇄 세트를 불러오는 중입니다.');
    expect(fontReadCount).toBe(0);

    currentReadiness = committedFonts.promise;
    await act(async () => pendingPreview.resolve(questionsOnly()));
    const action = await screen.findByRole('button', { name: '인쇄 / PDF로 저장' });
    expect(fontReadCount).toBe(1);
    expect(action).toBeDisabled();

    await act(async () => committedFonts.resolve());
    await waitFor(() => expect(action).toBeEnabled());
  });

  it('does not auto-print and stays disabled until both preview and fonts are ready', async () => {
    const fonts = deferred<void>();
    installFontsReady(fonts.promise);
    installImageDecode(vi.fn().mockResolvedValue(undefined));
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(questionsOnly());
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    renderAppAt('/cbt/print/71');

    const action = await screen.findByRole('button', { name: '인쇄 / PDF로 저장' });
    expect(action).toBeVisible();
    expect(action).toBeDisabled();
    expect(print).not.toHaveBeenCalled();

    await act(async () => fonts.resolve());
    await waitFor(() => expect(action).toBeEnabled());
    fireEvent.click(action);
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it('waits for all document images and decoding before printing', async () => {
    let complete = false;
    const decoded = deferred<void>();
    installImageDecode(vi.fn(() => decoded.promise));
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockImplementation(() => complete);
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(questionsOnly());
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    renderAppAt('/cbt/print/71');
    const action = await screen.findByRole('button', { name: '인쇄 / PDF로 저장' });
    await waitFor(() => expect(action).toBeEnabled());

    fireEvent.click(action);
    expect(print).not.toHaveBeenCalled();
    const image = screen.getByRole('img', { name: 'Reference diagram' });
    complete = true;
    fireEvent.load(image);
    await act(async () => decoded.resolve());

    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it('never prints after unmount while image decoding is pending', async () => {
    const decoded = deferred<void>();
    installImageDecode(vi.fn(() => decoded.promise));
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(questionsOnly());
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const view = renderAppAt('/cbt/print/71');
    const action = await screen.findByRole('button', { name: '인쇄 / PDF로 저장' });
    await waitFor(() => expect(action).toBeEnabled());
    fireEvent.click(action);
    await waitFor(() => expect(HTMLImageElement.prototype.decode).toHaveBeenCalled());

    view.unmount();
    await act(async () => decoded.resolve());
    expect(print).not.toHaveBeenCalled();
  });

  it('surfaces an image preparation failure without hanging or printing', async () => {
    installImageDecode(vi.fn().mockRejectedValue(new Error('image internals')));
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(questionsOnly());
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    renderAppAt('/cbt/print/71');
    const action = await screen.findByRole('button', { name: '인쇄 / PDF로 저장' });
    await waitFor(() => expect(action).toBeEnabled());

    fireEvent.click(action);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '이미지를 준비하지 못해 인쇄를 시작할 수 없습니다.',
    );
    expect(print).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '인쇄 / PDF로 저장' })).toBeEnabled();
  });

  it('blocks a complete image with no decode support and no decoded width', async () => {
    Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(0);
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(questionsOnly());
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    renderAppAt('/cbt/print/71');
    const action = await screen.findByRole('button', { name: '인쇄 / PDF로 저장' });
    await waitFor(() => expect(action).toBeEnabled());

    fireEvent.click(action);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '이미지를 준비하지 못해 인쇄를 시작할 수 없습니다.',
    );
    expect(print).not.toHaveBeenCalled();
  });

  it('accepts a complete image with a positive decoded width when decode is unavailable', async () => {
    Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(640);
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(questionsOnly());
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    renderAppAt('/cbt/print/71');
    const action = await screen.findByRole('button', { name: '인쇄 / PDF로 저장' });
    await waitFor(() => expect(action).toBeEnabled());

    fireEvent.click(action);

    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it('does not let stale font readiness enable a newer route', async () => {
    const firstFonts = deferred<void>();
    const secondFonts = deferred<void>();
    let fontReadCount = 0;
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      get: () => ({ ready: fontReadCount++ === 0 ? firstFonts.promise : secondFonts.promise }),
    });
    const getPreview = vi.spyOn(cbtApi, 'getPrintablePreview').mockImplementation(async (id) => {
      const value = questionsOnly();
      value.set.printableSetId = id;
      value.set.title = `세트 ${id}`;
      return value;
    });
    const { router } = renderAppAt('/cbt/print/71');
    expect(await screen.findByRole('heading', { name: '세트 71' })).toBeVisible();
    expect(screen.getByRole('button', { name: '인쇄 / PDF로 저장' })).toBeDisabled();

    await act(async () => router.navigate('/cbt/print/72'));
    expect(await screen.findByRole('heading', { name: '세트 72' })).toBeVisible();
    await act(async () => firstFonts.resolve());
    expect(screen.getByRole('button', { name: '인쇄 / PDF로 저장' })).toBeDisabled();
    await act(async () => secondFonts.resolve());
    await waitFor(() => expect(
      screen.getByRole('button', { name: '인쇄 / PDF로 저장' }),
    ).toBeEnabled());
    expect(getPreview).toHaveBeenCalledTimes(2);
  });

  it('ignores font readiness that completes after unmount', async () => {
    const fonts = deferred<void>();
    installFontsReady(fonts.promise);
    vi.spyOn(cbtApi, 'getPrintablePreview').mockResolvedValue(questionsOnly());
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const view = renderAppAt('/cbt/print/71');
    const action = await screen.findByRole('button', { name: '인쇄 / PDF로 저장' });
    expect(action).toBeDisabled();

    view.unmount();
    await act(async () => fonts.resolve());

    expect(print).not.toHaveBeenCalled();
    expect(document.querySelector('.print-document')).not.toBeInTheDocument();
  });
});

describe('print stylesheet', () => {
  it('places the automatic page counter in a named page margin box', () => {
    const root = parse(printStyles);
    const numberedPage = root.nodes.find(
      (node) =>
        node.type === 'atrule' &&
        node.name === 'page' &&
        node.params === 'cbt-numbered',
    );
    expect(numberedPage).toBeDefined();
    if (numberedPage?.type !== 'atrule') return;

    const bottomRight = numberedPage.nodes?.find(
      (node) => node.type === 'atrule' && node.name === 'bottom-right',
    );
    expect(bottomRight?.toString()).toContain("content: '페이지 ' counter(page)");

    const domCounterRules: string[] = [];
    root.walkRules('.print-page-number::after', (rule) => {
      domCounterRules.push(rule.toString());
    });
    expect(domCounterRules).toHaveLength(0);
    expect(printStyles).toMatch(
      /@media\s+print\s*\{[\s\S]*?\.print-document--numbered\s*\{[^}]*page:\s*cbt-numbered;/s,
    );
  });

  it('defines the required A4 and print-break rules without hiding mobile actions', () => {
    expect(printStyles).toMatch(/@page\s*\{[^}]*size:\s*A4;[^}]*margin:\s*14mm 12mm 16mm;/s);
    expect(printStyles).toMatch(/@media\s+print\s*\{[\s\S]*?\.print-actions\s*\{[^}]*display:\s*none\s*!important;/s);
    expect(printStyles).toMatch(/\.print-question\s*\{[^}]*break-inside:\s*avoid;[^}]*page-break-inside:\s*avoid;/s);
    expect(printStyles).toMatch(/\.answer-section\s*\{[^}]*break-before:\s*page;[^}]*page-break-before:\s*always;/s);
    expect(printStyles).toMatch(/@media\s*\(max-width:\s*480px\)[\s\S]*?\.print-actions/s);
    const mobileStyles = printStyles.slice(
      printStyles.indexOf('@media (max-width: 480px)'),
      printStyles.indexOf('@media print'),
    );
    expect(mobileStyles).not.toMatch(/\.print-actions\s*\{[^}]*display:\s*none/s);
  });
});
