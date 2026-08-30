import { expect, test } from '@playwright/test';

import {
  crossExamQuestionPreviewContract,
  guestPrintableCreateContract,
  printableQuestionsOnlyContract,
} from '../../src/test/fixtures/cbtFixtures';
import {
  anonymousSessionRoute,
  canonicalJson,
  exactJsonBody,
  installCbtScenario,
  noBody,
  prepareCbtBrowser,
  printCallCount,
} from './support';
import {
  PRINT_OPTIONS,
  assertPrintScenarioComplete,
  controlledPrintAssetRoute,
  waitForControlledPrintAsset,
} from './printScenario';

test.use({ viewport: { width: 390, height: 844 } });

test('journey 8 responsive guard keeps the full-paper action usable at 390 by 844', async ({
  page,
}) => {
  await prepareCbtBrowser(page, '2026-08-11T00:00:00Z');
  const printableSetId = guestPrintableCreateContract.data.printableSetId;
  const state = await installCbtScenario(page, [
    anonymousSessionRoute(),
    {
      id: 'initial-manual-questions',
      method: 'GET',
      path: '/api/v1/cbt/questions',
      query: '?size=100',
      body: noBody,
      response: canonicalJson(crossExamQuestionPreviewContract),
      minCalls: 1,
      maxCalls: 2,
    },
    {
      id: 'create-responsive-full-paper',
      method: 'POST',
      path: '/api/v1/cbt/printable-sets',
      body: exactJsonBody({
        type: 'FULL_PAPER',
        paperId: 41,
        answerMode: 'QUESTIONS_ONLY',
        options: PRINT_OPTIONS,
      }),
      headers: { idempotencyKey: 'required', jsonContent: true },
      response: canonicalJson(guestPrintableCreateContract),
    },
    {
      id: 'preview-responsive-full-paper',
      method: 'GET',
      path: `/api/v1/cbt/printable-sets/${printableSetId}/preview`,
      body: noBody,
      headers: { printableToken: guestPrintableCreateContract.data.guestToken },
      response: canonicalJson(printableQuestionsOnlyContract),
    },
    controlledPrintAssetRoute(),
  ]);

  await page.goto('/cbt/print-builder');
  await expect.poll(() => state.count('initial-manual-questions')).toBeGreaterThanOrEqual(1);
  await expect(
    page.getByRole('checkbox', {
      name: 'Example Certification · Which option is correct?',
    }),
  ).toBeVisible();
  await page.getByRole('combobox', { name: '구성 방식' }).selectOption('FULL_PAPER');
  await page.getByRole('spinbutton', { name: '시험지 ID' }).fill('41');
  await page.getByRole('button', { name: '인쇄 세트 만들기' }).click();

  await expect(page).toHaveURL(`/cbt/print/${printableSetId}`);
  await waitForControlledPrintAsset(page);
  const printAction = page.getByRole('button', { name: '인쇄 / PDF로 저장' });
  await expect(printAction).toBeVisible();
  await expect(printAction).toBeInViewport();
  await expect(printAction).toBeEnabled();

  const viewportGuard = await printAction.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      fullyVisible:
        rect.top >= 0 &&
        rect.left >= 0 &&
        rect.bottom <= window.innerHeight &&
        rect.right <= window.innerWidth,
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
  expect(viewportGuard.fullyVisible).toBe(true);
  expect(viewportGuard.innerWidth).toBe(390);
  expect(viewportGuard.scrollWidth).toBeLessThanOrEqual(viewportGuard.innerWidth);

  expect(await printCallCount(page)).toBe(0);
  await printAction.click();
  await expect.poll(() => printCallCount(page)).toBe(1);
  await assertPrintScenarioComplete(page, state);
});
