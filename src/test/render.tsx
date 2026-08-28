import { act, render } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { createMemoryRouter, RouterProvider, type DataRouter as Router } from 'react-router-dom';
import { afterAll, afterEach, beforeAll } from 'vitest';

import { appRoutes } from '../app/router';
import { AuthSessionProvider } from '../app/session/AuthSession';

interface RenderAppOptions {
  session?: 'anonymous' | 'authenticated';
}

export const testServer = setupServer();

beforeAll(() => testServer.listen({ onUnhandledRequest: 'error' }));
afterEach(() => testServer.resetHandlers());
afterAll(() => testServer.close());

function installSessionFixture(session: NonNullable<RenderAppOptions['session']>): void {
  testServer.use(
    http.get('*/api/v1/users/me', () => {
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

export function renderAppAt(
  path: string,
  options: RenderAppOptions = {},
): ReturnType<typeof render> & { router: Router } {
  installSessionFixture(options.session ?? 'anonymous');
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  const content = <RouterProvider router={router} />;

  return {
    router,
    ...render(<AuthSessionProvider>{content}</AuthSessionProvider>),
  };
}

export async function waitForRouterIdle(router: Router): Promise<void> {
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
