import { expect, test } from '@playwright/test';

import {
  attemptDetailContract,
  attemptResultContract,
  catalogPaperDetailContract,
  controlledAsset81Contract,
  deadlineAttemptResultContract,
  examAttemptDetailContract,
  guestAttemptCreateContract,
  practiceAttemptCreateContract,
  practiceCheckContract,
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
const PRACTICE_QUESTION_TWO = attemptDetailContract.data.questions[1];
const EXAM_QUESTION_TWO = examAttemptDetailContract.data.questions[1];
const PRACTICE_SELECTED_CHOICE_ID = PRACTICE_QUESTION_TWO.selectedChoiceId;
const EXAM_SAVED_CHOICE_ID = savedAnswerContract.data.selectedChoiceId;
const CONTROLLED_ASSET_ID = attemptDetailContract.data.questions[0].assets[0].id;

function commonPaperRoutes(): CbtScenarioRoute[] {
  return [
    anonymousSessionRoute(),
    {
      id: 'paper-detail',
      method: 'GET',
      path: `/api/v1/cbt/papers/${PAPER_ID}`,
      body: noBody,
      response: canonicalJson(catalogPaperDetailContract),
      minCalls: 1,
      maxCalls: 2,
    },
  ];
}

function controlledAssetRoute(maxCalls = 2): CbtScenarioRoute {
  return {
    id: 'controlled-asset',
    method: 'GET',
    path: `/api/v1/cbt/assets/${CONTROLLED_ASSET_ID}`,
    body: noBody,
    response: binaryResponse(
      controlledAsset81Contract.mimeType,
      controlledAsset81Contract.base64,
    ),
    minCalls: 1,
    maxCalls,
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
      response: canonicalJson(attemptDetailContract),
      minCalls: 1,
      maxCalls: 2,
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
      minCalls: 1,
      maxCalls: 2,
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
  await expect(page.getByRole('radio', { name: '1. Gamma' })).toBeChecked();
  await page.getByRole('button', { name: '2번 정답 확인' }).click();
  await expect(page.getByText('오답입니다.')).toBeVisible();
  await page.getByRole('link', { name: '응시 결과로 이동' }).click();

  await expect(page).toHaveURL(/\/cbt\/attempts\/41\/result$/);
  await expect(page.getByRole('heading', { name: '응시 결과' })).toBeVisible();
  await expect(page.getByText('1 / 2')).toBeVisible();
  expect(state.count('save-answer')).toBe(0);
  expect(state.count('practice-check')).toBe(1);
  expect(state.count('result')).toBeGreaterThanOrEqual(1);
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
      minCalls: 1,
      maxCalls: 2,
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
      minCalls: 1,
      maxCalls: 2,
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
  expect(state.count('result')).toBeGreaterThanOrEqual(1);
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
      minCalls: 1,
      maxCalls: 2,
    },
    {
      id: 'submit',
      method: 'POST',
      path: `/api/v1/cbt/attempts/${EXAM_ATTEMPT_ID}/submit`,
      body: noBody,
      headers: { attemptToken: guestAttemptCreateContract.data.guestToken },
      response: canonicalJson(deadlineAttemptResultContract),
      minCalls: 1,
      maxCalls: 2,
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
  await expect(page.getByRole('timer', { name: '남은 시간' })).toHaveText(
    /00:00:0[12]/,
  );

  await page.clock.runFor(2_500);
  await expect(page).toHaveURL(/\/cbt\/attempts\/41\/result$/);
  await expect(page.getByText('2 / 2')).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.clock.runFor(5_000);

  expect(state.count('submit')).toBe(1);
  expect(state.count('result')).toBeGreaterThanOrEqual(1);
  expect(state.rejectedRequestCount()).toBe(0);
  expect(state.externalRequestCount()).toBe(0);
  await assertBrowserSurfaceHealthy(page, state);
  state.assertSatisfied();
});
