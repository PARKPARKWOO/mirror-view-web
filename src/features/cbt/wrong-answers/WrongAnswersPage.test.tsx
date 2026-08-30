import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../app/api/apiError';
import { appRoutes } from '../../../app/router';
import { AuthSessionProvider, useAuthSession } from '../../../app/session/AuthSession';
import * as authApi from '../../../app/session/authApi';
import { loginReturnStore } from '../../../app/session/loginReturnStore';
import { wrongAnswerContract, wrongRetryContract } from '../../../test/fixtures/cbtFixtures';
import { renderAppAt, testServer, waitForRouterIdle } from '../../../test/render';
import { cbtApi } from '../api/cbtApi';
import type { WrongAnswerRow } from '../api/contracts';
import { toggleWrongAnswerSelection } from './WrongAnswerSelection';
import { wrongAnswersRenderKey } from './WrongAnswersPage';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
}

function activeWrongAnswerRows(from: number, to: number): WrongAnswerRow[] {
  return Array.from({ length: to - from + 1 }, (_, index) => {
    const questionId = from + index;
    return {
      questionId,
      currentQuestionRevisionId: questionId + 10_000,
      status: 'ACTIVE',
      wrongCount: 1,
      lastWrongAt: '2026-08-01T00:00:00Z',
      subjectName: '선택 상한 과목',
      bodyPreview: `Question ${questionId}`,
      correctedSinceLastWrong: false,
    };
  });
}

function IdentityControl() {
  const { refreshSession, user } = useAuthSession();
  return <><span data-testid="wrong-owner">{user?.id}</span><button type="button" onClick={() => void refreshSession()}>오답 계정 교체</button></>;
}

describe('wrong answer selection order', () => {
  it('removes only a deselected ID and appends it when reselected', () => {
    let selection: number[] = [];
    selection = toggleWrongAnswerSelection(selection, 502, true, true);
    selection = toggleWrongAnswerSelection(selection, 501, true, true);
    selection = toggleWrongAnswerSelection(selection, 502, false, true);
    selection = toggleWrongAnswerSelection(selection, 502, true, true);
    expect(selection).toEqual([501, 502]);
    expect(toggleWrongAnswerSelection(selection, 503, true, false)).toEqual(selection);
  });

  it('changes the render snapshot synchronously for owner, filter, and size inputs', () => {
    const loaded = wrongAnswersRenderKey('owner-a', 'ALL', 20);
    expect(wrongAnswersRenderKey('owner-b', 'ALL', 20)).not.toBe(loaded);
    expect(wrongAnswersRenderKey('owner-a', 'ACTIVE', 20)).not.toBe(loaded);
    expect(wrongAnswersRenderKey('owner-a', 'ALL', 50)).not.toBe(loaded);
  });

  it('keeps the first 200 active IDs in request order and rejects the 201st', () => {
    const firstTwoHundred = Array.from({ length: 200 }, (_, index) => index + 1);
    const selection = firstTwoHundred.reduce(
      (current, questionId) => toggleWrongAnswerSelection(current, questionId, true, true),
      [] as number[],
    );

    expect(selection).toEqual(firstTwoHundred);
    expect(toggleWrongAnswerSelection(selection, 201, true, true)).toEqual(firstTwoHundred);
  });
});

describe('account wrong answers', () => {
  it.each(['anonymous', 'checking'] as const)('%s performs zero account calls', async (session) => {
    const list = vi.spyOn(cbtApi, 'listWrongAnswers');
    if (session === 'checking') {
      vi.spyOn(authApi, 'getCurrentSession').mockReturnValue(new Promise(() => undefined));
    }
    const navigateExternal = vi.fn();
    let router;
    if (session === 'anonymous') {
      const { testServer } = await import('../../../test/render');
      testServer.use(http.get('*/api/v1/users/me', () => HttpResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
        { status: 401 },
      )));
      router = createMemoryRouter(appRoutes, { initialEntries: ['/cbt/wrong-answers?status=ACTIVE#pick'] });
      render(<AuthSessionProvider navigateExternal={navigateExternal}><RouterProvider router={router} /></AuthSessionProvider>);
    } else {
      ({ router } = renderAppAt('/cbt/wrong-answers?status=ACTIVE#pick'));
    }
    await waitForRouterIdle(router);
    if (session === 'anonymous') {
      expect(await screen.findByRole('heading', { name: '로그인이 필요합니다' })).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: '카카오로 로그인' }));
      expect(loginReturnStore.load()).toBe('/cbt/wrong-answers?status=ACTIVE#pick');
      expect(navigateExternal).toHaveBeenCalledTimes(1);
    } else {
      expect(await screen.findByRole('status')).toHaveTextContent('로그인 상태를 확인하고 있습니다.');
    }
    expect(list).not.toHaveBeenCalled();
  });

  it('renders server rows, corrected label, exact paging, and clears hidden selection on filter reset', async () => {
    const rows = wrongAnswerContract.data.items;
    const list = vi.spyOn(cbtApi, 'listWrongAnswers')
      .mockResolvedValueOnce({ items: rows as never, nextCursor: 'server-wrong-next' })
      .mockResolvedValueOnce({ items: [], nextCursor: null })
      .mockResolvedValueOnce({ items: [{ ...rows[0], status: 'RESOLVED' }] as never, nextCursor: null });
    const { router } = renderAppAt('/cbt/wrong-answers', { session: 'authenticated' });
    await waitForRouterIdle(router);

    expect(await screen.findByRole('heading', { name: '오답 노트' })).toBeVisible();
    expect(screen.getByText('정답이 정정된 문항')).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox', { name: /Choose the second answer/ }));
    fireEvent.click(screen.getByRole('button', { name: '오답 더 보기' }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(list.mock.calls[1]![0]).toEqual({ cursor: 'server-wrong-next', size: 20 });
    fireEvent.change(screen.getByRole('combobox', { name: '오답 상태' }), {
      target: { value: 'RESOLVED' },
    });
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
    expect(list.mock.calls[2]![0]).toEqual({ status: 'RESOLVED', size: 20 });
    expect(screen.queryByRole('button', { name: '선택 문항 다시 풀기' })).toBeNull();
  });

  it('opens the WRONG builder through one exact same-origin route in explicit active selection order', async () => {
    vi.spyOn(cbtApi, 'listWrongAnswers').mockResolvedValue({
      items: wrongAnswerContract.data.items as never,
      nextCursor: null,
    });
    const { router } = renderAppAt('/cbt/wrong-answers', { session: 'authenticated' });
    await waitForRouterIdle(router);

    const first = await screen.findByRole('checkbox', { name: /Which option is correct/ });
    const second = screen.getByRole('checkbox', { name: /Choose the second answer/ });
    fireEvent.click(first);
    fireEvent.click(second);
    fireEvent.click(first);
    fireEvent.click(first);

    const entry = screen.getByRole('link', { name: '선택 오답 인쇄 구성' });
    expect(entry).toHaveAttribute(
      'href',
      '/cbt/print-builder?type=WRONG&questionIds=502,501',
    );
    expect(entry).not.toHaveAttribute('target');
    expect(entry.getAttribute('href')).not.toMatch(/^(?:https?:)?\/\//);

    fireEvent.click(entry);
    await waitForRouterIdle(router);
    expect(router.state.location.pathname).toBe('/cbt/print-builder');
    expect(router.state.location.search).toBe('?type=WRONG&questionIds=502,501');
    expect(await screen.findByRole('heading', { name: '인쇄 구성' })).toBeVisible();
  });

  it('keeps retry and print entries at 200 after a 201st active row is loaded on a later page', async () => {
    const expectedIds = Array.from({ length: 200 }, (_, index) => index + 1);
    const list = vi.spyOn(cbtApi, 'listWrongAnswers')
      .mockResolvedValueOnce({ items: activeWrongAnswerRows(1, 100), nextCursor: 'after-100' })
      .mockResolvedValueOnce({ items: activeWrongAnswerRows(101, 200), nextCursor: 'after-200' })
      .mockResolvedValueOnce({ items: activeWrongAnswerRows(201, 201), nextCursor: null });
    const retry = vi.spyOn(cbtApi, 'createWrongRetry').mockReturnValue(new Promise(() => undefined));
    const { router } = renderAppAt('/cbt/wrong-answers', { session: 'authenticated' });
    await waitForRouterIdle(router);

    const firstPage = await screen.findAllByRole('checkbox');
    expect(firstPage).toHaveLength(100);
    act(() => { firstPage.forEach((checkbox) => checkbox.click()); });
    fireEvent.click(screen.getByRole('button', { name: '오답 더 보기' }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    await screen.findByRole('checkbox', { name: 'Question 200 선택' });
    const firstTwoPages = screen.getAllByRole('checkbox');
    expect(firstTwoPages).toHaveLength(200);
    act(() => { firstTwoPages.slice(100).forEach((checkbox) => checkbox.click()); });
    fireEvent.click(screen.getByRole('button', { name: '오답 더 보기' }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3));

    const overflow = await screen.findByRole('checkbox', { name: 'Question 201 선택' });
    fireEvent.click(overflow);
    expect(overflow).not.toBeChecked();
    expect(screen.getByRole('alert')).toHaveTextContent('한 번에 최대 200개까지 선택할 수 있습니다.');

    const printEntry = screen.getByRole('link', { name: '선택 오답 인쇄 구성' });
    const printIds = new URLSearchParams(printEntry.getAttribute('href')?.split('?')[1]).get('questionIds');
    expect(printIds?.split(',').map(Number)).toEqual(expectedIds);

    fireEvent.click(screen.getByRole('button', { name: '선택 문항 다시 풀기' }));
    await waitFor(() => expect(retry).toHaveBeenCalledTimes(1));
    expect(retry.mock.calls[0]![0]).toEqual(expectedIds);
  }, 15_000);

  it('adopts resolve response, prevents duplicate resolve, and preserves unrelated selection', async () => {
    const rows = wrongAnswerContract.data.items;
    const list = vi.spyOn(cbtApi, 'listWrongAnswers').mockResolvedValue({ items: rows as never, nextCursor: null });
    const resolved = { ...rows[0], status: 'RESOLVED' as const, wrongCount: 9 };
    const resolveWrong = vi.spyOn(cbtApi, 'resolveWrongAnswer').mockResolvedValue(resolved as never);
    const { router } = renderAppAt('/cbt/wrong-answers', { session: 'authenticated' });
    await waitForRouterIdle(router);
    await waitFor(() => expect(list).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('checkbox', { name: /Choose the second answer/ }));
    const button = screen.getAllByRole('button', { name: '해결 처리' })[0]!;
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(resolveWrong).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('오답 횟수: 9')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: /Choose the second answer/ })).toBeChecked();
  });

  it('disables resolve immediately while its exact operation is in flight', async () => {
    vi.spyOn(cbtApi, 'listWrongAnswers').mockResolvedValue({ items: wrongAnswerContract.data.items as never, nextCursor: null });
    const pending = deferred<never>();
    vi.spyOn(cbtApi, 'resolveWrongAnswer').mockReturnValue(pending.promise);
    const { router } = renderAppAt('/cbt/wrong-answers', { session: 'authenticated' });
    await waitForRouterIdle(router);
    const button = (await screen.findAllByRole('button', { name: '해결 처리' }))[0]!;
    fireEvent.click(button);
    expect(button).toBeDisabled();
  });

  it('lets Account B resolve the same question while ignoring Account A late completion', async () => {
    let sessions = 0;
    testServer.use(http.get('*/api/v1/users/me', () => {
      sessions += 1;
      return HttpResponse.json({ success: true, data: { id: sessions === 1 ? 'wrong-a' : 'wrong-b', nickname: '사용자' } });
    }));
    vi.spyOn(cbtApi, 'listWrongAnswers').mockResolvedValue({ items: wrongAnswerContract.data.items as never, nextCursor: null });
    const lateA = deferred<never>();
    const resolvedB = { ...wrongAnswerContract.data.items[0], status: 'RESOLVED' as const, wrongCount: 7 };
    const resolveWrong = vi.spyOn(cbtApi, 'resolveWrongAnswer')
      .mockReturnValueOnce(lateA.promise)
      .mockResolvedValueOnce(resolvedB as never);
    const router = createMemoryRouter(appRoutes, { initialEntries: ['/cbt/wrong-answers'] });
    render(<AuthSessionProvider><RouterProvider router={router} /><IdentityControl /></AuthSessionProvider>);
    fireEvent.click((await screen.findAllByRole('button', { name: '해결 처리' }))[0]!);
    fireEvent.click(screen.getByRole('button', { name: '오답 계정 교체' }));
    await waitFor(() => expect(screen.getByTestId('wrong-owner')).toHaveTextContent('wrong-b'));
    fireEvent.click((await screen.findAllByRole('button', { name: '해결 처리' }))[0]!);
    await waitFor(() => expect(resolveWrong).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('오답 횟수: 7')).toBeVisible();
  });

  it('does not let an older resolve overwrite a newer same-owner first-page result', async () => {
    const rows = wrongAnswerContract.data.items;
    const newerActive = { ...rows[0], wrongCount: 11, status: 'ACTIVE' as const };
    const list = vi.spyOn(cbtApi, 'listWrongAnswers')
      .mockResolvedValueOnce({ items: rows as never, nextCursor: null })
      .mockResolvedValueOnce({ items: [newerActive] as never, nextCursor: null });
    const lateResolve = deferred<never>();
    const currentResolve = deferred<never>();
    const resolve = vi.spyOn(cbtApi, 'resolveWrongAnswer')
      .mockReturnValueOnce(lateResolve.promise)
      .mockReturnValueOnce(currentResolve.promise);
    const { router } = renderAppAt('/cbt/wrong-answers', { session: 'authenticated' });
    await waitForRouterIdle(router);

    fireEvent.click((await screen.findAllByRole('button', { name: '해결 처리' }))[0]!);
    fireEvent.change(screen.getByRole('combobox', { name: '오답 상태' }), { target: { value: 'ACTIVE' } });
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('오답 횟수: 11')).toBeVisible();
    const currentButton = screen.getByRole('button', { name: '해결 처리' });
    expect(currentButton).toBeEnabled();
    fireEvent.click(currentButton);
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(currentButton).toBeDisabled();

    lateResolve.resolve({ ...newerActive, wrongCount: 99, status: 'RESOLVED' } as never);
    await waitFor(() => expect(screen.getByRole('button', { name: '해결 처리' })).toBeDisabled());
    expect(screen.getByText('오답 횟수: 11')).toBeVisible();
    expect(screen.queryByText('오답 횟수: 99')).toBeNull();
    currentResolve.resolve({ ...newerActive, wrongCount: 22, status: 'RESOLVED' } as never);
    expect(await screen.findByText('오답 횟수: 22')).toBeVisible();
  });

  it('retries uncertain creation with the same key, then navigates once without guest storage', async () => {
    vi.spyOn(cbtApi, 'listWrongAnswers').mockResolvedValue({
      items: wrongAnswerContract.data.items as never,
      nextCursor: null,
    });
    const create = vi.spyOn(cbtApi, 'createWrongRetry')
      .mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'raw'))
      .mockResolvedValueOnce(wrongRetryContract.data);
    vi.spyOn(cbtApi, 'getAttempt').mockReturnValue(new Promise(() => undefined));
    const storageRead = vi.spyOn(Storage.prototype, 'getItem');
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem');
    const { router } = renderAppAt('/cbt/wrong-answers', { session: 'authenticated' });
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('checkbox', { name: /Choose the second answer/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Which option is correct/ }));
    const submit = screen.getByRole('button', { name: '선택 문항 다시 풀기' });
    fireEvent.click(submit);
    fireEvent.click(submit);
    const retry = await screen.findByRole('button', { name: '같은 요청으로 다시 시도' });
    const firstKey = create.mock.calls[0]![1];
    fireEvent.click(retry);
    fireEvent.click(await screen.findByRole('button', { name: '재응시 계속하기' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/61'));
    expect(create.mock.calls[0]![0]).toEqual([502, 501]);
    expect(create.mock.calls[1]![1]).toBe(firstKey);
    expect(document.body).not.toHaveTextContent('raw');
    expect(storageRead.mock.calls.flat()).not.toContain('mirror-view.cbt.attempt-secrets.v1');
    expect(storageWrite.mock.calls.flat()).not.toContain('mirror-view.cbt.attempt-secrets.v1');
  });

  it('uses a deliberate fresh key after idempotency conflict', async () => {
    vi.spyOn(cbtApi, 'listWrongAnswers').mockResolvedValue({ items: wrongAnswerContract.data.items as never, nextCursor: null });
    vi.spyOn(cbtApi, 'getAttempt').mockReturnValue(new Promise(() => undefined));
    const create = vi.spyOn(cbtApi, 'createWrongRetry')
      .mockRejectedValueOnce(new ApiError(409, 'CBT_IDEMPOTENCY_CONFLICT', 'raw'))
      .mockResolvedValueOnce(wrongRetryContract.data);
    const { router } = renderAppAt('/cbt/wrong-answers', { session: 'authenticated' });
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('checkbox', { name: /Which option is correct/ }));
    fireEvent.click(screen.getByRole('button', { name: '선택 문항 다시 풀기' }));
    const fresh = await screen.findByRole('button', { name: '새 요청 키로 다시 시도' });
    fireEvent.click(fresh);
    fireEvent.click(await screen.findByRole('button', { name: '재응시 계속하기' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/61'));
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]![1]).not.toBe(create.mock.calls[0]![1]);
  });

  it('installs retry single-flight before a reentrant transport callback', async () => {
    vi.spyOn(cbtApi, 'listWrongAnswers').mockResolvedValue({ items: wrongAnswerContract.data.items as never, nextCursor: null });
    const pending = deferred<never>();
    let reentered = false;
    let submit!: HTMLElement;
    const create = vi.spyOn(cbtApi, 'createWrongRetry').mockImplementation(() => {
      if (!reentered) {
        reentered = true;
        fireEvent.click(submit);
      }
      return pending.promise;
    });
    const { router } = renderAppAt('/cbt/wrong-answers', { session: 'authenticated' });
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('checkbox', { name: /Which option is correct/ }));
    submit = screen.getByRole('button', { name: '선택 문항 다시 풀기' });
    fireEvent.click(submit);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('renders retry counts for approval before deliberate one-time navigation', async () => {
    vi.spyOn(cbtApi, 'listWrongAnswers').mockResolvedValue({ items: wrongAnswerContract.data.items as never, nextCursor: null });
    vi.spyOn(cbtApi, 'createWrongRetry').mockResolvedValue(wrongRetryContract.data);
    vi.spyOn(cbtApi, 'getAttempt').mockReturnValue(new Promise(() => undefined));
    const { router } = renderAppAt('/cbt/wrong-answers', { session: 'authenticated' });
    await waitForRouterIdle(router);
    fireEvent.click(await screen.findByRole('checkbox', { name: /Which option is correct/ }));
    fireEvent.click(screen.getByRole('button', { name: '선택 문항 다시 풀기' }));
    expect(await screen.findByText('포함 1개, 제외 1개')).toBeVisible();
    expect(router.state.location.pathname).toBe('/cbt/wrong-answers');
    const continueButton = screen.getByRole('button', { name: '재응시 계속하기' });
    fireEvent.click(continueButton);
    fireEvent.click(continueButton);
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/61'));
  });

  it('ignores late retry success after selection changes and becomes recoverable', async () => {
    vi.spyOn(cbtApi, 'listWrongAnswers').mockResolvedValue({ items: wrongAnswerContract.data.items as never, nextCursor: null });
    const late = deferred<typeof wrongRetryContract.data>();
    const create = vi.spyOn(cbtApi, 'createWrongRetry').mockReturnValue(late.promise);
    const { router } = renderAppAt('/cbt/wrong-answers', { session: 'authenticated' });
    await waitForRouterIdle(router);
    const first = await screen.findByRole('checkbox', { name: /Which option is correct/ });
    const second = screen.getByRole('checkbox', { name: /Choose the second answer/ });
    fireEvent.click(first);
    fireEvent.click(second);
    fireEvent.click(screen.getByRole('button', { name: '선택 문항 다시 풀기' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    fireEvent.click(second);
    late.resolve(wrongRetryContract.data);
    await waitFor(() => expect(screen.getByRole('button', { name: '선택 문항 다시 풀기' })).toBeVisible());
    expect(router.state.location.pathname).toBe('/cbt/wrong-answers');
  });
});
