import type { Page } from '@playwright/test';

import type { CbtScenarioState } from './cbtScenario';

export async function prepareCbtBrowser(page: Page, now: string): Promise<void> {
  await page.context().clearCookies();
  await page.addInitScript(() => {
    const storageMarker = '__cbtE2eStoragePrepared';
    if (window.sessionStorage.getItem(storageMarker) !== 'true') {
      window.localStorage.clear();
      window.sessionStorage.clear();
      window.sessionStorage.setItem(storageMarker, 'true');
    }
    Object.defineProperty(window, 'print', {
      configurable: true,
      value: () => {
        const target = window as typeof window & { __cbtPrintCalls?: number };
        target.__cbtPrintCalls = (target.__cbtPrintCalls ?? 0) + 1;
      },
    });
  });
  await page.clock.install({ time: new Date(now) });
}

export async function printCallCount(page: Page): Promise<number> {
  return page.evaluate(
    () => (window as typeof window & { __cbtPrintCalls?: number }).__cbtPrintCalls ?? 0,
  );
}

export async function assertBrowserSurfaceHealthy(
  page: Page,
  state: CbtScenarioState,
): Promise<void> {
  const surface = await page.evaluate(() => ({
    bodyHasContent: document.body.innerText.trim().length > 0,
    hasErrorOverlay:
      document.querySelector([
        'vite-error-overlay',
        '.vite-error-overlay',
        '#webpack-dev-server-client-overlay',
        'iframe#webpack-dev-server-client-overlay',
        '[data-nextjs-dialog-overlay]',
        '[data-nextjs-error-overlay]',
        '[data-nextjs-error-dialog]',
      ].join(',')) !== null,
    interactiveCount: document.querySelectorAll('a[href], button, input, select, textarea')
      .length,
  }));
  if (
    !surface.bodyHasContent ||
    surface.hasErrorOverlay ||
    surface.interactiveCount === 0 ||
    state.browserErrorCount() !== 0
  ) {
    const category = state.pageErrorCount() > 0
      ? 'PAGEERROR'
      : state.consoleErrorCount() > 0
        ? 'CONSOLE_ERROR'
        : 'DOM';
    const count = state.pageErrorCount() + state.consoleErrorCount();
    throw new Error(`E2E_BROWSER_SURFACE_UNHEALTHY_${category}_${count}`);
  }
}
