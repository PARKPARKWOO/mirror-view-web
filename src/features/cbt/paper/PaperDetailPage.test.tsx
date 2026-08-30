import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import {
  createMemoryRouter,
  RouterProvider,
  type DataRouter as Router,
} from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../app/api/apiError';
import { getOrCreateIdempotencyKey } from '../../../app/api/idempotency';
import { appRoutes } from '../../../app/router';
import { AuthSessionProvider } from '../../../app/session/AuthSession';
import {
  catalogPaperDetailContract,
  guestAttemptCreateContract,
} from '../../../test/fixtures/cbtFixtures';
import { server } from '../../../test/msw/server';
import { cbtApi } from '../api/cbtApi';
import { parseAttemptCreated, parsePaperDetail } from '../api/contracts';
import { guestSecretStore } from '../session/guestSecretStore';
import { StartAttemptForm, type StartAttemptRequest } from './StartAttemptForm';

const API_BASE_URL = 'http://localhost:10000';
const IDEMPOTENCY_STORAGE_KEY = 'mirror-view.cbt.idempotency.v1';
const FIRST_UUID = '11111111-1111-4111-8111-111111111111';
const SECOND_UUID = '22222222-2222-4222-8222-222222222222';
const GUEST_TOKEN = guestAttemptCreateContract.data.guestToken;

const paperFixture = parsePaperDetail(catalogPaperDetailContract.data);
const guestAttemptFixture = parseAttemptCreated(guestAttemptCreateContract.data);
const accountAttemptFixture = {
  ...guestAttemptFixture,
  expiresAt: null,
  guestToken: null,
};

type SessionFixture = 'anonymous' | 'authenticated';

interface RenderStartOptions {
  paperId?: number;
  practiceAvailable?: boolean;
  examAvailable?: boolean;
  onStart?: (request: StartAttemptRequest) => void;
}

function installSessionFixture(session: SessionFixture): void {
  server.use(
    http.get(`${API_BASE_URL}/api/v1/users/me`, () => {
      if (session === 'anonymous') {
        return HttpResponse.json(
          { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
          { status: 401 },
        );
      }

      return HttpResponse.json({
        success: true,
        data: { id: 'test-user', nickname: '테스트 사용자' },
      });
    }),
  );
}

function renderAppAt(path: string, options: { session?: SessionFixture } = {}) {
  installSessionFixture(options.session ?? 'anonymous');
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });

  return {
    router,
    ...render(
      <AuthSessionProvider>
        <RouterProvider router={router} />
      </AuthSessionProvider>,
    ),
  };
}

async function waitForRouterIdle(router: Router): Promise<void> {
  await act(async () => {
    if (router.state.initialized && router.state.navigation.state === 'idle') {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      let unsubscribe = () => undefined;
      const timeout = window.setTimeout(() => {
        unsubscribe();
        reject(new Error('Router did not become initialized and idle'));
      }, 5_000);

      unsubscribe = router.subscribe((state) => {
        if (state.initialized && state.navigation.state === 'idle') {
          window.clearTimeout(timeout);
          unsubscribe();
          resolve();
        }
      });
    });
  });
}

function renderStartAttemptForm(
  options: RenderStartOptions = {},
  session: SessionFixture = 'anonymous',
) {
  installSessionFixture(session);
  const onStart = options.onStart ?? vi.fn();
  const router = createMemoryRouter(
    [
      {
        path: '/start',
        element: (
          <>
            <a href="/help">도움말</a>
            <StartAttemptForm
              paperId={options.paperId ?? 101}
              practiceAvailable={options.practiceAvailable ?? true}
              examAvailable={options.examAvailable ?? true}
              onStart={onStart}
            />
          </>
        ),
      },
      {
        path: '/cbt/attempts/:attemptId',
        element: <p>풀이 화면</p>,
      },
      {
        path: '/other',
        element: <p>다른 화면</p>,
      },
    ],
    { initialEntries: ['/start'] },
  );

  return {
    onStart,
    router,
    ...render(
      <AuthSessionProvider>
        <RouterProvider router={router} />
      </AuthSessionProvider>,
    ),
  };
}

async function waitForStartReady(): Promise<HTMLButtonElement> {
  const button = await screen.findByRole('button', { name: '선택한 모드로 시작' });
  await waitFor(() => expect(button).toBeEnabled());
  return button;
}

function submitSelectedMode(): void {
  fireEvent.submit(screen.getByRole('form', { name: '풀이 모드 선택' }));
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

function spyOnConsole() {
  return [
    vi.spyOn(console, 'error').mockImplementation(() => undefined),
    vi.spyOn(console, 'log').mockImplementation(() => undefined),
    vi.spyOn(console, 'warn').mockImplementation(() => undefined),
    vi.spyOn(console, 'info').mockImplementation(() => undefined),
    vi.spyOn(console, 'debug').mockImplementation(() => undefined),
    vi.spyOn(console, 'trace').mockImplementation(() => undefined),
  ];
}

function expectSecretAbsentFromConsole(
  spies: ReturnType<typeof spyOnConsole>,
  secret: string,
): void {
  const output = spies.flatMap((spy) => spy.mock.calls).flat().join(' ');
  expect(output).not.toContain(secret);
}

beforeEach(() => {
  window.sessionStorage.clear();
  document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('public paper detail', () => {
  it.each(['0', '1.5', '01', '9007199254740992'])(
    'rejects invalid paper id %s locally with zero HTTP calls',
    async (rawPaperId) => {
      const getPaper = vi.spyOn(cbtApi, 'getPaper');

      renderAppAt(`/cbt/papers/${rawPaperId}`);

      expect(await screen.findByRole('alert')).toHaveTextContent('잘못된 시험지 주소입니다.');
      expect(getPaper).not.toHaveBeenCalled();
    },
  );

  it('loads the lazy public route and renders every detail from the API fixture', async () => {
    const getPaper = vi.spyOn(cbtApi, 'getPaper').mockResolvedValue(paperFixture);

    const { router } = renderAppAt('/cbt/papers/41');
    await waitForRouterIdle(router);

    expect(await screen.findByRole('heading', { name: 'WRITTEN' })).toBeVisible();
    expect(getPaper).toHaveBeenCalledTimes(1);
    expect(getPaper.mock.calls[0]?.[0]).toBe(41);
    expect(screen.getByText('41')).toBeVisible();
    expect(screen.getByText('example-cert')).toBeVisible();
    expect(screen.getByText('2026')).toBeVisible();
    expect(screen.getByText('2026-05-17')).toBeVisible();
    expect(screen.getByText('120')).toBeVisible();
    expect(screen.getAllByText('1')).toHaveLength(3);
    expect(screen.getByText('Core')).toBeVisible();
    expect(screen.getByText('Example Authority archive')).toBeVisible();
    expect(screen.getByRole('radio', { name: '연습 모드' })).toBeEnabled();
    expect(screen.getByRole('radio', { name: '시험 모드' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /인쇄/ })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('printAllowed');
  });

  it('opens the FULL_PAPER builder through one exact same-origin route without a catalog permission hint', async () => {
    vi.spyOn(cbtApi, 'getPaper').mockResolvedValue(paperFixture);
    const { router } = renderAppAt('/cbt/papers/41');
    await waitForRouterIdle(router);

    const entry = within(await screen.findByRole('main')).getByRole('link', {
      name: '인쇄 구성',
    });
    expect(entry).toHaveAttribute(
      'href',
      '/cbt/print-builder?type=FULL_PAPER&paperId=41',
    );
    expect(entry).not.toHaveAttribute('target');
    expect(entry.getAttribute('href')).not.toMatch(/^(?:https?:)?\/\//);
    expect(document.body.textContent).not.toContain('printAllowed');

    fireEvent.click(entry);
    await waitForRouterIdle(router);
    expect(router.state.location.pathname).toBe('/cbt/print-builder');
    expect(router.state.location.search).toBe('?type=FULL_PAPER&paperId=41');
    expect(await screen.findByRole('heading', { name: '인쇄 구성' })).toBeVisible();
  });

  it('keeps the public page independent from login before the user starts', async () => {
    vi.spyOn(cbtApi, 'getPaper').mockResolvedValue(paperFixture);
    const createAttempt = vi.spyOn(cbtApi, 'createAttempt');

    renderAppAt('/cbt/papers/41', { session: 'anonymous' });

    expect(await waitForStartReady()).toBeEnabled();
    expect(screen.queryByText('로그인이 필요합니다.')).not.toBeInTheDocument();
    expect(createAttempt).not.toHaveBeenCalled();
  });
});

describe('StartAttemptForm modes', () => {
  it.each([
    {
      practiceAvailable: true,
      examAvailable: false,
      visible: ['연습 모드'],
      hidden: '시험 모드',
      mode: 'PRACTICE' as const,
    },
    {
      practiceAvailable: false,
      examAvailable: true,
      visible: ['시험 모드'],
      hidden: '연습 모드',
      mode: 'EXAM' as const,
    },
  ])('exposes only server-enabled modes and emits only paperId and mode', async (testCase) => {
    const createAttempt = vi
      .spyOn(cbtApi, 'createAttempt')
      .mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'transport unavailable'));
    const { onStart } = renderStartAttemptForm(
      {
        paperId: 987,
        practiceAvailable: testCase.practiceAvailable,
        examAvailable: testCase.examAvailable,
      },
      'anonymous',
    );

    await waitForStartReady();
    for (const label of testCase.visible) {
      expect(screen.getByRole('radio', { name: label })).toBeEnabled();
    }
    expect(screen.queryByRole('radio', { name: testCase.hidden })).not.toBeInTheDocument();

    submitSelectedMode();

    await waitFor(() =>
      expect(onStart).toHaveBeenCalledWith({ paperId: 987, mode: testCase.mode }),
    );
    expect(Object.keys(onStart.mock.calls[0]?.[0] ?? {}).sort()).toEqual(['mode', 'paperId']);
    expect(createAttempt).toHaveBeenCalledWith(
      { paperId: 987, mode: testCase.mode, clientPlatform: 'WEB' },
      expect.any(String),
    );
    expect(screen.queryByText('로그인이 필요합니다.')).not.toBeInTheDocument();
  });

  it('renders both modes as a keyboard-accessible radio group when both flags are true', async () => {
    renderStartAttemptForm();

    await waitForStartReady();
    const group = screen.getByRole('group', { name: '풀이 모드' });
    expect(within(group).getAllByRole('radio')).toHaveLength(2);
    expect(screen.getByRole('button', { name: '선택한 모드로 시작' })).toHaveAttribute(
      'type',
      'submit',
    );
  });
});

describe('safe attempt creation', () => {
  it('sends the exact guest body and approved headers, stores before navigation, and exposes no secret', async () => {
    document.cookie = 'XSRF-TOKEN=csrf-value-123; Path=/';
    vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce(FIRST_UUID)
      .mockReturnValueOnce(SECOND_UUID);
    const consoleSpies = spyOnConsole();
    const realPutAttempt = guestSecretStore.putAttempt;
    const order: string[] = [];
    vi.spyOn(guestSecretStore, 'putAttempt').mockImplementation((...args) => {
      order.push('store');
      realPutAttempt(...args);
    });
    let capturedBody: unknown;
    let capturedRequest: Request | undefined;
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/attempts`, async ({ request }) => {
        capturedRequest = request;
        capturedBody = await request.json();
        return HttpResponse.json(guestAttemptCreateContract);
      }),
    );
    const { router } = renderStartAttemptForm({ paperId: 101 }, 'anonymous');
    let operationAtNavigation = '';
    const unsubscribe = router.subscribe((state) => {
      if (state.location.pathname === '/cbt/attempts/41' && !order.includes('navigate')) {
        operationAtNavigation = window.sessionStorage.getItem(IDEMPOTENCY_STORAGE_KEY) ?? '';
        order.push('navigate');
      }
    });

    await waitForStartReady();
    submitSelectedMode();

    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41'));
    unsubscribe();
    expect(capturedBody).toEqual({ paperId: 101, mode: 'PRACTICE', clientPlatform: 'WEB' });
    expect(Object.keys((capturedBody ?? {}) as object).sort()).toEqual([
      'clientPlatform',
      'mode',
      'paperId',
    ]);
    expect(capturedBody).not.toHaveProperty('sourceType');
    const securityHeaders = [...(capturedRequest?.headers.entries() ?? [])]
      .filter(([name]) =>
        [
          'authorization',
          'idempotency-key',
          'x-cbt-attempt-token',
          'x-cbt-installation-id',
          'x-cbt-printable-token',
          'x-xsrf-token',
        ].includes(name.toLowerCase()),
      )
      .sort(([left], [right]) => left.localeCompare(right));
    expect(securityHeaders).toEqual([
      ['idempotency-key', FIRST_UUID],
      ['x-xsrf-token', 'csrf-value-123'],
    ]);
    expect(capturedRequest?.url).not.toContain(GUEST_TOKEN);
    expect(order).toEqual(['store', 'navigate']);
    expect(operationAtNavigation).toContain(FIRST_UUID);
    expect(guestSecretStore.getAttempt(41)).toEqual({
      token: GUEST_TOKEN,
      expiresAt: guestAttemptFixture.expiresAt,
    });
    expect(document.body.textContent).not.toContain(GUEST_TOKEN);
    expectSecretAbsentFromConsole(consoleSpies, GUEST_TOKEN);
    expect(getOrCreateIdempotencyKey('attempt:create:101:PRACTICE')).toBe(SECOND_UUID);
  });

  it('keeps one UUID across a lost response and explicit retry', async () => {
    vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce(FIRST_UUID)
      .mockReturnValueOnce(SECOND_UUID);
    const createAttempt = vi
      .spyOn(cbtApi, 'createAttempt')
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'server-only detail'))
      .mockResolvedValueOnce(guestAttemptFixture);
    const { router } = renderStartAttemptForm({}, 'anonymous');

    await waitForStartReady();
    submitSelectedMode();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '같은 요청을 다시 시도해 주세요.',
    );
    fireEvent.click(screen.getByRole('button', { name: '같은 요청 다시 시도' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41'));
    expect(createAttempt).toHaveBeenCalledTimes(2);
    expect(createAttempt.mock.calls[0]?.[1]).toBe(FIRST_UUID);
    expect(createAttempt.mock.calls[1]?.[1]).toBe(FIRST_UUID);
    expect(globalThis.crypto.randomUUID).toHaveBeenCalledTimes(1);
  });

  it('does not double-submit while the first create request is pending', async () => {
    const pending = createDeferred<typeof guestAttemptFixture>();
    const createAttempt = vi.spyOn(cbtApi, 'createAttempt').mockReturnValue(pending.promise);
    const { router } = renderStartAttemptForm({}, 'anonymous');

    await waitForStartReady();
    submitSelectedMode();
    submitSelectedMode();

    expect(createAttempt).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '풀이를 시작하는 중' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: '연습 모드' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: '시험 모드' })).toBeDisabled();
    expect(screen.getByRole('link', { name: '도움말' })).not.toHaveAttribute('aria-disabled', 'true');

    pending.resolve(guestAttemptFixture);
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41'));
  });

  it('preserves the UUID and blocks navigation when durable guest storage fails', async () => {
    vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce(FIRST_UUID)
      .mockReturnValueOnce(SECOND_UUID);
    const consoleSpies = spyOnConsole();
    const realPutAttempt = guestSecretStore.putAttempt;
    vi.spyOn(guestSecretStore, 'putAttempt')
      .mockImplementationOnce(() => {
        throw new Error(`storage failed for ${GUEST_TOKEN}`);
      })
      .mockImplementation((...args) => realPutAttempt(...args));
    const createAttempt = vi
      .spyOn(cbtApi, 'createAttempt')
      .mockResolvedValue(guestAttemptFixture);
    const { router } = renderStartAttemptForm({}, 'anonymous');

    await waitForStartReady();
    submitSelectedMode();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '풀이 정보를 안전하게 저장하지 못했습니다. 같은 요청을 다시 시도해 주세요.',
    );
    expect(router.state.location.pathname).toBe('/start');
    expect(getOrCreateIdempotencyKey('attempt:create:101:PRACTICE')).toBe(FIRST_UUID);
    expect(document.body.textContent).not.toContain(GUEST_TOKEN);
    expectSecretAbsentFromConsole(consoleSpies, GUEST_TOKEN);

    fireEvent.click(screen.getByRole('button', { name: '같은 요청 다시 시도' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41'));
    expect(createAttempt.mock.calls[0]?.[1]).toBe(FIRST_UUID);
    expect(createAttempt.mock.calls[1]?.[1]).toBe(FIRST_UUID);
    expect(globalThis.crypto.randomUUID).toHaveBeenCalledTimes(1);
  });

  it('accepts an AuthSession-confirmed account response without writing guest storage', async () => {
    const putAttempt = vi.spyOn(guestSecretStore, 'putAttempt');
    vi.spyOn(cbtApi, 'createAttempt').mockResolvedValue(accountAttemptFixture);
    const { router } = renderStartAttemptForm({}, 'authenticated');

    await waitForStartReady();
    submitSelectedMode();

    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41'));
    expect(putAttempt).not.toHaveBeenCalled();
  });

  it.each([
    ['anonymous session with an account response', 'anonymous' as const, accountAttemptFixture],
    ['authenticated session with a guest response', 'authenticated' as const, guestAttemptFixture],
  ])('fails closed for %s instead of inferring ownership from the token', async (_case, session, response) => {
    vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce(FIRST_UUID)
      .mockReturnValueOnce(SECOND_UUID);
    const putAttempt = vi.spyOn(guestSecretStore, 'putAttempt');
    vi.spyOn(cbtApi, 'createAttempt').mockResolvedValue(response);
    const { router } = renderStartAttemptForm({}, session);

    await waitForStartReady();
    submitSelectedMode();

    expect(await screen.findByRole('alert')).toHaveTextContent('풀이를 시작할 수 없습니다.');
    expect(router.state.location.pathname).toBe('/start');
    expect(putAttempt).not.toHaveBeenCalled();
    expect(getOrCreateIdempotencyKey('attempt:create:101:PRACTICE')).toBe(SECOND_UUID);
  });

  it.each([
    ['a null guest expiry', { expiresAt: null }],
    ['an invalid guest expiry', { expiresAt: 'not-an-expiry' }],
    ['a numeric-looking guest expiry', { expiresAt: '0' }],
    ['an impossible calendar guest expiry', { expiresAt: '2026-02-31T00:00:00Z' }],
    ['a string attempt id', { attemptId: '41' }],
    ['an unsafe attempt id', { attemptId: 9_007_199_254_740_992 }],
    ['an extra response field', { privateOwner: 'must-not-pass' }],
  ])('fails closed and clears the operation for %s', async (_case, mutation) => {
    vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce(FIRST_UUID)
      .mockReturnValueOnce(SECOND_UUID);
    const consoleSpies = spyOnConsole();
    const putAttempt = vi.spyOn(guestSecretStore, 'putAttempt');
    const response = structuredClone(guestAttemptCreateContract) as {
      success: true;
      data: Record<string, unknown>;
    };
    Object.assign(response.data, mutation);
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/attempts`, () => HttpResponse.json(response)),
    );
    const { router } = renderStartAttemptForm({}, 'anonymous');

    await waitForStartReady();
    submitSelectedMode();

    expect(await screen.findByRole('alert')).toHaveTextContent('풀이를 시작할 수 없습니다.');
    expect(router.state.location.pathname).toBe('/start');
    expect(putAttempt).not.toHaveBeenCalled();
    expect(getOrCreateIdempotencyKey('attempt:create:101:PRACTICE')).toBe(SECOND_UUID);
    expect(document.body.textContent).not.toContain(GUEST_TOKEN);
    expectSecretAbsentFromConsole(consoleSpies, GUEST_TOKEN);
  });

  it('fails closed and clears the operation for an invalid API envelope', async () => {
    vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce(FIRST_UUID)
      .mockReturnValueOnce(SECOND_UUID);
    const putAttempt = vi.spyOn(guestSecretStore, 'putAttempt');
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/attempts`, () =>
        HttpResponse.json({ success: true, payload: guestAttemptCreateContract.data }),
      ),
    );
    const { router } = renderStartAttemptForm({}, 'anonymous');

    await waitForStartReady();
    submitSelectedMode();

    expect(await screen.findByRole('alert')).toHaveTextContent('풀이를 시작할 수 없습니다.');
    expect(router.state.location.pathname).toBe('/start');
    expect(putAttempt).not.toHaveBeenCalled();
    expect(getOrCreateIdempotencyKey('attempt:create:101:PRACTICE')).toBe(SECOND_UUID);
  });

  it('clears a structured terminal 4xx and uses a different UUID for a deliberate new start', async () => {
    vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce(FIRST_UUID)
      .mockReturnValueOnce(SECOND_UUID);
    const createAttempt = vi
      .spyOn(cbtApi, 'createAttempt')
      .mockRejectedValueOnce(
        new ApiError(409, 'CBT_ATTEMPT_CONFLICT', `server response contains ${GUEST_TOKEN}`),
      )
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'transport unavailable'));
    renderStartAttemptForm({}, 'anonymous');

    await waitForStartReady();
    submitSelectedMode();

    const terminalAlert = await screen.findByRole('alert');
    expect(terminalAlert).toHaveTextContent('풀이를 시작할 수 없습니다.');
    expect(terminalAlert).not.toHaveTextContent(GUEST_TOKEN);
    fireEvent.click(screen.getByRole('button', { name: '선택한 모드로 시작' }));

    await waitFor(() => expect(createAttempt).toHaveBeenCalledTimes(2));
    expect(createAttempt.mock.calls[0]?.[1]).toBe(FIRST_UUID);
    expect(createAttempt.mock.calls[1]?.[1]).toBe(SECOND_UUID);
  });

  it('clears a successful operation only after navigation and uses a new UUID later', async () => {
    vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce(FIRST_UUID)
      .mockReturnValueOnce(SECOND_UUID);
    const createAttempt = vi
      .spyOn(cbtApi, 'createAttempt')
      .mockResolvedValue(accountAttemptFixture);
    const { router } = renderStartAttemptForm({}, 'authenticated');
    let storedKeyAtFirstNavigation = '';
    const unsubscribe = router.subscribe((state) => {
      if (state.location.pathname === '/cbt/attempts/41' && storedKeyAtFirstNavigation === '') {
        storedKeyAtFirstNavigation =
          window.sessionStorage.getItem(IDEMPOTENCY_STORAGE_KEY) ?? 'missing';
      }
    });

    await waitForStartReady();
    submitSelectedMode();
    await waitFor(() => expect(router.state.location.pathname).toBe('/cbt/attempts/41'));
    expect(storedKeyAtFirstNavigation).toContain(FIRST_UUID);

    await act(async () => {
      await router.navigate('/start');
    });
    await waitForStartReady();
    submitSelectedMode();
    await waitFor(() => expect(createAttempt).toHaveBeenCalledTimes(2));
    unsubscribe();

    expect(createAttempt.mock.calls[0]?.[1]).toBe(FIRST_UUID);
    expect(createAttempt.mock.calls[1]?.[1]).toBe(SECOND_UUID);
  });

  it('does not navigate, store, update, or clear an unresolved operation after route unmount', async () => {
    vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce(FIRST_UUID)
      .mockReturnValueOnce(SECOND_UUID);
    const pending = createDeferred<typeof guestAttemptFixture>();
    vi.spyOn(cbtApi, 'createAttempt').mockReturnValue(pending.promise);
    const putAttempt = vi.spyOn(guestSecretStore, 'putAttempt');
    const consoleSpies = spyOnConsole();
    const { router } = renderStartAttemptForm({}, 'anonymous');

    await waitForStartReady();
    submitSelectedMode();
    await waitFor(() => expect(cbtApi.createAttempt).toHaveBeenCalledTimes(1));
    await act(async () => {
      await router.navigate('/other');
    });

    await act(async () => {
      pending.resolve(guestAttemptFixture);
      await pending.promise;
    });

    expect(router.state.location.pathname).toBe('/other');
    expect(putAttempt).not.toHaveBeenCalled();
    expect(getOrCreateIdempotencyKey('attempt:create:101:PRACTICE')).toBe(FIRST_UUID);
    expect(globalThis.crypto.randomUUID).toHaveBeenCalledTimes(1);
    expectSecretAbsentFromConsole(consoleSpies, GUEST_TOKEN);
  });

  it('uses distinct operation identities for PRACTICE and EXAM', async () => {
    vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce(FIRST_UUID)
      .mockReturnValueOnce(SECOND_UUID);
    const createAttempt = vi
      .spyOn(cbtApi, 'createAttempt')
      .mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'transport unavailable'));
    renderStartAttemptForm({}, 'anonymous');

    await waitForStartReady();
    submitSelectedMode();
    await screen.findByRole('button', { name: '같은 요청 다시 시도' });
    fireEvent.click(screen.getByRole('radio', { name: '시험 모드' }));
    fireEvent.click(screen.getByRole('button', { name: '선택한 모드로 시작' }));

    await waitFor(() => expect(createAttempt).toHaveBeenCalledTimes(2));
    expect(createAttempt.mock.calls[0]?.[0].mode).toBe('PRACTICE');
    expect(createAttempt.mock.calls[1]?.[0].mode).toBe('EXAM');
    expect(createAttempt.mock.calls[0]?.[1]).toBe(FIRST_UUID);
    expect(createAttempt.mock.calls[1]?.[1]).toBe(SECOND_UUID);
    expect(getOrCreateIdempotencyKey('attempt:create:101:PRACTICE')).toBe(FIRST_UUID);
    expect(getOrCreateIdempotencyKey('attempt:create:101:EXAM')).toBe(SECOND_UUID);
  });
});
