import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HttpResponse, http } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../app/api/apiError';
import { AuthSessionProvider, useAuthSession } from '../../../app/session/AuthSession';
import { LOGIN_RETURN_STORAGE_KEY } from '../../../app/session/loginReturnStore';
import { attemptResultContract } from '../../../test/fixtures/cbtFixtures';
import { server } from '../../../test/msw/server';
import { cbtApi } from '../api/cbtApi';
import { parseAttemptResult, type AttemptResult } from '../api/contracts';
import { guestSecretStore } from '../session/guestSecretStore';
import { ResultPage } from './ResultPage';

const API_BASE_URL = 'http://localhost:10000';
const PENDING_CLAIM_KEY = 'mirror-view.cbt.pending-claim.v1';
const baseResult = parseAttemptResult(attemptResultContract.data);

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function ResultSessionControl() {
  const { refreshSession, user } = useAuthSession();
  return (
    <aside>
      <span data-testid="result-session-id">{user?.id ?? 'none'}</span>
      <button type="button" onClick={() => void refreshSession()}>결과 세션 교체</button>
    </aside>
  );
}

function renderResultWithChangingAccount() {
  let requests = 0;
  server.use(
    http.get(`${API_BASE_URL}/api/v1/users/me`, () => {
      requests += 1;
      return HttpResponse.json({
        success: true,
        data: { id: requests === 1 ? 'result-user-a' : 'result-user-b', nickname: '결과 사용자' },
      });
    }),
  );
  return render(
    <AuthSessionProvider>
      <MemoryRouter initialEntries={['/cbt/attempts/41/result']}>
        <Routes>
          <Route path="/cbt/attempts/:attemptId/result" element={<ResultPage />} />
        </Routes>
        <ResultSessionControl />
      </MemoryRouter>
    </AuthSessionProvider>,
  );
}

function installSession(session: 'anonymous' | 'authenticated'): void {
  server.use(
    http.get(`${API_BASE_URL}/api/v1/users/me`, () =>
      session === 'authenticated'
        ? HttpResponse.json({
            success: true,
            data: { id: 'result-user', nickname: '결과 사용자' },
          })
        : HttpResponse.json(
            { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
            { status: 401 },
          ),
    ),
  );
}

function renderResult(
  path = '/cbt/attempts/41/result',
  options: {
    session?: 'anonymous' | 'authenticated';
    strict?: boolean;
    navigateExternal?: (url: string) => void;
  } = {},
) {
  installSession(options.session ?? 'anonymous');
  const content = (
    <AuthSessionProvider navigateExternal={options.navigateExternal}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/cbt/attempts/:attemptId/result" element={<ResultPage />} />
        </Routes>
      </MemoryRouter>
    </AuthSessionProvider>
  );

  return render(options.strict ? <StrictMode>{content}</StrictMode> : content);
}

beforeEach(() => {
  window.sessionStorage.clear();
});

describe('result route ownership', () => {
  it('reads only the exact guest attempt secret and loads once during StrictMode replay', async () => {
    guestSecretStore.putAttempt(41, 'exact-result-secret', '2099-08-12T00:00:00Z');
    guestSecretStore.putAttempt(42, 'unrelated-result-secret', '2099-08-12T00:00:00Z');
    const getResult = vi.spyOn(cbtApi, 'getResult').mockResolvedValue(baseResult);

    renderResult('/cbt/attempts/41/result', { strict: true });

    expect(await screen.findByRole('heading', { name: '응시 결과' })).toBeVisible();
    expect(getResult).toHaveBeenCalledTimes(1);
    expect(getResult).toHaveBeenCalledWith(41, 'exact-result-secret');
    expect(guestSecretStore.getAttempt(42)?.token).toBe('unrelated-result-secret');
  });

  it('never reads guest secrets for an account-owned result and omits the attempt token', async () => {
    guestSecretStore.putAttempt(41, 'stale-same-attempt-secret', '2099-08-12T00:00:00Z');
    const originalGetItem = Storage.prototype.getItem;
    const storageRead = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (key) {
      if (key === 'mirror-view.cbt.attempt-secrets.v1') throw new Error('guest store unavailable');
      return originalGetItem.call(this, key);
    });
    const getResult = vi.spyOn(cbtApi, 'getResult').mockResolvedValue(baseResult);

    renderResult('/cbt/attempts/41/result', { session: 'authenticated' });

    expect(await screen.findByRole('heading', { name: '응시 결과' })).toBeVisible();
    expect(getResult).toHaveBeenCalledTimes(1);
    expect(getResult).toHaveBeenCalledWith(41, undefined);
    expect(storageRead).not.toHaveBeenCalledWith('mirror-view.cbt.attempt-secrets.v1');
    expect(screen.queryByRole('button', { name: '로그인하고 내 기록에 저장' })).toBeNull();
  });

  it('hides a settled account result and fetches exactly once for the replacement identity', async () => {
    const resultA = { ...baseResult, score: 11 };
    const resultB = { ...baseResult, score: 22 };
    const getResult = vi.spyOn(cbtApi, 'getResult')
      .mockResolvedValueOnce(resultA)
      .mockResolvedValueOnce(resultB);

    renderResultWithChangingAccount();
    expect(await screen.findByText('11')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '결과 세션 교체' }));
    await waitFor(() => expect(screen.getByTestId('result-session-id')).toHaveTextContent('result-user-b'));
    expect(screen.queryByText('11')).toBeNull();
    expect(await screen.findByText('22')).toBeVisible();
    expect(getResult).toHaveBeenCalledTimes(2);
    expect(getResult.mock.calls).toEqual([[41, undefined], [41, undefined]]);
  });

  it('ignores a late prior-account result after fetching the replacement identity once', async () => {
    const lateA = createDeferred<AttemptResult>();
    const resultA = { ...baseResult, score: 11 };
    const resultB = { ...baseResult, score: 22 };
    const getResult = vi.spyOn(cbtApi, 'getResult')
      .mockReturnValueOnce(lateA.promise)
      .mockResolvedValueOnce(resultB);

    renderResultWithChangingAccount();
    await waitFor(() => expect(getResult).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: '결과 세션 교체' }));
    expect(await screen.findByText('22')).toBeVisible();
    await act(async () => lateA.resolve(resultA));
    expect(screen.getByText('22')).toBeVisible();
    expect(screen.queryByText('11')).toBeNull();
    expect(getResult).toHaveBeenCalledTimes(2);
  });

  it.each(['0', '-1', '1.5', '01', '9007199254740992', 'attempt-id'])(
    'rejects invalid attempt id %s before session storage or CBT transport',
    async (rawAttemptId) => {
      const storageRead = vi.spyOn(Storage.prototype, 'getItem');
      const getResult = vi.spyOn(cbtApi, 'getResult');

      render(
        <MemoryRouter initialEntries={[`/cbt/attempts/${rawAttemptId}/result`]}>
          <Routes>
            <Route path="/cbt/attempts/:attemptId/result" element={<ResultPage />} />
          </Routes>
        </MemoryRouter>,
      );

      expect(await screen.findByRole('alert')).toHaveTextContent('잘못된 결과 주소입니다.');
      expect(storageRead).not.toHaveBeenCalled();
      expect(getResult).not.toHaveBeenCalled();
    },
  );

  it('fails closed for an anonymous result when the exact attempt secret is missing', async () => {
    guestSecretStore.putAttempt(42, 'other-secret', '2099-08-12T00:00:00Z');
    const getResult = vi.spyOn(cbtApi, 'getResult');

    renderResult();

    expect(
      await screen.findByRole('heading', { name: '응시 결과를 확인할 수 없습니다' }),
    ).toBeVisible();
    expect(getResult).not.toHaveBeenCalled();
    expect(guestSecretStore.getAttempt(42)?.token).toBe('other-secret');
  });
});

describe('server-authoritative result rendering', () => {
  it('renders server counts, outcome, choices, explanation, source, correction, and controlled assets without recomputing correctness', async () => {
    guestSecretStore.putAttempt(41, 'render-secret', '2099-08-12T00:00:00Z');
    const authoritative: AttemptResult = {
      ...baseResult,
      score: 12.5,
      correctCount: 0,
      totalCount: 1,
      submittedAt: '2099-08-11T00:10:00Z',
      items: [
        {
          ...baseResult.items[0],
          selectedChoiceId: 71,
          correctChoiceId: 71,
          outcome: 'INCORRECT',
          explanation: '서버가 제공한 해설',
          sourceLabel: 'Server Authority archive',
          correctedSinceAttempt: true,
        },
      ],
    };
    vi.spyOn(cbtApi, 'getResult').mockResolvedValue(authoritative);

    renderResult();

    expect(await screen.findByRole('heading', { name: '응시 결과' })).toBeVisible();
    const summary = screen.getByRole('region', { name: '결과 요약' });
    expect(within(summary).getByText('12.5')).toBeVisible();
    expect(within(summary).getByText('0 / 1')).toBeVisible();
    expect(within(summary).getByText('2099-08-11T00:10:00Z')).toBeVisible();

    const item = screen.getByRole('article', { name: '1번 문항' });
    expect(within(item).getByText('서버 판정: 오답')).toBeVisible();
    expect(within(item).getByText('선택한 답: 1번 Alpha')).toBeVisible();
    expect(within(item).getByText('정답: 1번 Alpha')).toBeVisible();
    expect(within(item).getByText('해설: 서버가 제공한 해설')).toBeVisible();
    expect(within(item).getByText('출처: Server Authority archive')).toBeVisible();
    expect(within(item).getByText('응시 후 정답이 정정된 문항입니다.')).toBeVisible();
    expect(within(item).getByRole('img', { name: 'Reference diagram' })).toHaveAttribute(
      'src',
      '/api/v1/cbt/assets/81',
    );
    expect(document.querySelector('object, embed, iframe, svg')).toBeNull();
    expect(document.body.innerHTML).not.toContain('blob:');
    expect(document.body.innerHTML).not.toContain('data:image');
  });

  it('shows explicit loading and a sanitized retryable error without rendering raw transport data', async () => {
    guestSecretStore.putAttempt(41, 'never-render-this-secret', '2099-08-12T00:00:00Z');
    const getResult = vi
      .spyOn(cbtApi, 'getResult')
      .mockRejectedValueOnce(
        new ApiError(503, 'UPSTREAM_RAW_CODE', 'raw response with never-render-this-secret'),
      )
      .mockResolvedValueOnce(baseResult);
    const consoleLog = vi.spyOn(console, 'log');
    const consoleError = vi.spyOn(console, 'error');

    renderResult();

    expect(screen.getByRole('status')).toHaveTextContent('결과를 불러오는 중입니다.');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '응시 결과를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(document.body).not.toHaveTextContent('UPSTREAM_RAW_CODE');
    expect(document.body).not.toHaveTextContent('never-render-this-secret');
    expect(consoleLog).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '결과 다시 불러오기' }));

    expect(await screen.findByRole('heading', { name: '응시 결과' })).toBeVisible();
    expect(getResult).toHaveBeenCalledTimes(2);
  });
});

describe('guest claim CTA', () => {
  it('stores only the numeric attempt and current internal result route, then starts login with the same route', async () => {
    guestSecretStore.putAttempt(41, 'claim-secret-must-not-copy', '2099-08-12T00:00:00Z');
    vi.spyOn(cbtApi, 'getResult').mockResolvedValue(baseResult);
    const navigateExternal = vi.fn();

    renderResult('/cbt/attempts/41/result?from=summary#wrong-2', {
      navigateExternal,
    });
    fireEvent.click(
      await screen.findByRole('button', { name: '로그인하고 내 기록에 저장' }),
    );

    expect(JSON.parse(window.sessionStorage.getItem(PENDING_CLAIM_KEY) ?? 'null')).toEqual({
      attemptId: 41,
      returnTo: '/cbt/attempts/41/result?from=summary#wrong-2',
    });
    expect(window.sessionStorage.getItem(PENDING_CLAIM_KEY)).not.toContain(
      'claim-secret-must-not-copy',
    );
    expect(window.sessionStorage.getItem(LOGIN_RETURN_STORAGE_KEY)).toBe(
      '/cbt/attempts/41/result?from=summary#wrong-2',
    );
    expect(navigateExternal).toHaveBeenCalledTimes(1);
  });
});
