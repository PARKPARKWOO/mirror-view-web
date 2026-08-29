import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { appRoutes } from '../../../app/router';
import { AuthSessionProvider, useAuthSession } from '../../../app/session/AuthSession';
import * as authApi from '../../../app/session/authApi';
import { loginReturnStore } from '../../../app/session/loginReturnStore';
import { attemptHistoryContract } from '../../../test/fixtures/cbtFixtures';
import { renderAppAt, testServer, waitForRouterIdle } from '../../../test/render';
import { cbtApi } from '../api/cbtApi';
import { historyRenderKey } from './HistoryPage';

function IdentityControl() {
  const { refreshSession, user } = useAuthSession();
  return <><span data-testid="history-owner">{user?.id}</span><button type="button" onClick={() => void refreshSession()}>계정 교체</button></>;
}

describe('account attempt history', () => {
  it('changes the render snapshot synchronously for owner, mode, filter, and size inputs', () => {
    const loaded = historyRenderKey('owner-a', 'ALL', 'ALL', 20);
    expect(historyRenderKey('owner-b', 'ALL', 'ALL', 20)).not.toBe(loaded);
    expect(historyRenderKey('owner-a', 'EXAM', 'ALL', 20)).not.toBe(loaded);
    expect(historyRenderKey('owner-a', 'ALL', 'SUBMITTED', 20)).not.toBe(loaded);
    expect(historyRenderKey('owner-a', 'ALL', 'ALL', 50)).not.toBe(loaded);
  });
  it.each(['anonymous', 'checking'] as const)('%s renders no account request', async (session) => {
    const list = vi.spyOn(cbtApi, 'listMyAttempts');
    if (session === 'checking') {
      vi.spyOn(authApi, 'getCurrentSession').mockReturnValue(new Promise(() => undefined));
    }
    const navigateExternal = vi.fn();
    let router;
    if (session === 'anonymous') {
      testServer.use(http.get('*/api/v1/users/me', () => HttpResponse.json(
        { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
        { status: 401 },
      )));
      router = createMemoryRouter(appRoutes, { initialEntries: ['/cbt/history?mode=EXAM#recent'] });
      render(<AuthSessionProvider navigateExternal={navigateExternal}><RouterProvider router={router} /></AuthSessionProvider>);
    } else {
      ({ router } = renderAppAt('/cbt/history?mode=EXAM#recent'));
    }
    await waitForRouterIdle(router);

    if (session === 'anonymous') {
      expect(await screen.findByRole('heading', { name: '로그인이 필요합니다' })).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: '카카오로 로그인' }));
      expect(loginReturnStore.load()).toBe('/cbt/history?mode=EXAM#recent');
      expect(navigateExternal).toHaveBeenCalledTimes(1);
    } else {
      expect(await screen.findByRole('status')).toHaveTextContent('로그인 상태를 확인하고 있습니다.');
    }
    expect(list).not.toHaveBeenCalled();
  });

  it('renders copied ABANDONED nulls and sends exact filters and server cursor', async () => {
    const list = vi.spyOn(cbtApi, 'listMyAttempts')
      .mockResolvedValueOnce({ items: attemptHistoryContract.data.items as never, nextCursor: 'server-next' })
      .mockResolvedValueOnce({ items: [], nextCursor: null });
    const { router } = renderAppAt('/cbt/history', { session: 'authenticated' });
    await waitForRouterIdle(router);

    expect(await screen.findByRole('heading', { name: '응시 기록' })).toBeVisible();
    expect(within(screen.getByRole('list', { name: '응시 기록 목록' })).getByText('중단됨')).toBeVisible();
    expect(screen.getByText('제출 시각: 없음')).toBeVisible();
    expect(screen.getByText('점수: 없음')).toBeVisible();
    expect(screen.getByText('정답 수: 없음 / 2')).toBeVisible();
    expect(list.mock.calls[0]![0]).toEqual({ size: 20 });
    fireEvent.click(screen.getByRole('button', { name: '기록 더 보기' }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(list.mock.calls[1]![0]).toEqual({ cursor: 'server-next', size: 20 });
  });

  it('resets items and cursor when a filter changes', async () => {
    const list = vi.spyOn(cbtApi, 'listMyAttempts')
      .mockResolvedValueOnce({ items: attemptHistoryContract.data.items as never, nextCursor: 'old-next' })
      .mockResolvedValueOnce({ items: [], nextCursor: null });
    const { router } = renderAppAt('/cbt/history', { session: 'authenticated' });
    await waitForRouterIdle(router);
    expect(await screen.findByText('Contract Fixture Exam')).toBeVisible();

    fireEvent.change(screen.getByRole('combobox', { name: '응시 상태' }), {
      target: { value: 'SUBMITTED' },
    });
    expect(screen.queryByText('Contract Fixture Exam')).toBeNull();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(list.mock.calls[1]![0]).toEqual({ status: 'SUBMITTED', size: 20 });
  });

  it('renders safe labels for a WRONG_RETRY history row with nullable names', async () => {
    vi.spyOn(cbtApi, 'listMyAttempts').mockResolvedValue({
      items: [{
        ...attemptHistoryContract.data.items[0],
        sourceType: 'WRONG_RETRY',
        examName: null,
        paperTitle: null,
      }] as never,
      nextCursor: null,
    });
    const { router } = renderAppAt('/cbt/history', { session: 'authenticated' });
    await waitForRouterIdle(router);
    expect(await screen.findByRole('heading', { name: '오답 재응시' })).toBeVisible();
    expect(screen.getByText('선택한 오답 문항')).toBeVisible();
  });

  it('masks settled Account A rows and loads Account B exactly once', async () => {
    let sessions = 0;
    testServer.use(http.get('*/api/v1/users/me', () => {
      sessions += 1;
      return HttpResponse.json({ success: true, data: { id: sessions === 1 ? 'history-a' : 'history-b', nickname: '사용자' } });
    }));
    const row = attemptHistoryContract.data.items[0];
    const list = vi.spyOn(cbtApi, 'listMyAttempts')
      .mockResolvedValueOnce({ items: [{ ...row, examName: 'Account A exam' }] as never, nextCursor: null })
      .mockResolvedValueOnce({ items: [{ ...row, examName: 'Account B exam' }] as never, nextCursor: null });
    const router = createMemoryRouter(appRoutes, { initialEntries: ['/cbt/history'] });
    render(<AuthSessionProvider><RouterProvider router={router} /><IdentityControl /></AuthSessionProvider>);
    expect(await screen.findByText('Account A exam')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '계정 교체' }));
    await waitFor(() => expect(screen.getByTestId('history-owner')).toHaveTextContent('history-b'));
    expect(screen.queryByText('Account A exam')).toBeNull();
    expect(await screen.findByText('Account B exam')).toBeVisible();
    expect(list).toHaveBeenCalledTimes(2);
  });
});
