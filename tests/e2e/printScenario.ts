import { expect, type Page, type TestInfo } from '@playwright/test';

import {
  controlledAsset81Contract,
  userSessionContract,
} from '../../src/test/fixtures/cbtFixtures';
import {
  assertBrowserSurfaceHealthy,
  binaryResponse,
  canonicalJson,
  type CbtScenarioRoute,
  type CbtScenarioState,
} from './support';

export const PRINT_OPTIONS = {
  showSource: true,
  showPageNumber: true,
  shuffleChoices: false,
  showWorkingSpace: false,
  showUserAnswer: true,
} as const;

const CONTROLLED_ASSET_ID = 81;
const CONTROLLED_ASSET_ALT = 'Reference diagram';

export function authenticatedSessionRoute(): CbtScenarioRoute {
  return {
    id: 'session-authenticated',
    method: 'GET',
    path: '/api/v1/users/me',
    response: canonicalJson(userSessionContract),
    minCalls: 1,
    maxCalls: 2,
  };
}

export function controlledPrintAssetRoute(maxCalls = 2): CbtScenarioRoute {
  return {
    id: 'controlled-print-asset',
    method: 'GET',
    path: `/api/v1/cbt/assets/${CONTROLLED_ASSET_ID}`,
    response: binaryResponse(
      controlledAsset81Contract.mimeType,
      controlledAsset81Contract.base64,
    ),
    minCalls: 1,
    maxCalls,
  };
}

export async function waitForControlledPrintAsset(page: Page): Promise<void> {
  const image = page.getByRole('img', { name: CONTROLLED_ASSET_ALT });
  await expect(image).toBeVisible();
  await expect.poll(
    () => image.evaluate((element) => {
      const asset = element as HTMLImageElement;
      return asset.complete && asset.naturalWidth > 0;
    }),
  ).toBe(true);
}

export async function attachA4Pdf(
  page: Page,
  testInfo: TestInfo,
  fileName: string,
): Promise<void> {
  const path = testInfo.outputPath(fileName);
  let pdf: Buffer;
  await page.emulateMedia({ media: 'print' });
  try {
    pdf = await page.pdf({
      format: 'A4',
      preferCSSPageSize: true,
      printBackground: true,
      path,
    });
  } finally {
    await page.emulateMedia({ media: 'screen' });
  }

  expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  expect(pdf.byteLength).toBeGreaterThan(5_000);
  await testInfo.attach(fileName, { path, contentType: 'application/pdf' });
}

export async function assertPrintScenarioComplete(
  page: Page,
  state: CbtScenarioState,
): Promise<void> {
  expect(state.externalRequestCount()).toBe(0);
  expect(state.rejectedRequestCount()).toBe(0);
  expect(state.browserErrorCount()).toBe(0);
  await assertBrowserSurfaceHealthy(page, state);
  state.assertSatisfied();
}
