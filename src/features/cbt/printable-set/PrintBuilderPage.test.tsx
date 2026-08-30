import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../app/api/apiError';
import { server } from '../../../test/msw/server';
import { renderAppAt, testServer, waitForRouterIdle } from '../../../test/render';
import { cbtApi } from '../api/cbtApi';
import type { QuestionPreview } from '../api/contracts';
import { guestSecretStore } from '../session/guestSecretStore';
import {
  defaultAnswerMode,
  defaultPrintOptions,
  initialPrintableSetState,
  normalizePrintableRequest,
  normalizeWrongPrintableRequest,
  parsePrintableIdsParameter,
  parsePrintablePositiveId,
  printableOperationName,
  printableSetReducer,
} from './printableSetReducer';

const futureCreated = {
  printableSetId: 71,
  expiresAt: '2099-08-12T00:00:00Z',
  questionCount: 2,
  guestToken: 'opaque-print-secret',
};

function questionPreview(
  questionId: number,
  printAllowed = true,
): QuestionPreview {
  return {
    questionId,
    questionRevisionId: questionId + 10_000,
    examSlug: 'exam-a',
    examName: '시험 A',
    paperId: 41,
    subject: { id: 11, name: '과목 A', order: 1 },
    sequence: questionId,
    bodyPreview: `문항 ${questionId}`,
    choices: [
      { id: questionId * 10 + 1, choiceNo: 1, content: '선택지 1' },
      { id: questionId * 10 + 2, choiceNo: 2, content: '선택지 2' },
    ],
    assets: [],
    sourceDisplay: '공개 출처',
    printAllowed,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  window.sessionStorage.clear();
  // Creation tests stop at the print-route handoff. Keep the newly mounted
  // print page pending so these tests do not issue an unrelated preview GET.
  vi.spyOn(cbtApi, 'getPrintablePreview').mockReturnValue(
    new Promise<never>(() => undefined),
  );
  let sequence = 1;
  vi.spyOn(window.crypto, 'randomUUID').mockImplementation(() => {
    const suffix = String(sequence).padStart(12, '0');
    sequence += 1;
    return `11111111-1111-4111-8111-${suffix}`;
  });
});

describe('printable set reducer and normalization', () => {
  it('uses exact defaults and preserves MANUAL selection order across reselect', () => {
    expect(defaultAnswerMode).toBe('QUESTIONS_ONLY');
    expect(defaultPrintOptions).toEqual({ showSource: true, showPageNumber: true, shuffleChoices: false, showWorkingSpace: false, showUserAnswer: true });
    let state = printableSetReducer(initialPrintableSetState, { type: 'SET_TYPE', value: 'MANUAL' });
    state = printableSetReducer(state, { type: 'TOGGLE_QUESTION', id: 501, allowed: true, checked: true });
    state = printableSetReducer(state, { type: 'TOGGLE_QUESTION', id: 902, allowed: true, checked: true });
    state = printableSetReducer(state, { type: 'TOGGLE_QUESTION', id: 501, allowed: true, checked: false });
    state = printableSetReducer(state, { type: 'TOGGLE_QUESTION', id: 501, allowed: true, checked: true });
    expect(state.questionIds).toEqual([902, 501]);
    expect(printableSetReducer(state, { type: 'TOGGLE_QUESTION', id: 777, allowed: false, checked: true }).questionIds).toEqual([902, 501]);
  });

  it('normalizes RANDOM sets and recursively canonicalizes operation identity without reordering MANUAL', () => {
    const random = normalizePrintableRequest({ type: 'RANDOM', examSlug: 'exam-a', subjectIds: [12, 11], years: [2026, 2025], rounds: ['2', '10'], questionCount: 20, answerMode: defaultAnswerMode, options: defaultPrintOptions });
    expect(random).toMatchObject({ subjectIds: [11, 12], years: [2025, 2026], rounds: ['10', '2'] });
    expect(printableOperationName(random)).toBe(printableOperationName({ ...random, options: { ...random.options } }));
    expect(normalizePrintableRequest({ type: 'MANUAL', questionIds: [902, 501], answerMode: defaultAnswerMode, options: defaultPrintOptions })).toMatchObject({ questionIds: [902, 501] });
  });

  it('fails closed for duplicate, unsafe, empty, or over-200 explicit IDs', () => {
    const base = { type: 'MANUAL' as const, answerMode: defaultAnswerMode, options: defaultPrintOptions };
    expect(() => normalizePrintableRequest({ ...base, questionIds: [] })).toThrow();
    expect(() => normalizePrintableRequest({ ...base, questionIds: [1, 1] })).toThrow();
    expect(() => normalizePrintableRequest({ ...base, questionIds: [Number.MAX_SAFE_INTEGER + 1] })).toThrow();
    expect(() => normalizePrintableRequest({ ...base, questionIds: Array.from({ length: 201 }, (_, index) => index + 1) })).toThrow();
  });

  it('does not reorder duplicates or advance generation for rejected selection changes', () => {
    const selected = {
      ...initialPrintableSetState,
      type: 'MANUAL' as const,
      questionIds: [501, 502],
      generation: 7,
    };

    expect(
      printableSetReducer(selected, {
        type: 'TOGGLE_QUESTION',
        id: 501,
        allowed: true,
        checked: true,
      }),
    ).toBe(selected);
    expect(
      printableSetReducer(selected, {
        type: 'TOGGLE_QUESTION',
        id: 999,
        allowed: true,
        checked: false,
      }),
    ).toBe(selected);

    const maximum = {
      ...selected,
      questionIds: Array.from({ length: 200 }, (_, index) => index + 1),
    };
    expect(
      printableSetReducer(maximum, {
        type: 'TOGGLE_QUESTION',
        id: 201,
        allowed: true,
        checked: true,
      }),
    ).toBe(maximum);
  });

  it('resets incompatible fields when the builder type changes', () => {
    const configured = {
      ...initialPrintableSetState,
      type: 'RANDOM' as const,
      paperId: 41,
      examSlug: 'exam-a',
      subjectIds: [12],
      years: [2026],
      rounds: ['2'],
      questionIds: [501],
      answerMode: 'ANSWER_AND_EXPLANATION' as const,
      options: { ...defaultPrintOptions, showSource: false },
      generation: 9,
    };

    expect(
      printableSetReducer(configured, { type: 'SET_TYPE', value: 'MANUAL' }),
    ).toEqual({
      ...initialPrintableSetState,
      type: 'MANUAL',
      generation: 10,
    });
  });

  it('advances generation only when answer mode or a meaningful option changes', () => {
    expect(
      printableSetReducer(initialPrintableSetState, {
        type: 'SET_TYPE',
        value: 'MANUAL',
      }),
    ).toBe(initialPrintableSetState);

    const answerMode = printableSetReducer(initialPrintableSetState, {
      type: 'SET_ANSWER_MODE',
      value: 'SEPARATE_ANSWER_KEY',
    });
    expect(answerMode).toMatchObject({
      answerMode: 'SEPARATE_ANSWER_KEY',
      generation: 1,
    });
    expect(
      printableSetReducer(answerMode, {
        type: 'SET_ANSWER_MODE',
        value: 'SEPARATE_ANSWER_KEY',
      }),
    ).toBe(answerMode);

    const option = printableSetReducer(answerMode, {
      type: 'SET_OPTION',
      name: 'showSource',
      value: false,
    });
    expect(option.options).toEqual({
      ...defaultPrintOptions,
      showSource: false,
    });
    expect(option.generation).toBe(2);
    expect(
      printableSetReducer(option, {
        type: 'SET_OPTION',
        name: 'showSource',
        value: false,
      }),
    ).toBe(option);
    expect(
      printableSetReducer(option, {
        type: 'SET_OPTION',
        name: 'showUserAnswer',
        value: false,
      }),
    ).toBe(option);

    const wrong = printableSetReducer(option, {
      type: 'SET_TYPE',
      value: 'WRONG',
    });
    const wrongWithoutUserAnswer = printableSetReducer(wrong, {
      type: 'SET_OPTION',
      name: 'showUserAnswer',
      value: false,
    });
    expect(wrongWithoutUserAnswer.options.showUserAnswer).toBe(false);
    expect(wrongWithoutUserAnswer.generation).toBe(wrong.generation + 1);

    const random = {
      ...initialPrintableSetState,
      type: 'RANDOM' as const,
      examSlug: 'exam-a',
      subjectIds: [11],
      years: [2026],
      rounds: ['1'],
      generation: 8,
    };
    expect(
      printableSetReducer(random, {
        type: 'SET_RANDOM',
        examSlug: 'exam-a',
        subjectIds: [11],
        years: [2026],
        rounds: ['1'],
        questionCount: 20,
      }),
    ).toBe(random);
  });

  it('keeps the shared default for public server normalization and preserves it for WRONG', () => {
    expect(
      normalizePrintableRequest({
        type: 'MANUAL',
        questionIds: [501],
        answerMode: defaultAnswerMode,
        options: defaultPrintOptions,
      }).options.showUserAnswer,
    ).toBe(true);
    expect(
      normalizeWrongPrintableRequest({
        questionIds: [501],
        answerMode: defaultAnswerMode,
        options: defaultPrintOptions,
      }).options.showUserAnswer,
    ).toBe(true);
  });

  it.each([
    null,
    '',
    '0',
    '-1',
    '1.5',
    '1e3',
    '01',
    '501,',
    '501,,502',
    '501,501',
    `${Number.MAX_SAFE_INTEGER + 1}`,
    Array.from({ length: 201 }, (_, index) => String(index + 1)).join(','),
  ])('rejects a malformed explicit-ID query atomically: %s', (raw) => {
    expect(parsePrintableIdsParameter(raw)).toBeNull();
  });

  it('accepts only canonical positive safe integer entry IDs', () => {
    expect(parsePrintablePositiveId('41')).toBe(41);
    expect(parsePrintablePositiveId('1e3')).toBeNull();
    expect(parsePrintablePositiveId('01')).toBeNull();
    expect(parsePrintablePositiveId(`${Number.MAX_SAFE_INTEGER + 1}`)).toBeNull();
    expect(parsePrintableIdsParameter('502,501')).toEqual([502, 501]);
  });

  it('enforces bounded RANDOM filter arrays before operation identity', () => {
    const random = {
      type: 'RANDOM' as const,
      examSlug: 'exam-a',
      subjectIds: Array.from({ length: 10_001 }, (_, index) => index + 1),
      years: [],
      rounds: [],
      questionCount: 20,
      answerMode: defaultAnswerMode,
      options: defaultPrintOptions,
    };

    expect(() => normalizePrintableRequest(random)).toThrow();
    expect(() =>
      normalizePrintableRequest({
        ...random,
        subjectIds: [],
        rounds: Array.from({ length: 10_001 }, (_, index) => `round-${index}`),
      }),
    ).toThrow();
  });
});

describe('print builder creation ownership', () => {
  it('sends labeled answer and common options while leaving the hidden public user-answer default to server normalization', async () => {
    const create = vi
      .spyOn(cbtApi, 'createPrintableSet')
      .mockResolvedValue(futureCreated);
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);

    const answerMode = await screen.findByRole('combobox', {
      name: '정답 구성',
    });
    expect(answerMode).toHaveValue('QUESTIONS_ONLY');
    expect(
      screen.getByRole('option', { name: '문제만' }),
    ).toHaveValue('QUESTIONS_ONLY');
    expect(
      screen.getByRole('option', { name: '별도 정답표' }),
    ).toHaveValue('SEPARATE_ANSWER_KEY');
    expect(
      screen.getByRole('option', { name: '정답 및 해설' }),
    ).toHaveValue('ANSWER_AND_EXPLANATION');

    fireEvent.change(answerMode, {
      target: { value: 'ANSWER_AND_EXPLANATION' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: '출처 표시' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '페이지 번호 표시' }));
    fireEvent.click(
      screen.getByRole('checkbox', { name: '선택지 순서 섞기' }),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: '풀이 여백 표시' }));
    expect(
      screen.queryByRole('checkbox', { name: '내가 선택한 답 표시' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '인쇄 세트 만들기' }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/cbt/print/71'),
    );
    expect(create.mock.calls[0]![0]).toEqual({
      type: 'FULL_PAPER',
      paperId: 41,
      answerMode: 'ANSWER_AND_EXPLANATION',
      options: {
        showSource: false,
        showPageNumber: false,
        shuffleChoices: true,
        showWorkingSpace: true,
        showUserAnswer: true,
      },
    });
  });

  it('shows the user-answer option only for WRONG and sends its selected value', async () => {
    const create = vi
      .spyOn(cbtApi, 'createWrongPrintableSet')
      .mockResolvedValue({ ...futureCreated, guestToken: null });
    vi.spyOn(cbtApi, 'listWrongAnswers').mockResolvedValue({
      items: [],
      nextCursor: null,
    });
    vi.spyOn(cbtApi, 'getAttempt').mockReturnValue(new Promise(() => undefined));
    const { router } = renderAppAt(
      '/cbt/print-builder?type=WRONG&questionIds=502,501',
      { session: 'authenticated' },
    );
    await waitForRouterIdle(router);

    const showUserAnswer = await screen.findByRole('checkbox', {
      name: '내가 선택한 답 표시',
    });
    expect(showUserAnswer).toBeChecked();
    fireEvent.click(showUserAnswer);
    fireEvent.change(screen.getByRole('combobox', { name: '정답 구성' }), {
      target: { value: 'SEPARATE_ANSWER_KEY' },
    });
    fireEvent.click(screen.getByRole('button', { name: '인쇄 세트 만들기' }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/cbt/print/71'),
    );
    expect(create.mock.calls[0]![0]).toEqual({
      questionIds: [502, 501],
      answerMode: 'SEPARATE_ANSWER_KEY',
      options: {
        ...defaultPrintOptions,
        showUserAnswer: false,
      },
    });
  });

  it('keeps an uncertain operation for a same-value event but invalidates it on an effective option change', async () => {
    const create = vi
      .spyOn(cbtApi, 'createPrintableSet')
      .mockRejectedValue(new ApiError(503, 'UNAVAILABLE', 'raw'));
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    const retry = await screen.findByRole('button', {
      name: '같은 요청으로 다시 시도',
    });

    fireEvent.change(screen.getByRole('combobox', { name: '정답 구성' }), {
      target: { value: 'QUESTIONS_ONLY' },
    });
    expect(retry).toBeVisible();

    fireEvent.click(screen.getByRole('checkbox', { name: '출처 표시' }));
    expect(
      await screen.findByRole('button', { name: '인쇄 세트 만들기' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: '같은 요청으로 다시 시도' }),
    ).not.toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('fences a running creation when the answer mode changes', async () => {
    const pending = deferred<typeof futureCreated>();
    vi.spyOn(cbtApi, 'createPrintableSet').mockReturnValue(pending.promise);
    const put = vi.spyOn(guestSecretStore, 'putPrintable');
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    fireEvent.change(screen.getByRole('combobox', { name: '정답 구성' }), {
      target: { value: 'SEPARATE_ANSWER_KEY' },
    });
    pending.resolve(futureCreated);

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: '인쇄 세트 만들기' }),
      ).toBeVisible(),
    );
    expect(router.state.location.pathname).toBe('/cbt/print-builder');
    expect(put).not.toHaveBeenCalled();
  });

  it('stores a guest secret before one exact navigation and later equal creation gets a fresh key', async () => {
    const order: string[] = [];
    vi.spyOn(guestSecretStore, 'putPrintable').mockImplementation(() => { order.push('stored'); });
    const create = vi.spyOn(cbtApi, 'createPrintableSet').mockResolvedValue(futureCreated);
    const { router } = renderAppAt('/cbt/print-builder?type=FULL_PAPER&paperId=41', { session: 'anonymous' });
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/print/71'));
    order.push('navigated');
    expect(order).toEqual(['stored', 'navigated']);
    expect(create).toHaveBeenCalledTimes(1);

    await router.navigate('/cbt/print-builder?type=FULL_PAPER&paperId=41');
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls[1]![1]).not.toBe(create.mock.calls[0]![1]);
  });

  it('installs single-flight before reentrant transport and retries uncertainty with the same key', async () => {
    let submit!: HTMLElement;
    let reentered = false;
    const create = vi.spyOn(cbtApi, 'createPrintableSet').mockImplementation(async () => {
      if (!reentered) { reentered = true; fireEvent.click(submit); }
      throw new ApiError(503, 'UNAVAILABLE', 'raw');
    });
    const { router } = renderAppAt('/cbt/print-builder?type=FULL_PAPER&paperId=41', { session: 'anonymous' });
    await waitForRouterIdle(router);
    submit = await screen.findByRole('button', { name: '인쇄 세트 만들기' });
    fireEvent.click(submit);
    const retry = await screen.findByRole('button', { name: '같은 요청으로 다시 시도' });
    expect(create).toHaveBeenCalledTimes(1);
    const key = create.mock.calls[0]![1];
    fireEvent.click(retry);
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls[1]![1]).toBe(key);
  });

  it('keeps 422 rights denial on the builder and stores no secret', async () => {
    vi.spyOn(cbtApi, 'createPrintableSet').mockRejectedValue(new ApiError(422, 'CBT_PRINT_NOT_ALLOWED', 'raw'));
    const put = vi.spyOn(guestSecretStore, 'putPrintable');
    const { router } = renderAppAt('/cbt/print-builder?type=FULL_PAPER&paperId=41', { session: 'anonymous' });
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('출처 권리');
    expect(router.state.location.pathname).toBe('/cbt/print-builder');
    expect(put).not.toHaveBeenCalled();
  });

  it('uses a deliberate fresh key after an idempotency conflict', async () => {
    const create = vi
      .spyOn(cbtApi, 'createPrintableSet')
      .mockRejectedValueOnce(
        new ApiError(409, 'CBT_IDEMPOTENCY_CONFLICT', 'raw'),
      )
      .mockResolvedValueOnce(futureCreated);
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    fireEvent.click(
      await screen.findByRole('button', { name: '새 요청 키로 다시 시도' }),
    );

    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls[1]![1]).not.toBe(create.mock.calls[0]![1]);
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/cbt/print/71'),
    );
  });

  it('invalidates a running operation when its exact builder request changes', async () => {
    const pending = deferred<typeof futureCreated>();
    vi.spyOn(cbtApi, 'createPrintableSet').mockReturnValue(pending.promise);
    const put = vi.spyOn(guestSecretStore, 'putPrintable');
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: '시험지 ID' }), {
      target: { value: '42' },
    });
    pending.resolve(futureCreated);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '인쇄 세트 만들기' })).toBeVisible(),
    );
    expect(router.state.location.pathname).toBe('/cbt/print-builder');
    expect(put).not.toHaveBeenCalled();
  });

  it('does not let a stale failure or finally overwrite a newer operation', async () => {
    const older = deferred<typeof futureCreated>();
    const newer = deferred<typeof futureCreated>();
    const create = vi
      .spyOn(cbtApi, 'createPrintableSet')
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByRole('spinbutton', { name: '시험지 ID' }), {
      target: { value: '42' },
    });
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    await act(async () => {
      older.reject(new ApiError(400, 'OLDER_REJECTED', 'raw'));
      try {
        await older.promise;
      } catch {
        // The component owns the rejection; this await only flushes its continuation.
      }
      await Promise.resolve();
    });

    expect(screen.getByRole('status')).toHaveTextContent(
      '인쇄 세트를 만들고 있습니다.',
    );
    await act(async () => {
      newer.resolve(futureCreated);
      await newer.promise;
      await Promise.resolve();
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/print/71'));
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]![1]).not.toBe(create.mock.calls[0]![1]);
  });

  it('ignores a creation completion after the builder unmounts', async () => {
    const pending = deferred<typeof futureCreated>();
    vi.spyOn(cbtApi, 'createPrintableSet').mockReturnValue(pending.promise);
    const put = vi.spyOn(guestSecretStore, 'putPrintable');
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    await act(async () => {
      await router.navigate('/outside-builder');
    });
    expect(screen.queryByRole('heading', { name: '인쇄 구성' })).not.toBeInTheDocument();
    await act(async () => {
      pending.resolve(futureCreated);
      await pending.promise;
      await Promise.resolve();
    });

    expect(router.state.location.pathname).toBe('/outside-builder');
    expect(put).not.toHaveBeenCalled();
  });

  it.each([
    { session: 'anonymous' as const, guestToken: null },
    { session: 'authenticated' as const, guestToken: 'must-not-exist' },
  ])('rejects a success whose token violates $session ownership', async ({ session, guestToken }) => {
    vi.spyOn(cbtApi, 'createPrintableSet').mockResolvedValue({
      ...futureCreated,
      guestToken,
    });
    const put = vi.spyOn(guestSecretStore, 'putPrintable');
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '인쇄 세트를 만들 수 없습니다.',
    );
    expect(router.state.location.pathname).toBe('/cbt/print-builder');
    expect(put).not.toHaveBeenCalled();
  });

  it('creates WRONG only for USER with null token and exact preserved selection', async () => {
    const create = vi.spyOn(cbtApi, 'createWrongPrintableSet').mockResolvedValue({ ...futureCreated, guestToken: null });
    const put = vi.spyOn(guestSecretStore, 'putPrintable');
    vi.spyOn(cbtApi, 'listWrongAnswers').mockResolvedValue({ items: [], nextCursor: null });
    vi.spyOn(cbtApi, 'getAttempt').mockReturnValue(new Promise(() => undefined));
    const { router } = renderAppAt('/cbt/print-builder?type=WRONG&questionIds=502,501', { session: 'authenticated' });
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/print/71'));
    expect(create.mock.calls[0]![0].questionIds).toEqual([502, 501]);
    expect(put).not.toHaveBeenCalled();
  });

  it('exposes direct builder loading/error/empty manual previews and header entry', async () => {
    vi.spyOn(cbtApi, 'listQuestionPreviews').mockResolvedValue({ items: [], nextCursor: null });
    const { router } = renderAppAt('/cbt/print-builder', { session: 'anonymous' });
    await waitForRouterIdle(router);
    const entry = await screen.findByRole('link', { name: '인쇄 구성' });
    entry.focus();
    expect(entry).toHaveFocus();
    expect(await screen.findByRole('heading', { name: '인쇄 구성' })).toBeVisible();
    expect(await screen.findByText('선택할 수 있는 문항이 없습니다.')).toBeVisible();
  });

  it('rehydrates a same-route header navigation instead of keeping stale query state', async () => {
    vi.spyOn(cbtApi, 'listQuestionPreviews').mockResolvedValue({ items: [], nextCursor: null });
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);
    expect(await screen.findByRole('combobox', { name: '구성 방식' })).toHaveValue(
      'FULL_PAPER',
    );

    fireEvent.click(screen.getByRole('link', { name: '인쇄 구성' }));
    await waitForRouterIdle(router);

    expect(router.state.location.search).toBe('');
    expect(screen.getByRole('combobox', { name: '구성 방식' })).toHaveValue('MANUAL');
    expect(screen.queryByRole('spinbutton', { name: '시험지 ID' })).toBeNull();
  });

  it('invalidates an in-flight creation when the same route gets a new search', async () => {
    const pending = deferred<typeof futureCreated>();
    const create = vi.spyOn(cbtApi, 'createPrintableSet').mockReturnValue(pending.promise);
    const put = vi.spyOn(guestSecretStore, 'putPrintable');
    vi.spyOn(cbtApi, 'listQuestionPreviews').mockResolvedValue({ items: [], nextCursor: null });
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('link', { name: '인쇄 구성' }));
    await waitForRouterIdle(router);
    await act(async () => pending.resolve(futureCreated));

    expect(router.state.location.pathname).toBe('/cbt/print-builder');
    expect(router.state.location.search).toBe('');
    expect(screen.getByRole('combobox', { name: '구성 방식' })).toHaveValue('MANUAL');
    expect(put).not.toHaveBeenCalled();
  });

  it('does not create or persist a key when the route changes while the identity digest is pending', async () => {
    const digest = deferred<ArrayBuffer>();
    vi.spyOn(window.crypto.subtle, 'digest').mockReturnValue(digest.promise);
    const create = vi.spyOn(cbtApi, 'createPrintableSet');
    vi.spyOn(cbtApi, 'listQuestionPreviews').mockResolvedValue({
      items: [],
      nextCursor: null,
    });
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));

    fireEvent.click(screen.getByRole('link', { name: '인쇄 구성' }));
    await waitForRouterIdle(router);
    await act(async () => {
      digest.resolve(new Uint8Array(32).buffer);
      await digest.promise;
      await Promise.resolve();
    });

    expect(create).not.toHaveBeenCalled();
    expect(
      window.sessionStorage.getItem('mirror-view.cbt.idempotency.sha256.v1'),
    ).toBeNull();
    expect(router.state.location.pathname).toBe('/cbt/print-builder');
    expect(router.state.location.search).toBe('');
  });

  it('installs the operation before idempotency storage can re-enter submit', async () => {
    const create = vi.spyOn(cbtApi, 'createPrintableSet').mockResolvedValue(futureCreated);
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);
    const submit = await screen.findByRole('button', { name: '인쇄 세트 만들기' });
    const originalSetItem = Storage.prototype.setItem;
    let reentered = false;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      key: string,
      value: string,
    ) {
      originalSetItem.call(this, key, value);
      if (key === 'mirror-view.cbt.idempotency.sha256.v1' && !reentered) {
        reentered = true;
        fireEvent.click(submit);
      }
    });

    fireEvent.click(submit);

    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/print/71'));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([0, 408, 500])(
    'retries uncertain HTTP status %s with the exact same key',
    async (httpStatus) => {
      const create = vi
        .spyOn(cbtApi, 'createPrintableSet')
        .mockRejectedValue(new ApiError(httpStatus, 'UNCERTAIN', 'raw'));
      const { router } = renderAppAt(
        '/cbt/print-builder?type=FULL_PAPER&paperId=41',
        { session: 'anonymous' },
      );
      await waitForRouterIdle(router);
      fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
      const retry = await screen.findByRole('button', {
        name: '같은 요청으로 다시 시도',
      });
      const firstKey = create.mock.calls[0]![1];

      fireEvent.click(retry);

      await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
      expect(create.mock.calls[1]![1]).toBe(firstKey);
    },
  );

  it('clears a deterministic failure so a deliberate equal request gets a new key', async () => {
    const create = vi
      .spyOn(cbtApi, 'createPrintableSet')
      .mockRejectedValueOnce(new ApiError(400, 'INVALID', 'raw'))
      .mockResolvedValueOnce(futureCreated);
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '인쇄 세트를 만들 수 없습니다.',
    );
    const paper = screen.getByRole('spinbutton', { name: '시험지 ID' });
    fireEvent.change(paper, { target: { value: '42' } });
    fireEvent.change(paper, { target: { value: '41' } });
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/print/71'));
    expect(create.mock.calls[1]![1]).not.toBe(create.mock.calls[0]![1]);
  });

  it('rolls back its exact guest secret when a synchronous secret write changes the request', async () => {
    vi.spyOn(cbtApi, 'createPrintableSet').mockResolvedValue(futureCreated);
    const remove = vi
      .spyOn(guestSecretStore, 'removePrintableIfMatches')
      .mockReturnValue(true);
    vi.spyOn(guestSecretStore, 'putPrintable').mockImplementation(() => {
      fireEvent.change(screen.getByRole('spinbutton', { name: '시험지 ID' }), {
        target: { value: '42' },
      });
    });
    const { router } = renderAppAt(
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
      { session: 'anonymous' },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '인쇄 세트 만들기' })).toBeVisible(),
    );
    expect(remove).toHaveBeenCalledWith(71, {
      token: futureCreated.guestToken,
      expiresAt: futureCreated.expiresAt,
    });
    expect(router.state.location.pathname).toBe('/cbt/print-builder');
  });

  it('paginates manual previews, retries loading, and preserves selection order', async () => {
    const previews = vi
      .spyOn(cbtApi, 'listQuestionPreviews')
      .mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'raw'))
      .mockResolvedValueOnce({ items: [questionPreview(501)], nextCursor: 'page-2' })
      .mockResolvedValueOnce({ items: [questionPreview(902)], nextCursor: null });
    const create = vi.spyOn(cbtApi, 'createPrintableSet').mockResolvedValue(futureCreated);
    const { router } = renderAppAt('/cbt/print-builder', { session: 'anonymous' });
    await waitForRouterIdle(router);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '문항을 불러오지 못했습니다.',
    );
    fireEvent.click(screen.getByRole('button', { name: '문항 다시 불러오기' }));
    fireEvent.click(
      await screen.findByRole('checkbox', { name: '시험 A · 문항 501' }),
    );
    fireEvent.click(screen.getByRole('button', { name: '문항 더 불러오기' }));
    fireEvent.click(
      await screen.findByRole('checkbox', { name: '시험 A · 문항 902' }),
    );
    fireEvent.click(screen.getByRole('button', { name: '인쇄 세트 만들기' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/print/71'));
    expect(previews.mock.calls.map(([filters]) => filters)).toEqual([
      { cursor: undefined, size: 100 },
      { cursor: undefined, size: 100 },
      { cursor: 'page-2', size: 100 },
    ]);
    expect(create.mock.calls[0]![0]).toMatchObject({
      type: 'MANUAL',
      questionIds: [501, 902],
    });
  });

  it('fails a manual page atomically when it overlaps a previously loaded question', async () => {
    vi.spyOn(cbtApi, 'listQuestionPreviews')
      .mockResolvedValueOnce({ items: [questionPreview(501)], nextCursor: 'page-2' })
      .mockResolvedValueOnce({ items: [questionPreview(501)], nextCursor: null });
    const { router } = renderAppAt('/cbt/print-builder', { session: 'anonymous' });
    await waitForRouterIdle(router);
    await screen.findByRole('checkbox', { name: '시험 A · 문항 501' });
    fireEvent.click(screen.getByRole('button', { name: '문항 더 불러오기' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '문항을 불러오지 못했습니다.',
    );
    expect(
      screen.getAllByRole('checkbox', { name: '시험 A · 문항 501' }),
    ).toHaveLength(1);
    expect(screen.getByRole('button', { name: '문항 다시 불러오기' })).toBeVisible();
  });

  it('loads manual pages in batches of 100 and disables a 201st selection', async () => {
    vi.spyOn(cbtApi, 'listQuestionPreviews')
      .mockResolvedValueOnce({
        items: Array.from({ length: 100 }, (_, index) => questionPreview(index + 1)),
        nextCursor: 'page-2',
      })
      .mockResolvedValueOnce({
        items: Array.from({ length: 100 }, (_, index) => questionPreview(index + 101)),
        nextCursor: 'page-3',
      })
      .mockResolvedValueOnce({ items: [questionPreview(201)], nextCursor: null });
    const { router } = renderAppAt('/cbt/print-builder', { session: 'anonymous' });
    await waitForRouterIdle(router);
    await screen.findByRole('checkbox', { name: '시험 A · 문항 100' });
    const selection = screen.getByRole('region', { name: '문항 선택' });
    within(selection)
      .getAllByRole('checkbox')
      .forEach((checkbox) => fireEvent.click(checkbox));
    fireEvent.click(screen.getByRole('button', { name: '문항 더 불러오기' }));
    await screen.findByRole('checkbox', { name: '시험 A · 문항 200' });
    within(selection)
      .getAllByRole('checkbox')
      .slice(100)
      .forEach((checkbox) => fireEvent.click(checkbox));
    fireEvent.click(screen.getByRole('button', { name: '문항 더 불러오기' }));

    expect(
      await screen.findByRole('checkbox', { name: '시험 A · 문항 201' }),
    ).toBeDisabled();
    expect(screen.getByText('선택 200/200')).toBeVisible();
  });

  it('invalidates a pending manual creation when selection changes', async () => {
    const pending = deferred<typeof futureCreated>();
    vi.spyOn(cbtApi, 'listQuestionPreviews').mockResolvedValue({
      items: [questionPreview(501), questionPreview(902)],
      nextCursor: null,
    });
    vi.spyOn(cbtApi, 'createPrintableSet').mockReturnValue(pending.promise);
    const put = vi.spyOn(guestSecretStore, 'putPrintable');
    const { router } = renderAppAt('/cbt/print-builder', { session: 'anonymous' });
    await waitForRouterIdle(router);
    fireEvent.click(
      await screen.findByRole('checkbox', { name: '시험 A · 문항 501' }),
    );
    fireEvent.click(screen.getByRole('button', { name: '인쇄 세트 만들기' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '시험 A · 문항 902' }));
    pending.resolve(futureCreated);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '인쇄 세트 만들기' })).toBeVisible(),
    );
    expect(router.state.location.pathname).toBe('/cbt/print-builder');
    expect(put).not.toHaveBeenCalled();
  });

  it('normalizes and transmits RANDOM set-like filters without partial invalid parsing', async () => {
    vi.spyOn(cbtApi, 'listQuestionPreviews').mockResolvedValue({ items: [], nextCursor: null });
    const create = vi.spyOn(cbtApi, 'createPrintableSet').mockResolvedValue(futureCreated);
    const { router } = renderAppAt('/cbt/print-builder', { session: 'anonymous' });
    await waitForRouterIdle(router);
    fireEvent.change(await screen.findByRole('combobox', { name: '구성 방식' }), {
      target: { value: 'RANDOM' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '시험 slug' }), {
      target: { value: 'exam-a' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '과목 ID' }), {
      target: { value: '12,invalid' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '과목 ID' }), {
      target: { value: '12,11' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '연도' }), {
      target: { value: '2026,2025' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '회차' }), {
      target: { value: '2,10' },
    });
    fireEvent.click(screen.getByRole('button', { name: '인쇄 세트 만들기' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/print/71'));
    expect(create.mock.calls[0]![0]).toEqual({
      type: 'RANDOM',
      examSlug: 'exam-a',
      subjectIds: [11, 12],
      years: [2025, 2026],
      rounds: ['10', '2'],
      questionCount: 20,
      answerMode: defaultAnswerMode,
      options: defaultPrintOptions,
    });
  });

  it('preserves comma-list drafts during ordinary typing and validates them atomically on submit', async () => {
    const user = userEvent.setup();
    vi.spyOn(cbtApi, 'listQuestionPreviews').mockResolvedValue({ items: [], nextCursor: null });
    const create = vi.spyOn(cbtApi, 'createPrintableSet').mockResolvedValue(futureCreated);
    const { router } = renderAppAt('/cbt/print-builder', { session: 'anonymous' });
    await waitForRouterIdle(router);
    await user.selectOptions(
      await screen.findByRole('combobox', { name: '구성 방식' }),
      'RANDOM',
    );
    await user.type(screen.getByRole('textbox', { name: '시험 slug' }), 'exam-a');
    await user.type(screen.getByRole('textbox', { name: '과목 ID' }), '12,11');
    await user.type(screen.getByRole('textbox', { name: '연도' }), '2026,2025');
    await user.type(screen.getByRole('textbox', { name: '회차' }), '2,10');

    expect(screen.getByRole('textbox', { name: '과목 ID' })).toHaveValue('12,11');
    expect(screen.getByRole('textbox', { name: '연도' })).toHaveValue('2026,2025');
    expect(screen.getByRole('textbox', { name: '회차' })).toHaveValue('2,10');
    await user.click(screen.getByRole('button', { name: '인쇄 세트 만들기' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/print/71'));
    expect(create.mock.calls[0]![0]).toMatchObject({
      type: 'RANDOM',
      subjectIds: [11, 12],
      years: [2025, 2026],
      rounds: ['10', '2'],
    });
  });

  it('keeps an incomplete RANDOM draft visible but never submits its last valid prefix', async () => {
    const user = userEvent.setup();
    vi.spyOn(cbtApi, 'listQuestionPreviews').mockResolvedValue({ items: [], nextCursor: null });
    const create = vi.spyOn(cbtApi, 'createPrintableSet');
    const { router } = renderAppAt('/cbt/print-builder', { session: 'anonymous' });
    await waitForRouterIdle(router);
    await user.selectOptions(
      await screen.findByRole('combobox', { name: '구성 방식' }),
      'RANDOM',
    );
    await user.type(screen.getByRole('textbox', { name: '시험 slug' }), 'exam-a');
    await user.type(screen.getByRole('textbox', { name: '과목 ID' }), '12,');

    expect(screen.getByRole('textbox', { name: '과목 ID' })).toHaveValue('12,');
    await user.click(screen.getByRole('button', { name: '인쇄 세트 만들기' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '인쇄 세트를 만들 수 없습니다.',
    );
    expect(create).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/cbt/print-builder');
  });

  it('fails a malformed WRONG query closed without calling either creation endpoint', async () => {
    const create = vi.spyOn(cbtApi, 'createPrintableSet');
    const createWrong = vi.spyOn(cbtApi, 'createWrongPrintableSet');
    const { router } = renderAppAt(
      '/cbt/print-builder?type=WRONG&questionIds=501,501',
      { session: 'authenticated' },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '인쇄 세트를 만들 수 없습니다.',
    );
    expect(create).not.toHaveBeenCalled();
    expect(createWrong).not.toHaveBeenCalled();
  });

  it('invalidates USER WRONG creation when a required 401 changes the session owner', async () => {
    const unauthorizedHandler = () =>
        HttpResponse.json(
          { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
          { status: 401 },
        );
    const endpoint = 'http://localhost:10000/api/v1/cbt/me/wrong-answers/printable-set';
    server.use(
      http.post(endpoint, unauthorizedHandler),
    );
    testServer.use(
      http.post(endpoint, unauthorizedHandler),
    );
    const put = vi.spyOn(guestSecretStore, 'putPrintable');
    const { router } = renderAppAt(
      '/cbt/print-builder?type=WRONG&questionIds=501',
      { session: 'authenticated' },
    );
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('button', { name: '인쇄 세트 만들기' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '오답 인쇄는 로그인이 필요합니다.',
    );
    expect(router.state.location.pathname).toBe('/cbt/print-builder');
    expect(put).not.toHaveBeenCalled();
  });
});
