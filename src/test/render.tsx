import { act, render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type DataRouter as Router } from 'react-router-dom';

import { appRoutes } from '../app/router';

export function renderAppAt(path: string): ReturnType<typeof render> & { router: Router } {
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });

  return { router, ...render(<RouterProvider router={router} />) };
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
