import { expect, test } from '@playwright/test';

import {
  attemptResultContract,
  catalogPaperDetailContract,
  controlledAsset81Contract,
  deadlineAttemptResultContract,
  examAttemptDetailContract,
  guestAttemptCreateContract,
  practiceAttemptCreateContract,
  practiceCheckContract,
  practiceUnsavedAttemptDetailContract,
  savedAnswerContract,
} from '../../src/test/fixtures/cbtFixtures';
import {
  anonymousSessionRoute,
  assertBrowserSurfaceHealthy,
  binaryResponse,
  canonicalJson,
  exactJsonBody,
  installCbtScenario,
  noBody,
  prepareCbtBrowser,
  type CbtScenarioRoute,
} from './support';

const START_TIME = '2026-08-11T00:00:00Z';
const DEADLINE_START_TIME = '2026-08-11T01:59:58Z';
const PAPER_ID = catalogPaperDetailContract.data.id;
const PRACTICE_ATTEMPT_ID = practiceAttemptCreateContract.data.attemptId;
const EXAM_ATTEMPT_ID = guestAttemptCreateContract.data.attemptId;
const PRACTICE_QUESTION_TWO = practiceUnsavedAttemptDetailContract.data.questions[1];
const EXAM_QUESTION_TWO = examAttemptDetailContract.data.questions[1];
const PRACTICE_SELECTED_CHOICE_ID = savedAnswerContract.data.selectedChoiceId;
const EXAM_SAVED_CHOICE_ID = savedAnswerContract.data.selectedChoiceId;
const CONTROLLED_ASSET_ID = practiceUnsavedAttemptDetailContract.data.questions[0].assets[0].id;

function commonPaperRoutes(): CbtScenarioRoute[] {
  return [
    anonymousSessionRoute(),
    {
      id: 'paper-detail',
      method: 'GET',
      path: `/api/v1/cbt/papers/${PAPER_ID}`,
      body: noBody,
      response: canonicalJson(catalogPaperDetailContract),
      minCalls: 2,
      maxCalls: 2,
    },
  ];
}

function controlledAssetRoute(): CbtScenarioRoute {
  return {
    id: 'controlled-asset',
    method: 'GET',
    path: `/api/v1/cbt/assets/${CONTROLLED_ASSET_ID}`,
    body: noBody,
    response: binaryResponse(
      controlledAsset81Contract.mimeType,
      controlledAsset81Contract.base64,
    ),
  };
}

test('guest practice checks question two and opens its submitted result', async ({ page }) => {
  await prepareCbtBrowser(page, START_TIME);
  const state = await installCbtScenario(page, [
    ...commonPaperRoutes(),
    {
      id: 'create-practice',
      method: 'POST',
      path: '/api/v1/cbt/attempts',
      body: exactJsonBody({ paperId: PAPER_ID, mode: 'PRACTICE', clientPlatform: 'WEB' }),
      headers: { idempotencyKey: 'required', jsonContent: true },
      response: canonicalJson(practiceAttemptCreateContract),
    },
    {
      id: 'attempt-detail',
      method: 'GET',
      path: `/api/v1/cbt/attempts/${PRACTICE_ATTEMPT_ID}`,
      body: noBody,
      headers: { attemptToken: practiceAttemptCreateContract.data.guestToken },
      response: canonicalJson(practiceUnsavedAttemptDetailContract),
    },
    {
      id: 'save-answer',
      method: 'PUT',
      path: `/api/v1/cbt/attempts/${PRACTICE_ATTEMPT_ID}/answers/${PRACTICE_QUESTION_TWO.attemptQuestionId}`,
      body: exactJsonBody({ selectedChoiceId: PRACTICE_SELECTED_CHOICE_ID }),
      headers: {
        attemptToken: practiceAttemptCreateContract.data.guestToken,
        jsonContent: true,
      },
      response: canonicalJson(savedAnswerContract),
    },
    {
      id: 'practice-check',
      method: 'POST',
      path: `/api/v1/cbt/attempts/${PRACTICE_ATTEMPT_ID}/answers/${PRACTICE_QUESTION_TWO.attemptQuestionId}/check`,
      body: exactJsonBody({ selectedChoiceId: PRACTICE_SELECTED_CHOICE_ID }),
      headers: {
        attemptToken: practiceAttemptCreateContract.data.guestToken,
        jsonContent: true,
      },
      response: canonicalJson(practiceCheckContract),
    },
    {
      id: 'result',
      method: 'GET',
      path: `/api/v1/cbt/attempts/${PRACTICE_ATTEMPT_ID}/result`,
      body: noBody,
      headers: { attemptToken: practiceAttemptCreateContract.data.guestToken },
      response: canonicalJson(attemptResultContract),
    },
    controlledAssetRoute(),
  ]);

  await page.goto(`/cbt/papers/${PAPER_ID}`);
  await expect(page.getByRole('heading', { name: 'WRITTEN' })).toBeVisible();
  await expect(page.getByRole('radio', { name: '연습 모드' })).toBeChecked();
  await page.getByRole('button', { name: '선택한 모드로 시작' }).click();

  await expect(page).toHaveURL(/\/cbt\/attempts\/41$/);
  await expect(page.getByRole('heading', { name: '연습 모드 풀이' })).toBeVisible();
  await expect(page.getByAltText('Reference diagram')).toBeVisible();
  await page.getByRole('button', { name: '2번 문항으로 이동' }).click();
  await page.getByRole('radio', { name: '1. Gamma' }).check();
  await expect.poll(() => state.count('save-answer')).toBe(1);
  await page.getByRole('button', { name: '2번 정답 확인' }).click();
  await expect(page.getByText('오답입니다.')).toBeVisible();
  await page.getByRole('link', { name: '응시 결과로 이동' }).click();

  await expect(page).toHaveURL(/\/cbt\/attempts\/41\/result$/);
  await expect(page.getByRole('heading', { name: '응시 결과' })).toBeVisible();
  await expect(page.getByText('1 / 2')).toBeVisible();
  expect(state.count('save-answer')).toBe(1);
  expect(state.count('practice-check')).toBe(1);
  expect(state.count('result')).toBe(1);
  expect(state.externalRequestCount()).toBe(0);
  await assertBrowserSurfaceHealthy(page, state);
  state.assertSatisfied();
});

test('guest exam changes question two, submits once, and renders result', async ({ page }) => {
  await prepareCbtBrowser(page, START_TIME);
  const state = await installCbtScenario(page, [
    ...commonPaperRoutes(),
    {
      id: 'create-exam',
      method: 'POST',
      path: '/api/v1/cbt/attempts',
      body: exactJsonBody({ paperId: PAPER_ID, mode: 'EXAM', clientPlatform: 'WEB' }),
      headers: { idempotencyKey: 'required', jsonContent: true },
      response: canonicalJson(guestAttemptCreateContract),
    },
    {
      id: 'attempt-detail',
      method: 'GET',
      path: `/api/v1/cbt/attempts/${EXAM_ATTEMPT_ID}`,
      body: noBody,
      headers: { attemptToken: guestAttemptCreateContract.data.guestToken },
      response: canonicalJson(examAttemptDetailContract),
    },
    {
      id: 'save-answer',
      method: 'PUT',
      path: `/api/v1/cbt/attempts/${EXAM_ATTEMPT_ID}/answers/${EXAM_QUESTION_TWO.attemptQuestionId}`,
      body: exactJsonBody({ selectedChoiceId: EXAM_SAVED_CHOICE_ID }),
      headers: {
        attemptToken: guestAttemptCreateContract.data.guestToken,
        jsonContent: true,
      },
      response: canonicalJson(savedAnswerContract),
    },
    {
      id: 'submit',
      method: 'POST',
      path: `/api/v1/cbt/attempts/${EXAM_ATTEMPT_ID}/submit`,
      body: noBody,
      headers: { attemptToken: guestAttemptCreateContract.data.guestToken },
      response: canonicalJson(attemptResultContract),
    },
    {
      id: 'result',
      method: 'GET',
      path: `/api/v1/cbt/attempts/${EXAM_ATTEMPT_ID}/result`,
      body: noBody,
      headers: { attemptToken: guestAttemptCreateContract.data.guestToken },
      response: canonicalJson(attemptResultContract),
    },
    controlledAssetRoute(),
  ]);

  await page.goto(`/cbt/papers/${PAPER_ID}`);
  await page.getByRole('radio', { name: '시험 모드' }).check();
  await page.getByRole('button', { name: '선택한 모드로 시작' }).click();
  await expect(page).toHaveURL(/\/cbt\/attempts\/41$/);
  const examReference = page.getByAltText('Reference diagram');
  await expect(examReference).toBeVisible();
  await expect.poll(() => state.count('controlled-asset')).toBe(1);
  await expect
    .poll(() =>
      examReference.evaluate(
        (image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
      ),
    )
    .toBe(true);

  await page.getByRole('button', { name: '2번 문항으로 이동' }).click();
  await expect(page.getByRole('radio', { name: '2. Delta' })).toBeChecked();
  await page.getByRole('radio', { name: '1. Gamma' }).check();
  await expect.poll(() => state.count('save-answer')).toBe(1);
  await page.getByRole('button', { name: '응시 제출', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '제출 확정' }).click();

  await expect(page).toHaveURL(/\/cbt\/attempts\/41\/result$/);
  await expect(page.getByRole('heading', { name: '응시 결과' })).toBeVisible();
  await expect(page.getByText('서버 판정: 오답')).toBeVisible();
  expect(state.count('save-answer')).toBe(1);
  expect(state.count('submit')).toBe(1);
  expect(state.count('result')).toBe(1);
  expect(state.externalRequestCount()).toBe(0);
  await assertBrowserSurfaceHealthy(page, state);
  state.assertSatisfied();
});

test('guest exam deadline automatically submits exactly once', async ({ page }) => {
  await prepareCbtBrowser(page, DEADLINE_START_TIME);
  const state = await installCbtScenario(page, [
    ...commonPaperRoutes(),
    {
      id: 'create-exam',
      method: 'POST',
      path: '/api/v1/cbt/attempts',
      body: exactJsonBody({ paperId: PAPER_ID, mode: 'EXAM', clientPlatform: 'WEB' }),
      headers: { idempotencyKey: 'required', jsonContent: true },
      response: canonicalJson(guestAttemptCreateContract),
    },
    {
      id: 'attempt-detail',
      method: 'GET',
      path: `/api/v1/cbt/attempts/${EXAM_ATTEMPT_ID}`,
      body: noBody,
      headers: { attemptToken: guestAttemptCreateContract.data.guestToken },
      response: canonicalJson(examAttemptDetailContract),
    },
    {
      id: 'submit',
      method: 'POST',
      path: `/api/v1/cbt/attempts/${EXAM_ATTEMPT_ID}/submit`,
      body: noBody,
      headers: { attemptToken: guestAttemptCreateContract.data.guestToken },
      response: canonicalJson(deadlineAttemptResultContract),
    },
    {
      id: 'result',
      method: 'GET',
      path: `/api/v1/cbt/attempts/${EXAM_ATTEMPT_ID}/result`,
      body: noBody,
      headers: { attemptToken: guestAttemptCreateContract.data.guestToken },
      response: canonicalJson(deadlineAttemptResultContract),
    },
    controlledAssetRoute(),
  ]);

  await page.goto(`/cbt/papers/${PAPER_ID}`);
  await page.getByRole('radio', { name: '시험 모드' }).check();
  await page.getByRole('button', { name: '선택한 모드로 시작' }).click();
  const deadlineReference = page.getByAltText('Reference diagram');
  await expect(deadlineReference).toBeVisible();
  await expect.poll(() => state.count('controlled-asset')).toBe(1);
  await expect
    .poll(() =>
      deadlineReference.evaluate(
        (image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
      ),
    )
    .toBe(true);
  await expect(page.getByRole('timer', { name: '남은 시간' })).toHaveText(
    /00:00:0[12]/,
  );

  await page.clock.runFor(2_500);
  await expect(page).toHaveURL(/\/cbt\/attempts\/41\/result$/);
  await expect(page.getByText('2 / 2')).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.clock.runFor(5_000);

  expect(state.count('submit')).toBe(1);
  expect(state.count('result')).toBe(1);
  expect(state.rejectedRequestCount()).toBe(0);
  expect(state.externalRequestCount()).toBe(0);
  await assertBrowserSurfaceHealthy(page, state);
  state.assertSatisfied();
});

test('browser health rejects Vite, webpack, and Next error overlays', async ({ page }) => {
  const state = await installCbtScenario(page, []);
  for (const overlay of [
    '<vite-error-overlay></vite-error-overlay>',
    '<div class="vite-error-overlay"></div>',
    '<div id="webpack-dev-server-client-overlay"></div>',
    '<div data-nextjs-dialog-overlay></div>',
  ]) {
    await page.setContent(
      `<main><button type="button">still interactive</button>${overlay}</main>`,
    );
    await expect(assertBrowserSurfaceHealthy(page, state)).rejects.toThrow(
      'E2E_BROWSER_SURFACE_UNHEALTHY_DOM_0',
    );
  }
});

test('scenario closes a non-Vite loopback WebSocket before server connection', async ({ page }) => {
  const state = await installCbtScenario(page, []);
  await page.goto('/');
  const closeCode = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const socket = new WebSocket('ws://127.0.0.1:4173/not-vite?token=test-token', [
          'vite-hmr',
        ]);
        socket.addEventListener('close', (event) => resolve(event.code));
        window.setTimeout(() => resolve(-1), 1_000);
      }),
  );

  expect(closeCode).toBe(1008);
  expect(state.externalRequestCount()).toBe(1);
});
