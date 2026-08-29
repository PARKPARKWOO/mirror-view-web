import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import {
  createMemoryRouter,
  RouterProvider,
  type DataRouter as Router,
} from 'react-router-dom';
import { HttpResponse, http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../app/api/apiError';
import { appRoutes } from '../../../app/router';
import { AuthSessionProvider } from '../../../app/session/AuthSession';
import {
  attemptDetailContract,
  attemptResultContract,
} from '../../../test/fixtures/cbtFixtures';
import { server } from '../../../test/msw/server';
import { cbtApi } from '../api/cbtApi';
import {
  parseAttemptResult,
  parseAttemptView,
  type AttemptResult,
  type AttemptView,
  type PracticeFeedback,
  type SavedAnswer,
} from '../api/contracts';
import { guestSecretStore } from '../session/guestSecretStore';
import { pendingClaimStore } from '../session/pendingClaimStore';
import { AttemptPage } from './AttemptPage';
import { AttemptTimer } from './AttemptTimer';

const API_BASE_URL = 'http://localhost:10000';
const IDEMPOTENCY_STORAGE_KEY = 'mirror-view.cbt.idempotency.v1';
const baseAttempt = parseAttemptView(attemptDetailContract.data);
const baseResult = parseAttemptResult(attemptResultContract.data);

function attemptFixture(
  mode: AttemptView['mode'] = 'PRACTICE',
  overrides: Partial<AttemptView> = {},
): AttemptView {
  return {
    ...baseAttempt,
    mode,
    status: 'IN_PROGRESS',
    deadlineAt: mode === 'EXAM' ? '2099-08-11T02:00:00Z' : null,
    questions: baseAttempt.questions.map((question) => ({ ...question, checked: false })),
    ...overrides,
  };
}

function savedAnswer(qid: number, choiceId: number): SavedAnswer {
  return {
    attemptQuestionId: qid,
    selectedChoiceId: choiceId,
    answerState: 'SAVED',
  };
}

function feedbackFixture(
  qid = 92,
  choiceId = 74,
  overrides: Partial<PracticeFeedback> = {},
): PracticeFeedback {
  return {
    attemptQuestionId: qid,
    outcome: 'INCORRECT',
    correctChoiceId: choiceId,
    explanation: 'Delta is correct.',
    sourceLabel: 'Example Authority archive',
    attemptStatus: 'IN_PROGRESS',
    ...overrides,
  };
}

function resultFixture(overrides: Partial<AttemptResult> = {}): AttemptResult {
  return { ...baseResult, ...overrides };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

interface RenderAttemptOptions {
  strict?: boolean;
}

function renderAttempt(path = '/cbt/attempts/41', options: RenderAttemptOptions = {}) {
  const router = createMemoryRouter(
    [
      { path: '/cbt/attempts/:attemptId', element: <AttemptPage /> },
      {
        path: '/cbt/attempts/:attemptId/result',
        element: <h1>숫자 결과 화면</h1>,
      },
      { path: '/away', element: <h1>다른 화면</h1> },
    ],
    { initialEntries: [path] },
  );
  const content = <RouterProvider router={router} />;

  return {
    router,
    ...render(options.strict ? <StrictMode>{content}</StrictMode> : content),
  };
}

async function waitForPracticePlayer(): Promise<void> {
  expect(await screen.findByRole('heading', { name: '연습 모드 풀이' })).toBeVisible();
}

async function waitForExamPlayer(): Promise<void> {
  expect(await screen.findByRole('heading', { name: '시험 모드 풀이' })).toBeVisible();
}

function openSubmitDialog(): void {
  fireEvent.click(screen.getByRole('button', { name: '응시 제출' }));
}

function confirmSubmit(): void {
  fireEvent.click(screen.getByRole('button', { name: '제출 확정' }));
}

beforeEach(() => {
  window.sessionStorage.clear();
  vi.spyOn(cbtApi, 'getAttempt').mockResolvedValue(attemptFixture());
  vi.spyOn(cbtApi, 'saveAnswer').mockImplementation(async (_id, qid, choiceId) =>
    savedAnswer(qid, choiceId),
  );
  vi.spyOn(cbtApi, 'checkAnswer').mockImplementation(async (_id, qid, choiceId) =>
    feedbackFixture(qid, choiceId),
  );
  vi.spyOn(cbtApi, 'submitAttempt').mockResolvedValue(resultFixture());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('attempt route and ownership seam', () => {
  it('passes the exact optional attempt secret and renders assets only as controlled images', async () => {
    guestSecretStore.putAttempt(41, 'opaque-attempt-secret', '2099-08-12T00:00:00Z');

    renderAttempt();
    await waitForPracticePlayer();

    expect(cbtApi.getAttempt).toHaveBeenCalledTimes(1);
    expect(cbtApi.getAttempt).toHaveBeenCalledWith(41, 'opaque-attempt-secret');
    const image = screen.getByRole('img', { name: 'Reference diagram' });
    expect(image).toHaveAttribute('src', '/api/v1/cbt/assets/81');
    expect(document.querySelector('object, embed, iframe, svg')).toBeNull();
    expect(document.body.innerHTML).not.toContain('blob:');
    expect(document.body.innerHTML).not.toContain('data:image');
  });

  it.each(['0', '-1', '1.5', '01', '9007199254740992', 'attempt-id']) (
    'rejects invalid attempt id %s before CBT API, guest storage, timer, or player effects',
    async (rawAttemptId) => {
      const getItem = vi.spyOn(Storage.prototype, 'getItem');

      renderAttempt(`/cbt/attempts/${rawAttemptId}`);

      expect(await screen.findByRole('alert')).toHaveTextContent('잘못된 응시 주소입니다.');
      expect(cbtApi.getAttempt).not.toHaveBeenCalled();
      expect(getItem).not.toHaveBeenCalled();
      expect(screen.queryByRole('timer')).not.toBeInTheDocument();
      expect(screen.queryByRole('group', { name: /문항/ })).not.toBeInTheDocument();
    },
  );

  it('loads the lazy app router attempt route without expanding prior route contracts', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () =>
        HttpResponse.json(
          { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
          { status: 401 },
        ),
      ),
    );
    const router = createMemoryRouter(appRoutes, {
      initialEntries: ['/cbt/attempts/41'],
    });

    render(
      <AuthSessionProvider>
        <RouterProvider router={router} />
      </AuthSessionProvider>,
    );

    await waitForPracticePlayer();
    expect(router.state.location.pathname).toBe('/cbt/attempts/41');
    expect(cbtApi.getAttempt).toHaveBeenCalledWith(41, undefined);
  });
});

describe('serialized per-question answer saves', () => {
  it('runs lanes independently and lets only the latest numeric choice survive in each lane', async () => {
    const requests: Array<{
      qid: number;
      choiceId: number;
      deferred: ReturnType<typeof createDeferred<SavedAnswer>>;
    }> = [];
    vi.mocked(cbtApi.saveAnswer).mockImplementation((_id, qid, choiceId) => {
      const deferred = createDeferred<SavedAnswer>();
      requests.push({ qid, choiceId, deferred });
      return deferred.promise;
    });

    renderAttempt();
    await waitForPracticePlayer();

    fireEvent.click(screen.getByRole('radio', { name: '2. Beta' }));
    fireEvent.click(screen.getByRole('button', { name: '2번 문항으로 이동' }));
    fireEvent.click(screen.getByRole('radio', { name: '2. Delta' }));

    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests.map(({ qid, choiceId }) => [qid, choiceId])).toEqual([
      [91, 72],
      [92, 74],
    ]);

    fireEvent.click(screen.getByRole('radio', { name: '1. Gamma' }));
    expect(requests).toHaveLength(2);
    expect(screen.getByRole('radio', { name: '1. Gamma' })).toBeChecked();

    await act(async () => {
      requests[1]?.deferred.resolve(savedAnswer(92, 74));
      await requests[1]?.deferred.promise;
    });
    await waitFor(() => expect(requests).toHaveLength(3));
    expect(requests[2]).toMatchObject({ qid: 92, choiceId: 73 });
    expect(screen.getByRole('radio', { name: '1. Gamma' })).toBeChecked();
    expect(screen.getByRole('status')).toHaveTextContent('저장 중');

    await act(async () => {
      requests[0]?.deferred.resolve(savedAnswer(91, 72));
      requests[2]?.deferred.resolve(savedAnswer(92, 73));
      await Promise.all([requests[0]?.deferred.promise, requests[2]?.deferred.promise]);
    });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('저장됨'));
    expect(screen.getByRole('radio', { name: '1. Gamma' })).toBeChecked();
  });

  it('does not duplicate a same-choice PUT under React StrictMode', async () => {
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(attemptFixture());

    renderAttempt('/cbt/attempts/41', { strict: true });
    await waitForPracticePlayer();

    const beta = screen.getByRole('radio', { name: '2. Beta' });
    fireEvent.click(beta);
    fireEvent.click(beta);

    await waitFor(() => expect(cbtApi.saveAnswer).toHaveBeenCalledTimes(1));
    expect(cbtApi.saveAnswer).toHaveBeenCalledWith(41, 91, 72, undefined);
  });

  it('does not resend when the latest queued choice returns to the in-flight value', async () => {
    const first = createDeferred<SavedAnswer>();
    vi.mocked(cbtApi.saveAnswer).mockReturnValue(first.promise);

    renderAttempt();
    await waitForPracticePlayer();
    const beta = screen.getByRole('radio', { name: '2. Beta' });
    const alpha = screen.getByRole('radio', { name: '1. Alpha' });

    fireEvent.click(beta);
    fireEvent.click(alpha);
    fireEvent.click(beta);
    expect(cbtApi.saveAnswer).toHaveBeenCalledTimes(1);

    await act(async () => first.resolve(savedAnswer(91, 72)));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('저장됨'));
    expect(cbtApi.saveAnswer).toHaveBeenCalledTimes(1);
    expect(beta).toBeChecked();
  });

  it('exposes a per-question retry and sends only the latest draft after failure', async () => {
    const first = createDeferred<SavedAnswer>();
    vi.mocked(cbtApi.saveAnswer)
      .mockReturnValueOnce(first.promise)
      .mockImplementationOnce(async (_id, qid, choiceId) => savedAnswer(qid, choiceId));

    renderAttempt();
    await waitForPracticePlayer();
    fireEvent.click(screen.getByRole('radio', { name: '2. Beta' }));
    fireEvent.click(screen.getByRole('radio', { name: '1. Alpha' }));

    await act(async () => first.reject(new ApiError(0, 'NETWORK_ERROR', 'raw failure')));

    expect(await screen.findByRole('status')).toHaveTextContent('저장 재시도 필요');
    fireEvent.click(screen.getByRole('button', { name: '1번 답안 저장 다시 시도' }));

    await waitFor(() => expect(cbtApi.saveAnswer).toHaveBeenCalledTimes(2));
    expect(cbtApi.saveAnswer).toHaveBeenLastCalledWith(41, 91, 71, undefined);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('저장됨'));
  });
});

describe('practice feedback and EXAM nondisclosure', () => {
  it('flushes the exact latest practice choice before check and locks only on success', async () => {
    const save = createDeferred<SavedAnswer>();
    const check = createDeferred<PracticeFeedback>();
    vi.mocked(cbtApi.saveAnswer).mockReturnValue(save.promise);
    vi.mocked(cbtApi.checkAnswer).mockReturnValue(check.promise);

    renderAttempt();
    await waitForPracticePlayer();
    fireEvent.click(screen.getByRole('button', { name: '2번 문항으로 이동' }));
    fireEvent.click(screen.getByRole('radio', { name: '2. Delta' }));
    fireEvent.click(screen.getByRole('button', { name: '2번 정답 확인' }));

    expect(cbtApi.checkAnswer).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: '1. Gamma' })).toBeDisabled();
    await act(async () => save.resolve(savedAnswer(92, 74)));

    await waitFor(() =>
      expect(cbtApi.checkAnswer).toHaveBeenCalledWith(41, 92, 74, undefined),
    );
    expect(screen.queryByText('Delta is correct.')).not.toBeInTheDocument();

    await act(async () => check.resolve(feedbackFixture()));
    expect(await screen.findByText('Delta is correct.')).toBeVisible();
    expect(screen.getByText('Example Authority archive')).toBeVisible();
    expect(screen.getByRole('radio', { name: '1. Gamma' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: '2. Delta' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '1번 문항으로 이동' }));
    expect(screen.getByRole('radio', { name: '1. Alpha' })).toBeEnabled();
    expect(screen.getByRole('img', { name: 'Reference diagram' })).toBeVisible();
    expect(screen.queryByText('Delta is correct.')).not.toBeInTheDocument();
  });

  it('does not lock a practice question when check fails and never renders raw error data', async () => {
    vi.mocked(cbtApi.checkAnswer).mockRejectedValue(
      new ApiError(500, 'DEBUG_CORRECT_CHOICE', 'correctChoiceId=74 Delta is correct.', {
        correctChoiceId: 74,
      }),
    );

    renderAttempt();
    await waitForPracticePlayer();
    fireEvent.click(screen.getByRole('button', { name: '1번 정답 확인' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '정답 확인을 완료하지 못했습니다.',
    );
    expect(screen.getByRole('radio', { name: '2. Beta' })).toBeEnabled();
    expect(document.body.textContent).not.toContain('DEBUG_CORRECT_CHOICE');
    expect(document.body.textContent).not.toContain('correctChoiceId');
    expect(document.body.textContent).not.toContain('Delta is correct.');
  });

  it('keeps final practice feedback visible when the server check submits the attempt', async () => {
    vi.mocked(cbtApi.checkAnswer).mockResolvedValue(
      feedbackFixture(91, 71, {
        outcome: 'CORRECT',
        explanation: 'Alpha is correct.',
        attemptStatus: 'SUBMITTED',
      }),
    );

    renderAttempt();
    await waitForPracticePlayer();
    fireEvent.click(screen.getByRole('button', { name: '1번 정답 확인' }));

    expect(await screen.findByText('Alpha is correct.')).toBeVisible();
    expect(screen.getByRole('link', { name: '응시 결과로 이동' })).toHaveAttribute(
      'href',
      '/cbt/attempts/41/result',
    );
    expect(screen.getByRole('radio', { name: '1. Alpha' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: '응시 제출' })).not.toBeInTheDocument();
    expect(cbtApi.submitAttempt).not.toHaveBeenCalled();
  });

  it('never discloses correctness, correct choices, explanation, or debug bodies in EXAM', async () => {
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(attemptFixture('EXAM'));
    vi.mocked(cbtApi.saveAnswer).mockRejectedValue(
      new ApiError(500, 'DEBUG_CORRECT_CHOICE', 'correctChoiceId=74 Delta is correct.', {
        correctChoiceId: 74,
        explanation: 'private explanation',
      }),
    );

    renderAttempt();
    await waitForExamPlayer();
    fireEvent.click(screen.getByRole('button', { name: '2번 문항으로 이동' }));
    fireEvent.click(screen.getByRole('radio', { name: '2. Delta' }));

    expect(await screen.findByRole('status')).toHaveTextContent('저장 재시도 필요');
    expect(screen.queryByRole('button', { name: /정답 확인/ })).not.toBeInTheDocument();
    const rendered = document.body.textContent ?? '';
    expect(rendered).not.toContain('DEBUG_CORRECT_CHOICE');
    expect(rendered).not.toContain('correctChoiceId');
    expect(rendered).not.toContain('private explanation');
    expect(rendered).not.toContain('Delta is correct.');
    expect(rendered).not.toContain('정답입니다');
    expect(rendered).not.toContain('오답입니다');
  });
});

describe('manual and deadline submission', () => {
  it('flushes every lane, freezes selection, submits once, then navigates once', async () => {
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(attemptFixture('EXAM'));
    const saves = new Map<number, ReturnType<typeof createDeferred<SavedAnswer>>>();
    vi.mocked(cbtApi.saveAnswer).mockImplementation((_id, qid) => {
      const deferred = createDeferred<SavedAnswer>();
      saves.set(qid, deferred);
      return deferred.promise;
    });
    const submit = createDeferred<AttemptResult>();
    vi.mocked(cbtApi.submitAttempt).mockReturnValue(submit.promise);

    const { router } = renderAttempt();
    let resultNavigationCount = 0;
    const unsubscribe = router.subscribe((state) => {
      if (state.location.pathname === '/cbt/attempts/41/result') {
        resultNavigationCount += 1;
      }
    });
    await waitForExamPlayer();

    fireEvent.click(screen.getByRole('radio', { name: '2. Beta' }));
    fireEvent.click(screen.getByRole('button', { name: '2번 문항으로 이동' }));
    fireEvent.click(screen.getByRole('radio', { name: '2. Delta' }));
    openSubmitDialog();
    confirmSubmit();
    fireEvent.click(screen.getByRole('button', { name: '제출 확정' }));

    expect(screen.getByRole('radio', { name: '1. Gamma' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: '1. Gamma' }));
    expect(cbtApi.saveAnswer).toHaveBeenCalledTimes(2);
    expect(cbtApi.submitAttempt).not.toHaveBeenCalled();

    await act(async () => {
      saves.get(91)?.resolve(savedAnswer(91, 72));
      saves.get(92)?.resolve(savedAnswer(92, 74));
    });
    await waitFor(() => expect(cbtApi.submitAttempt).toHaveBeenCalledTimes(1));
    expect(cbtApi.submitAttempt).toHaveBeenCalledWith(41, undefined);

    await act(async () => submit.resolve(resultFixture()));
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41/result'));
    expect(resultNavigationCount).toBe(1);
    unsubscribe();
  });

  it('restores an accessible retry after submit failure without losing drafts or storage identity', async () => {
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(attemptFixture('EXAM'));
    vi.mocked(cbtApi.submitAttempt)
      .mockRejectedValueOnce(
        new ApiError(503, 'SUBMIT_DEBUG', 'correctChoiceId=74 and token=private'),
      )
      .mockResolvedValueOnce(resultFixture());
    const storageBefore = window.sessionStorage.getItem(IDEMPOTENCY_STORAGE_KEY);

    const { router } = renderAttempt();
    await waitForExamPlayer();
    fireEvent.click(screen.getByRole('button', { name: '2번 문항으로 이동' }));
    fireEvent.click(screen.getByRole('radio', { name: '2. Delta' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('저장됨'));
    openSubmitDialog();
    confirmSubmit();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '응시 제출을 완료하지 못했습니다.',
    );
    expect(screen.getByRole('radio', { name: '2. Delta' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '1. Gamma' })).toBeEnabled();
    expect(document.body.textContent).not.toContain('SUBMIT_DEBUG');
    expect(document.body.textContent).not.toContain('correctChoiceId');
    expect(window.sessionStorage.getItem(IDEMPOTENCY_STORAGE_KEY)).toBe(storageBefore);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '제출 다시 시도' }));
    await waitFor(() => expect(cbtApi.submitAttempt).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41/result'));
  });

  it('makes the first submit-failure commit non-modal and immediately retryable', async () => {
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(attemptFixture('EXAM'));
    const retriedSubmit = createDeferred<AttemptResult>();
    vi.mocked(cbtApi.submitAttempt)
      .mockRejectedValueOnce(new ApiError(503, 'SUBMIT_FAILED', 'first failure'))
      .mockReturnValueOnce(retriedSubmit.promise);

    const firstRetryCommit = createDeferred<{
      dialogAbsent: boolean;
      retryEnabled: boolean;
    }>();
    const observer = new MutationObserver(() => {
      const retryButton = Array.from(document.querySelectorAll('button')).find(
        (button) => button.textContent === '제출 다시 시도',
      );
      if (!(retryButton instanceof HTMLButtonElement)) return;

      observer.disconnect();
      const observation = {
        dialogAbsent: document.querySelector('[role="dialog"]') === null,
        retryEnabled: !retryButton.disabled,
      };
      retryButton.click();
      firstRetryCommit.resolve(observation);
    });
    observer.observe(document.body, { childList: true, subtree: true });

    const { router } = renderAttempt();
    await waitForExamPlayer();
    openSubmitDialog();
    confirmSubmit();

    expect(await firstRetryCommit.promise).toEqual({
      dialogAbsent: true,
      retryEnabled: true,
    });
    await waitFor(() => expect(cbtApi.submitAttempt).toHaveBeenCalledTimes(2));
    expect(cbtApi.submitAttempt).toHaveBeenCalledTimes(2);
    await act(async () => retriedSubmit.resolve(resultFixture()));
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41/result'));
  });

  it('keeps immediate submit retries single-flight while the replacement request is pending', async () => {
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(attemptFixture('EXAM'));
    const retriedSubmit = createDeferred<AttemptResult>();
    vi.mocked(cbtApi.submitAttempt)
      .mockRejectedValueOnce(new ApiError(503, 'SUBMIT_FAILED', 'first failure'))
      .mockReturnValueOnce(retriedSubmit.promise);

    const retryActivated = createDeferred<void>();
    const observer = new MutationObserver(() => {
      const retryButton = Array.from(document.querySelectorAll('button')).find(
        (button) => button.textContent === '제출 다시 시도',
      );
      if (!(retryButton instanceof HTMLButtonElement)) return;

      observer.disconnect();
      retryButton.click();
      retryButton.click();
      retryActivated.resolve();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    const { router } = renderAttempt();
    await waitForExamPlayer();
    openSubmitDialog();
    confirmSubmit();

    await retryActivated.promise;
    await waitFor(() => expect(cbtApi.submitAttempt).toHaveBeenCalledTimes(2));
    expect(cbtApi.submitAttempt).toHaveBeenCalledTimes(2);
    await act(async () => retriedSubmit.resolve(resultFixture()));
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41/result'));
  });

  it('sets a one-shot deadline latch before StrictMode, visibility, and manual races', async () => {
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(
      attemptFixture('EXAM', { deadlineAt: '2020-01-01T00:00:00Z' }),
    );
    const submit = createDeferred<AttemptResult>();
    vi.mocked(cbtApi.submitAttempt).mockReturnValue(submit.promise);

    renderAttempt('/cbt/attempts/41', { strict: true });
    await waitForExamPlayer();
    await waitFor(() => expect(cbtApi.submitAttempt).toHaveBeenCalledTimes(1));

    fireEvent(document, new Event('visibilitychange'));
    fireEvent.click(screen.getByRole('button', { name: '응시 제출 중' }));
    fireEvent(document, new Event('visibilitychange'));
    expect(cbtApi.submitAttempt).toHaveBeenCalledTimes(1);
  });

  it('recovers once when a deadline flush finds the backend already submitted in-flight and queued saves', async () => {
    const NativeDate = Date;
    let currentTime = NativeDate.parse('2026-08-11T01:59:00Z');
    class MutableDate extends NativeDate {
      constructor(value?: string | number) {
        super(value ?? currentTime);
      }

      static override now(): number {
        return currentTime;
      }
    }
    vi.stubGlobal('Date', MutableDate as DateConstructor);
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(
      attemptFixture('EXAM', { deadlineAt: '2026-08-11T02:00:00Z' }),
    );
    const save = createDeferred<SavedAnswer>();
    vi.mocked(cbtApi.saveAnswer).mockReturnValue(save.promise);
    const getResult = vi.spyOn(cbtApi, 'getResult').mockResolvedValue(resultFixture());

    const { router } = renderAttempt();
    let resultNavigationCount = 0;
    const unsubscribe = router.subscribe((state) => {
      if (state.location.pathname === '/cbt/attempts/41/result') {
        resultNavigationCount += 1;
      }
    });
    await waitForExamPlayer();

    fireEvent.click(screen.getByRole('radio', { name: '2. Beta' }));
    fireEvent.click(screen.getByRole('radio', { name: '1. Alpha' }));
    expect(cbtApi.saveAnswer).toHaveBeenCalledTimes(1);

    currentTime = NativeDate.parse('2026-08-11T02:00:01Z');
    fireEvent(document, new Event('visibilitychange'));
    await act(async () => {
      save.reject(
        new ApiError(
          409,
          'CBT_ATTEMPT_STATE_INVALID',
          'the deadline already submitted this attempt',
        ),
      );
    });

    await waitFor(() => expect(cbtApi.submitAttempt).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41/result'));
    expect(cbtApi.saveAnswer).toHaveBeenCalledTimes(1);
    expect(getResult).not.toHaveBeenCalled();
    expect(resultNavigationCount).toBe(1);
    unsubscribe();
  });

  it('recovers from an attempt-global terminal save without waiting for another lane', async () => {
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(attemptFixture('EXAM'));
    const terminalSave = createDeferred<SavedAnswer>();
    const blockedSave = createDeferred<SavedAnswer>();
    vi.mocked(cbtApi.saveAnswer).mockImplementation((_id, qid) =>
      qid === 91 ? terminalSave.promise : blockedSave.promise,
    );
    vi.mocked(cbtApi.submitAttempt).mockRejectedValue(
      new ApiError(409, 'CBT_ATTEMPT_STATE_INVALID', 'already terminal'),
    );
    vi.spyOn(cbtApi, 'getResult').mockResolvedValue(resultFixture());

    const { router } = renderAttempt();
    let resultNavigationCount = 0;
    const unsubscribe = router.subscribe((state) => {
      if (state.location.pathname === '/cbt/attempts/41/result') {
        resultNavigationCount += 1;
      }
    });
    await waitForExamPlayer();

    fireEvent.click(screen.getByRole('radio', { name: '2. Beta' }));
    fireEvent.click(screen.getByRole('button', { name: '2번 문항으로 이동' }));
    fireEvent.click(screen.getByRole('radio', { name: '2. Delta' }));
    await waitFor(() => expect(cbtApi.saveAnswer).toHaveBeenCalledTimes(2));
    openSubmitDialog();
    confirmSubmit();

    await act(async () => {
      terminalSave.reject(
        new ApiError(409, 'CBT_ATTEMPT_STATE_INVALID', 'deadline submitted globally'),
      );
    });

    await waitFor(() => expect(cbtApi.submitAttempt).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(cbtApi.getResult).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41/result'));
    expect(resultNavigationCount).toBe(1);

    await act(async () => {
      blockedSave.reject(new ApiError(0, 'NETWORK_ERROR', 'late sibling failure'));
      await blockedSave.promise.catch(() => undefined);
    });
    expect(cbtApi.submitAttempt).toHaveBeenCalledTimes(1);
    expect(cbtApi.getResult).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe('/cbt/attempts/41/result');
    expect(resultNavigationCount).toBe(1);
    unsubscribe();
  });

  it('recovers the stored result when a manual submit observes a terminal state', async () => {
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(attemptFixture('EXAM'));
    vi.mocked(cbtApi.submitAttempt).mockRejectedValue(
      new ApiError(409, 'CBT_ATTEMPT_STATE_INVALID', 'already terminal'),
    );
    vi.spyOn(cbtApi, 'getResult').mockResolvedValue(resultFixture());

    const { router } = renderAttempt();
    let resultNavigationCount = 0;
    const unsubscribe = router.subscribe((state) => {
      if (state.location.pathname === '/cbt/attempts/41/result') {
        resultNavigationCount += 1;
      }
    });
    await waitForExamPlayer();

    openSubmitDialog();
    confirmSubmit();

    await waitFor(() => expect(cbtApi.submitAttempt).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(cbtApi.getResult).toHaveBeenCalledTimes(1));
    expect(cbtApi.getResult).toHaveBeenCalledWith(41, undefined);
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41/result'));
    expect(resultNavigationCount).toBe(1);
    unsubscribe();
  });

  it('keeps the latest pre-deadline draft retryable after a transient save failure', async () => {
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(attemptFixture('EXAM'));
    const save = createDeferred<SavedAnswer>();
    vi.mocked(cbtApi.saveAnswer).mockReturnValue(save.promise);

    renderAttempt();
    await waitForExamPlayer();
    fireEvent.click(screen.getByRole('radio', { name: '2. Beta' }));
    fireEvent.click(screen.getByRole('radio', { name: '1. Alpha' }));
    openSubmitDialog();
    confirmSubmit();

    await act(async () => {
      save.reject(new ApiError(0, 'NETWORK_ERROR', 'offline'));
    });

    expect(await screen.findByRole('status')).toHaveTextContent('저장 재시도 필요');
    expect(screen.getByRole('heading', { name: '제출 재시도 필요' })).toBeVisible();
    expect(screen.getByRole('radio', { name: '1. Alpha' })).toBeChecked();
    expect(cbtApi.saveAnswer).toHaveBeenCalledTimes(1);
    expect(cbtApi.submitAttempt).not.toHaveBeenCalled();
  });
});

describe('deadline timer accessibility and cleanup', () => {
  it('recalculates immediately on visibility change and tears down timer/listener', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-01T00:00:00Z'));
    const onExpire = vi.fn();
    const view = render(
      <AttemptTimer deadlineAt="2026-08-01T00:01:00Z" onExpire={onExpire} />,
    );

    expect(screen.getByRole('timer', { name: '남은 시간' })).toHaveTextContent('00:01:00');
    act(() => {
      vi.setSystemTime(new Date('2026-08-01T00:00:30Z'));
      fireEvent(document, new Event('visibilitychange'));
    });
    expect(screen.getByRole('timer', { name: '남은 시간' })).toHaveTextContent('00:00:30');

    view.unmount();
    act(() => {
      vi.setSystemTime(new Date('2026-08-01T00:02:00Z'));
      fireEvent(document, new Event('visibilitychange'));
      vi.advanceTimersByTime(5_000);
    });
    expect(onExpire).not.toHaveBeenCalled();
  });
});

describe('expiry and terminal statuses', () => {
  it('on 410 removes only the matching secret and matching pending claim, preserving real unrelated metadata', async () => {
    guestSecretStore.putAttempt(41, 'expired-secret', '2099-08-12T00:00:00Z');
    guestSecretStore.putAttempt(42, 'other-secret', '2099-08-12T00:00:00Z');
    pendingClaimStore.set({ attemptId: 41, returnTo: '/cbt/attempts/41/result' });
    const existingCreateMetadata = JSON.stringify({
      'attempt:create:101:PRACTICE': '11111111-1111-4111-8111-111111111111',
      'attempt:create:102:EXAM': '22222222-2222-4222-8222-222222222222',
    });
    window.sessionStorage.setItem(IDEMPOTENCY_STORAGE_KEY, existingCreateMetadata);
    vi.mocked(cbtApi.getAttempt).mockRejectedValue(
      new ApiError(410, 'CBT_ATTEMPT_EXPIRED', 'raw expired body'),
    );

    renderAttempt();

    expect(await screen.findByRole('heading', { name: '응시를 계속할 수 없습니다' })).toBeVisible();
    expect(screen.getByText(/시험 목록에서 새 응시를 시작/)).toBeVisible();
    expect(guestSecretStore.getAttempt(41)).toBeNull();
    expect(guestSecretStore.getAttempt(42)?.token).toBe('other-secret');
    expect(pendingClaimStore.get()).toBeNull();
    expect(window.sessionStorage.getItem(IDEMPOTENCY_STORAGE_KEY)).toBe(existingCreateMetadata);
    expect(document.body.textContent).not.toContain('EXPIRED');
    expect(document.body.textContent).not.toContain('raw expired body');
  });

  it('preserves a pending claim for a different attempt when attempt 41 expires', async () => {
    pendingClaimStore.set({ attemptId: 42, returnTo: '/cbt/attempts/42/result' });
    vi.mocked(cbtApi.getAttempt).mockRejectedValue(
      new ApiError(410, 'CBT_ATTEMPT_EXPIRED', 'expired'),
    );

    renderAttempt();
    await screen.findByRole('heading', { name: '응시를 계속할 수 없습니다' });

    expect(pendingClaimStore.get()).toEqual({
      attemptId: 42,
      returnTo: '/cbt/attempts/42/result',
    });
  });

  it('keeps ABANDONED distinct from expiry and never maps it to a result', async () => {
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(
      attemptFixture('EXAM', { status: 'ABANDONED' }),
    );
    const { router } = renderAttempt();

    expect(await screen.findByRole('heading', { name: '중단된 응시입니다' })).toBeVisible();
    expect(screen.getByText(/결과가 생성되지 않습니다/)).toBeVisible();
    expect(screen.queryByRole('link', { name: /결과/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
    expect(cbtApi.submitAttempt).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/cbt/attempts/41');
  });
});

describe('async teardown and accessibility', () => {
  it('ignores a late initial fetch after route teardown', async () => {
    const load = createDeferred<AttemptView>();
    vi.mocked(cbtApi.getAttempt).mockReturnValue(load.promise);
    const { router } = renderAttempt();

    await act(async () => router.navigate('/away'));
    await act(async () => load.resolve(attemptFixture()));

    expect(screen.getByRole('heading', { name: '다른 화면' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: /모드 풀이/ })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/away');
  });

  it('ignores late save, check, and submit continuations after route teardown', async () => {
    const save = createDeferred<SavedAnswer>();
    vi.mocked(cbtApi.saveAnswer).mockReturnValue(save.promise);
    const first = renderAttempt();
    await waitForPracticePlayer();
    fireEvent.click(screen.getByRole('radio', { name: '2. Beta' }));
    await act(async () => first.router.navigate('/away'));
    await act(async () => save.resolve(savedAnswer(91, 72)));
    expect(first.router.state.location.pathname).toBe('/away');
    first.unmount();

    vi.mocked(cbtApi.getAttempt).mockResolvedValue(attemptFixture());
    const check = createDeferred<PracticeFeedback>();
    vi.mocked(cbtApi.checkAnswer).mockReturnValue(check.promise);
    const second = renderAttempt();
    await waitForPracticePlayer();
    fireEvent.click(screen.getByRole('button', { name: '1번 정답 확인' }));
    await act(async () => second.router.navigate('/away'));
    await act(async () => check.resolve(feedbackFixture(91, 71)));
    expect(second.router.state.location.pathname).toBe('/away');
    second.unmount();

    vi.mocked(cbtApi.getAttempt).mockResolvedValue(attemptFixture('EXAM'));
    const submit = createDeferred<AttemptResult>();
    vi.mocked(cbtApi.submitAttempt).mockReturnValue(submit.promise);
    const third = renderAttempt();
    await waitForExamPlayer();
    openSubmitDialog();
    confirmSubmit();
    await waitFor(() => expect(cbtApi.submitAttempt).toHaveBeenCalled());
    await act(async () => third.router.navigate('/away'));
    await act(async () => submit.resolve(resultFixture()));
    expect(third.router.state.location.pathname).toBe('/away');
  });

  it('provides semantic keyboard navigation, live save state, timer, and modal controls', async () => {
    vi.mocked(cbtApi.getAttempt).mockResolvedValue(attemptFixture('EXAM'));
    renderAttempt();
    await waitForExamPlayer();

    const navigator = screen.getByRole('navigation', { name: '문항 이동' });
    const firstButton = within(navigator).getByRole('button', { name: '1번 문항으로 이동' });
    firstButton.focus();
    fireEvent.keyDown(firstButton, { key: 'ArrowRight' });

    expect(screen.getByRole('group', { name: '2번 문항' })).toBeVisible();
    expect(within(navigator).getByRole('button', { name: '2번 문항으로 이동' })).toHaveFocus();
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('timer', { name: '남은 시간' })).toBeVisible();

    openSubmitDialog();
    const dialog = screen.getByRole('dialog', { name: '응시를 제출하시겠습니까?' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByRole('button', { name: '취소' })).toBeEnabled();
    expect(within(dialog).getByRole('button', { name: '제출 확정' })).toBeEnabled();
  });
});
