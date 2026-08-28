import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HttpResponse, delay, http } from 'msw';
import { StrictMode, useState } from 'react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../api/apiError';
import { httpRequest } from '../api/httpClient';
import { platformAuthContract } from '../config/platformAuthContract';
import { appRoutes } from '../router';
import { AuthSessionProvider, useAuthSession } from './AuthSession';
import { LoginPage } from './LoginPage';
import { RequireUser } from './RequireUser';
import {
  LOGIN_RETURN_STORAGE_KEY,
  loginReturnStore,
  sanitizeInternalReturnPath,
} from './loginReturnStore';
import { renderAppAt, testServer as server, waitForRouterIdle } from '../../test/render';

const API_BASE_URL = 'http://localhost:10000';
const AUTH_BASE_URL = 'http://localhost:8081';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  vi.restoreAllMocks();
});

function SessionProbe() {
  const session = useAuthSession();

  return (
    <div>
      <span data-testid="session-status">{session.status}</span>
      <span data-testid="session-user">{session.user?.displayName ?? 'none'}</span>
    </div>
  );
}

function ProtectedRequestButton({ authMode }: { authMode: 'OPTIONAL' | 'REQUIRED' }) {
  const [completed, setCompleted] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          void httpRequest({ method: 'GET', url: '/api/v1/private', authMode })
            .catch(() => undefined)
            .finally(() => setCompleted(true));
        }}
      >
        보호 요청
      </button>
      <span data-testid="protected-request-status">{completed ? '요청 완료' : '요청 전'}</span>
    </>
  );
}

function LogoutButton() {
  const { logout } = useAuthSession();
  const [result, setResult] = useState('로그아웃 전');

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setResult('로그아웃 중');
          void logout().then(
            () => setResult('로그아웃 성공'),
            (error: unknown) => {
              setResult(
                error instanceof ApiError
                  ? `로그아웃 실패:${error.status}:${error.code}`
                  : '로그아웃 실패:unknown',
              );
            },
          );
        }}
      >
        로그아웃
      </button>
      <span data-testid="logout-result">{result}</span>
    </>
  );
}

function RefreshButton() {
  const { refreshSession } = useAuthSession();
  const [completed, setCompleted] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => void refreshSession().finally(() => setCompleted(true))}
      >
        세션 새로고침
      </button>
      <span data-testid="refresh-status">{completed ? '새로고침 완료' : '새로고침 전'}</span>
    </>
  );
}

describe('AuthSessionProvider', () => {
  it('renders children while the initial cookie-session check is still pending', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, async () => {
        await delay(80);
        return HttpResponse.json({
          success: true,
          data: { id: 'user-1', nickname: '민수' },
        });
      }),
    );

    render(
      <AuthSessionProvider>
        <p>공개 콘텐츠</p>
        <SessionProbe />
      </AuthSessionProvider>,
    );

    expect(screen.getByText('공개 콘텐츠')).toBeInTheDocument();
    expect(screen.getByTestId('session-status')).toHaveTextContent('checking');

    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('authenticated'));
  });

  it('maps a single /users/me 401 to anonymous without token storage or direct reissue', async () => {
    let meRequests = 0;
    let reissueRequests = 0;
    const storageRead = vi.spyOn(Storage.prototype, 'getItem');

    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () => {
        meRequests += 1;
        return HttpResponse.json(
          { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
          { status: 401 },
        );
      }),
      http.all('*/api/v1/auth/token/reissue', () => {
        reissueRequests += 1;
        return HttpResponse.json({ success: true, data: null });
      }),
    );

    render(
      <AuthSessionProvider>
        <SessionProbe />
      </AuthSessionProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('anonymous'));
    expect(screen.getByTestId('session-user')).toHaveTextContent('none');
    expect(meRequests).toBe(1);
    expect(reissueRequests).toBe(0);
    expect(storageRead).not.toHaveBeenCalledWith('accessToken');
    expect(storageRead).not.toHaveBeenCalledWith('refreshToken');
  });

  it('does not duplicate the initial /users/me request during StrictMode effect replay', async () => {
    let meRequests = 0;

    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () => {
        meRequests += 1;
        return HttpResponse.json(
          { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
          { status: 401 },
        );
      }),
    );

    render(
      <StrictMode>
        <AuthSessionProvider>
          <SessionProbe />
        </AuthSessionProvider>
      </StrictMode>,
    );

    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('anonymous'));
    expect(meRequests).toBe(1);
  });

  it('maps a valid cookie session to the typed user view', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () =>
        HttpResponse.json({
          success: true,
          data: { id: 'user-7', nickname: '하늘', email: 'ignored@example.com' },
        }),
      ),
    );

    render(
      <AuthSessionProvider>
        <SessionProbe />
      </AuthSessionProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('authenticated'));
    expect(screen.getByTestId('session-user')).toHaveTextContent('하늘');
  });

  it('moves an authenticated session to anonymous after a REQUIRED 401', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () =>
        HttpResponse.json({ success: true, data: { id: 'user-1', nickname: '민수' } }),
      ),
      http.get(`${API_BASE_URL}/api/v1/private`, () =>
        HttpResponse.json(
          { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
          { status: 401 },
        ),
      ),
    );

    render(
      <AuthSessionProvider>
        <SessionProbe />
        <ProtectedRequestButton authMode="REQUIRED" />
      </AuthSessionProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('authenticated'));
    fireEvent.click(screen.getByRole('button', { name: '보호 요청' }));
    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('anonymous'));
  });

  it('does not let an older /users/me success overwrite a later REQUIRED 401', async () => {
    let releaseMe = () => undefined;
    let markMeStarted = () => undefined;
    const meGate = new Promise<void>((resolve) => {
      releaseMe = resolve;
    });
    const meStarted = new Promise<void>((resolve) => {
      markMeStarted = resolve;
    });
    let meRequests = 0;

    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, async () => {
        meRequests += 1;

        if (meRequests === 1) {
          return HttpResponse.json({
            success: true,
            data: { id: 'current-user', nickname: '현재' },
          });
        }

        markMeStarted();
        await meGate;
        return HttpResponse.json({ success: true, data: { id: 'stale-user', nickname: '과거' } });
      }),
      http.get(`${API_BASE_URL}/api/v1/private`, () =>
        HttpResponse.json(
          { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
          { status: 401 },
        ),
      ),
    );

    render(
      <AuthSessionProvider>
        <SessionProbe />
        <RefreshButton />
        <ProtectedRequestButton authMode="REQUIRED" />
      </AuthSessionProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('authenticated'));
    fireEvent.click(screen.getByRole('button', { name: '세션 새로고침' }));
    await meStarted;
    fireEvent.click(screen.getByRole('button', { name: '보호 요청' }));
    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('anonymous'));

    releaseMe();
    await waitFor(() =>
      expect(screen.getByTestId('refresh-status')).toHaveTextContent('새로고침 완료'),
    );

    expect(screen.getByTestId('session-status')).toHaveTextContent('anonymous');
    expect(screen.getByTestId('session-user')).toHaveTextContent('none');
  });

  it('preserves an authenticated session after an OPTIONAL guest-token 403', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () =>
        HttpResponse.json({ success: true, data: { id: 'user-1', nickname: '민수' } }),
      ),
      http.get(`${API_BASE_URL}/api/v1/private`, () =>
        delay(40).then(() =>
          HttpResponse.json(
            {
              success: false,
              code: 'ATTEMPT_TOKEN_INVALID',
              message: '응시 토큰이 올바르지 않습니다.',
            },
            { status: 403 },
          ),
        ),
      ),
    );

    render(
      <AuthSessionProvider>
        <SessionProbe />
        <ProtectedRequestButton authMode="OPTIONAL" />
      </AuthSessionProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('authenticated'));
    fireEvent.click(screen.getByRole('button', { name: '보호 요청' }));

    await waitFor(() =>
      expect(screen.getByTestId('protected-request-status')).toHaveTextContent('요청 완료'),
    );
    expect(screen.getByTestId('session-status')).toHaveTextContent('authenticated');
  });

  it('revokes through the exact Gateway contract path with cookie CSRF and no capability headers', async () => {
    document.cookie = 'XSRF-TOKEN=logout-csrf; Path=/';
    document.cookie = 'legacy-xsrf=must-not-be-used; Path=/';
    let capturedRequest: Request | undefined;
    let gatewayRequests = 0;
    let authRequests = 0;

    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () =>
        HttpResponse.json({ success: true, data: { id: 'user-1', nickname: '민수' } }),
      ),
      http.post(`${API_BASE_URL}${platformAuthContract.logoutPath}`, ({ request }) => {
        gatewayRequests += 1;
        capturedRequest = request;
        return HttpResponse.json({ success: true, data: null });
      }),
      http.post(`${AUTH_BASE_URL}${platformAuthContract.logoutPath}`, () => {
        authRequests += 1;
        return HttpResponse.json({ success: true, data: null });
      }),
    );

    render(
      <AuthSessionProvider>
        <SessionProbe />
        <LogoutButton />
      </AuthSessionProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('authenticated'));
    fireEvent.click(screen.getByRole('button', { name: '로그아웃' }));

    await waitFor(() => expect(screen.getByTestId('logout-result')).toHaveTextContent('로그아웃 성공'));
    expect(screen.getByTestId('session-status')).toHaveTextContent('anonymous');
    expect(gatewayRequests).toBe(1);
    expect(authRequests).toBe(0);
    expect(new URL(capturedRequest?.url ?? '').pathname).toBe(platformAuthContract.logoutPath);
    expect(capturedRequest?.credentials).toBe('include');
    expect(capturedRequest?.headers.get(platformAuthContract.csrfHeaderName)).toBe('logout-csrf');
    expect(capturedRequest?.headers.get('Authorization')).toBeNull();
    expect(capturedRequest?.headers.get('X-CBT-Attempt-Token')).toBeNull();
    expect(capturedRequest?.headers.get('X-CBT-Printable-Token')).toBeNull();
    expect(capturedRequest?.headers.get('Idempotency-Key')).toBeNull();
  });

  it('keeps the UI anonymous but rejects logout when the Gateway revoke fails', async () => {
    let gatewayRequests = 0;
    let authRequests = 0;

    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () =>
        HttpResponse.json({ success: true, data: { id: 'user-1', nickname: '민수' } }),
      ),
      http.post(`${API_BASE_URL}${platformAuthContract.logoutPath}`, () => {
        gatewayRequests += 1;
        return HttpResponse.json(
          { success: false, code: 'AUTH_REVOKE_FAILED', message: '세션 해제에 실패했습니다.' },
          { status: 503 },
        );
      }),
      http.post(`${AUTH_BASE_URL}${platformAuthContract.logoutPath}`, () => {
        authRequests += 1;
        return HttpResponse.json({ success: true, data: null });
      }),
    );

    render(
      <AuthSessionProvider>
        <SessionProbe />
        <LogoutButton />
      </AuthSessionProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('authenticated'));
    fireEvent.click(screen.getByRole('button', { name: '로그아웃' }));

    await waitFor(() =>
      expect(screen.getByTestId('logout-result')).toHaveTextContent(
        '로그아웃 실패:503:AUTH_REVOKE_FAILED',
      ),
    );
    expect(screen.getByTestId('session-status')).toHaveTextContent('anonymous');
    expect(gatewayRequests).toBe(1);
    expect(authRequests).toBe(0);
  });

  it('does not let a pending manual refresh restore a session after logout', async () => {
    let releaseMe = () => undefined;
    let markMeStarted = () => undefined;
    const meGate = new Promise<void>((resolve) => {
      releaseMe = resolve;
    });
    const meStarted = new Promise<void>((resolve) => {
      markMeStarted = resolve;
    });
    let meRequests = 0;

    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, async () => {
        meRequests += 1;

        if (meRequests === 1) {
          return HttpResponse.json({
            success: true,
            data: { id: 'user-1', nickname: '현재' },
          });
        }

        markMeStarted();
        await meGate;
        return HttpResponse.json({ success: true, data: { id: 'stale-user', nickname: '과거' } });
      }),
      http.post(`${API_BASE_URL}${platformAuthContract.logoutPath}`, () =>
        HttpResponse.json({ success: true, data: null }),
      ),
    );

    render(
      <AuthSessionProvider>
        <SessionProbe />
        <RefreshButton />
        <LogoutButton />
      </AuthSessionProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('authenticated'));
    fireEvent.click(screen.getByRole('button', { name: '세션 새로고침' }));
    await meStarted;
    fireEvent.click(screen.getByRole('button', { name: '로그아웃' }));
    await waitFor(() => expect(screen.getByTestId('session-status')).toHaveTextContent('anonymous'));

    releaseMe();
    await waitFor(() =>
      expect(screen.getByTestId('refresh-status')).toHaveTextContent('새로고침 완료'),
    );

    expect(screen.getByTestId('session-status')).toHaveTextContent('anonymous');
    expect(screen.getByTestId('session-user')).toHaveTextContent('none');
  });
});

describe('Kakao login boundary', () => {
  it('renderAppAt supplies a deterministic anonymous /users/me fixture by default', async () => {
    renderAppAt('/login');

    expect(await screen.findByRole('heading', { name: '로그인' })).toBeVisible();
  });

  it('accepts only sanitized same-origin return paths', () => {
    expect(sanitizeInternalReturnPath('/cbt/history?mode=EXAM#latest')).toBe(
      '/cbt/history?mode=EXAM#latest',
    );
    expect(sanitizeInternalReturnPath('//evil.example/steal')).toBe('/cbt');
    expect(sanitizeInternalReturnPath('/\\evil.example/steal')).toBe('/cbt');
    expect(sanitizeInternalReturnPath('/%2e%2e//evil.example/steal')).toBe('/cbt');
    expect(sanitizeInternalReturnPath('https://evil.example/steal')).toBe('/cbt');
  });

  it('RequireUser keeps the safe route, then starts only the Kakao authorization flow', async () => {
    const navigateExternal = vi.fn();
    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () =>
        HttpResponse.json(
          { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
          { status: 401 },
        ),
      ),
    );

    render(
      <MemoryRouter initialEntries={['/cbt/history?mode=EXAM']}>
        <AuthSessionProvider navigateExternal={navigateExternal}>
          <RequireUser>
            <p>내 학습 기록</p>
          </RequireUser>
        </AuthSessionProvider>
      </MemoryRouter>,
    );

    expect(screen.queryByText('내 학습 기록')).not.toBeInTheDocument();
    await screen.findByRole('button', { name: '카카오로 로그인' });
    fireEvent.click(screen.getByRole('button', { name: '카카오로 로그인' }));

    expect(window.sessionStorage.getItem(LOGIN_RETURN_STORAGE_KEY)).toBe(
      '/cbt/history?mode=EXAM',
    );
    expect(navigateExternal).toHaveBeenCalledWith(
      `${AUTH_BASE_URL}/oauth2/authorization/4`,
    );
    expect(screen.queryByText(/네이버/i)).not.toBeInTheDocument();
  });

  it('RequireUser blocks protected content while checking and renders it after authentication', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, async () => {
        await delay(60);
        return HttpResponse.json({
          success: true,
          data: { id: 'user-2', nickname: '인증 사용자' },
        });
      }),
    );

    render(
      <MemoryRouter initialEntries={['/cbt/history']}>
        <AuthSessionProvider>
          <RequireUser>
            <p>보호된 학습 기록</p>
          </RequireUser>
        </AuthSessionProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('로그인 상태를 확인하고 있습니다.');
    expect(screen.queryByText('보호된 학습 기록')).not.toBeInTheDocument();
    expect(await screen.findByText('보호된 학습 기록')).toBeVisible();
  });

  it('stores the safe fallback instead of an attacker-controlled return target', () => {
    loginReturnStore.save('//evil.example/steal');

    expect(window.sessionStorage.getItem(LOGIN_RETURN_STORAGE_KEY)).toBe('/cbt');
    expect(loginReturnStore.consume()).toBe('/cbt');
    expect(window.sessionStorage.getItem(LOGIN_RETURN_STORAGE_KEY)).toBeNull();
  });

  it('LoginPage offers Kakao only and restores a safe callback destination', async () => {
    const navigateExternal = vi.fn();
    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () =>
        HttpResponse.json(
          { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
          { status: 401 },
        ),
      ),
    );

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthSessionProvider navigateExternal={navigateExternal}>
          <LoginPage />
        </AuthSessionProvider>
      </MemoryRouter>,
    );

    await screen.findByRole('button', { name: '카카오로 계속하기' });
    fireEvent.click(screen.getByRole('button', { name: '카카오로 계속하기' }));
    expect(navigateExternal).toHaveBeenCalledWith(
      `${AUTH_BASE_URL}/oauth2/authorization/4`,
    );
    expect(screen.queryByText(/네이버/i)).not.toBeInTheDocument();

    cleanup();
    loginReturnStore.save('/cbt/history?mode=EXAM');
    const { router } = renderAppAt('/login/callback', { session: 'authenticated' });
    await waitForRouterIdle(router);
    await waitFor(() =>
      expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(
        '/cbt/history?mode=EXAM',
      ),
    );
    expect(window.sessionStorage.getItem(LOGIN_RETURN_STORAGE_KEY)).toBeNull();
  });

  it('restores the callback destination after an actual /users/me cookie-session check', async () => {
    let meRequests = 0;
    loginReturnStore.save('/cbt/history?mode=PRACTICE');
    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () => {
        meRequests += 1;
        return HttpResponse.json({ success: true, data: { id: 'user-9', nickname: '나래' } });
      }),
    );
    const router = createMemoryRouter(appRoutes, { initialEntries: ['/login/callback'] });

    render(
      <AuthSessionProvider>
        <RouterProvider router={router} />
      </AuthSessionProvider>,
    );

    await waitForRouterIdle(router);
    await waitFor(() =>
      expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(
        '/cbt/history?mode=PRACTICE',
      ),
    );
    expect(meRequests).toBe(1);
  });

  it('restores the same callback destination during StrictMode effect replay', async () => {
    loginReturnStore.save('/cbt/history?mode=EXAM');
    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () =>
        HttpResponse.json({
          success: true,
          data: { id: 'strict-user', nickname: '엄격 사용자' },
        }),
      ),
    );
    const router = createMemoryRouter(appRoutes, { initialEntries: ['/login/callback'] });

    render(
      <StrictMode>
        <AuthSessionProvider>
          <RouterProvider router={router} />
        </AuthSessionProvider>
      </StrictMode>,
    );

    await waitForRouterIdle(router);
    await waitFor(() =>
      expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(
        '/cbt/history?mode=EXAM',
      ),
    );
  });

  it('restores the same already-authenticated login destination during StrictMode render replay', async () => {
    loginReturnStore.save('/cbt/wrong-answers?filter=open');
    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () =>
        HttpResponse.json({
          success: true,
          data: { id: 'strict-user', nickname: '엄격 사용자' },
        }),
      ),
    );
    const router = createMemoryRouter(appRoutes, { initialEntries: ['/login'] });

    render(
      <StrictMode>
        <AuthSessionProvider>
          <RouterProvider router={router} />
        </AuthSessionProvider>
      </StrictMode>,
    );

    await waitForRouterIdle(router);
    await waitFor(() =>
      expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(
        '/cbt/wrong-answers?filter=open',
      ),
    );
  });
});
