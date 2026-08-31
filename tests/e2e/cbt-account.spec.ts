import { expect, test, type Page, type Route } from '@playwright/test';

import {
  attemptClaimContract,
  attemptResultContract,
  controlledAsset81Contract,
  correctPracticeCheckContract,
  guestAttemptCreateContract,
  resolvedWrongAnswerContract,
  userSessionContract,
  wrongAnswerContract,
  wrongRetryAttemptDetailContract,
  wrongRetryAttemptResultContract,
  wrongRetryContract,
  wrongRetrySavedAnswerContract,
} from '../../src/test/fixtures/cbtFixtures';
import {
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
const APP_ORIGIN = 'http://127.0.0.1:4173';
const ATTEMPT_SECRET_KEY = 'mirror-view.cbt.attempt-secrets.v1';
const PENDING_CLAIM_KEY = 'mirror-view.cbt.pending-claim.v1';
const LOGIN_RETURN_KEY = 'mirror-view.auth.return-to.v1';
const SEED_WINDOW_NAME = 'mirror-view-cbt-e2e-seeded';
const GUEST_ATTEMPT_ID = guestAttemptCreateContract.data.attemptId;
const RETRY_ATTEMPT_ID = wrongRetryContract.data.attemptId;
const RETRY_QUESTION = wrongRetryAttemptDetailContract.data.questions[0];
const RETRY_CHOICE_ID = wrongRetrySavedAnswerContract.data.selectedChoiceId;
const RESULT_ASSET = attemptResultContract.data.items[0].assets[0];

function sessionRoute(id: string): CbtScenarioRoute {
  return {
    id,
    method: 'GET',
    path: '/api/v1/users/me',
    body: noBody,
    response: canonicalJson(userSessionContract),
  };
}

function wrongListRoute(id: string, response: unknown): CbtScenarioRoute {
  return {
    id,
    method: 'GET',
    path: '/api/v1/cbt/me/wrong-answers',
    query: '?size=20',
    body: noBody,
    response: canonicalJson(response),
  };
}

async function seedGuestAttempt(page: Page): Promise<void> {
  await page.addInitScript(
    ({ storageKey, attemptId, token, expiresAt, initialPath, seedWindowName }) => {
      if (
        window.location.pathname !== initialPath ||
        window.name === seedWindowName
      ) {
        return;
      }
      window.name = seedWindowName;
      window.sessionStorage.setItem(
        storageKey,
        JSON.stringify({ [attemptId]: { token, expiresAt } }),
      );
    },
    {
      storageKey: ATTEMPT_SECRET_KEY,
      attemptId: GUEST_ATTEMPT_ID,
      token: guestAttemptCreateContract.data.guestToken,
      expiresAt: guestAttemptCreateContract.data.expiresAt,
      initialPath: `/cbt/attempts/${GUEST_ATTEMPT_ID}/result`,
      seedWindowName: SEED_WINDOW_NAME,
    },
  );
}

async function installOAuthRedirect(page: Page): Promise<{
  count(): number;
  handoffWasValid(): Promise<boolean>;
}> {
  let calls = 0;
  const handoffMarker = '__cbtE2eOAuthHandoffValid';
  await page.addInitScript(
    ({ attemptId, secretKey, pendingKey, returnKey, expectedToken, marker }) => {
      if (window.location.pathname !== '/login/callback') return;
      let valid = false;
      try {
        const secrets = JSON.parse(window.sessionStorage.getItem(secretKey) ?? 'null') as Record<
          string,
          { token?: unknown }
        > | null;
        const pending = JSON.parse(
          window.sessionStorage.getItem(pendingKey) ?? 'null',
        ) as Record<string, unknown> | null;
        valid =
          secrets?.[String(attemptId)]?.token === expectedToken &&
          pending?.attemptId === attemptId &&
          pending?.returnTo === `/cbt/attempts/${attemptId}/result` &&
          window.sessionStorage.getItem(returnKey) ===
            `/cbt/attempts/${attemptId}/result`;
      } catch {
        valid = false;
      }
      window.sessionStorage.setItem(marker, valid ? 'true' : 'false');
    },
    {
      attemptId: GUEST_ATTEMPT_ID,
      secretKey: ATTEMPT_SECRET_KEY,
      pendingKey: PENDING_CLAIM_KEY,
      returnKey: LOGIN_RETURN_KEY,
      expectedToken: guestAttemptCreateContract.data.guestToken,
      marker: handoffMarker,
    },
  );
  await page.route('**/oauth2/authorization/4**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = request.headers();
    const requestIsExact =
      request.method() === 'GET' &&
      url.origin === APP_ORIGIN &&
      url.pathname === '/oauth2/authorization/4' &&
      url.search === '' &&
      request.postData() === null &&
      headers.authorization === undefined &&
      headers['x-cbt-attempt-token'] === undefined &&
      headers['x-cbt-installation-id'] === undefined &&
      headers['x-cbt-printable-token'] === undefined &&
      headers['x-xsrf-token'] === undefined;

    if (!requestIsExact || calls !== 0) {
      await route.fulfill({ status: 400, body: 'E2E_OAUTH_REQUEST_REJECTED' });
      return;
    }

    calls += 1;
    await route.fulfill({ status: 302, headers: { Location: '/login/callback' }, body: '' });
  });
  return {
    count: () => calls,
    handoffWasValid: () =>
      page.evaluate((marker) => window.sessionStorage.getItem(marker) === 'true', handoffMarker),
  };
}

test('claims a submitted guest result through the real login handoff', async ({ page }) => {
  await prepareCbtBrowser(page, START_TIME);
  await seedGuestAttempt(page);
  const state = await installCbtScenario(page, [
    {
      id: 'session-anonymous',
      method: 'GET',
      path: '/api/v1/users/me',
      body: noBody,
      response: canonicalJson(
        { success: false, code: 'UNAUTHORIZED', message: 'Authentication required.' },
        401,
      ),
    },
    {
      id: 'guest-result',
      method: 'GET',
      path: `/api/v1/cbt/attempts/${GUEST_ATTEMPT_ID}/result`,
      body: noBody,
      headers: { attemptToken: guestAttemptCreateContract.data.guestToken },
      response: canonicalJson(attemptResultContract),
    },
    sessionRoute('callback-session'),
    {
      id: 'claim-attempt',
      method: 'POST',
      path: `/api/v1/cbt/attempts/${GUEST_ATTEMPT_ID}/claim`,
      body: noBody,
      headers: {
        attemptToken: guestAttemptCreateContract.data.guestToken,
        idempotencyKey: 'required',
      },
      response: canonicalJson(attemptClaimContract),
    },
    {
      id: 'claimed-result',
      method: 'GET',
      path: `/api/v1/cbt/attempts/${GUEST_ATTEMPT_ID}/result`,
      body: noBody,
      response: canonicalJson(attemptClaimContract),
    },
    {
      id: 'result-asset',
      method: 'GET',
      path: `/api/v1/cbt/assets/${RESULT_ASSET.id}`,
      body: noBody,
      response: binaryResponse(
        controlledAsset81Contract.mimeType,
        controlledAsset81Contract.base64,
      ),
      minCalls: 2,
      maxCalls: 2,
    },
    sessionRoute('wrong-session'),
    wrongListRoute('wrong-list', wrongAnswerContract),
  ]);
  const oauth = await installOAuthRedirect(page);

  await page.goto(`/cbt/attempts/${GUEST_ATTEMPT_ID}/result`);
  await expect(page.getByRole('heading', { name: '응시 결과' })).toBeVisible();
  await page.getByRole('button', { name: '로그인하고 내 기록에 저장' }).click();

  await expect(page).toHaveURL(new RegExp(`/cbt/attempts/${GUEST_ATTEMPT_ID}/result$`));
  await expect(page.getByRole('heading', { name: '응시 결과' })).toBeVisible();
  expect(oauth.count()).toBe(1);
  await expect(oauth.handoffWasValid()).resolves.toBe(true);
  expect(state.count('claim-attempt')).toBe(1);
  const clearedHandoff = await page.evaluate(
    ({ secretKey, pendingKey, returnKey }) => ({
      secret: window.sessionStorage.getItem(secretKey),
      pending: window.sessionStorage.getItem(pendingKey),
      returnTo: window.sessionStorage.getItem(returnKey),
    }),
    {
      secretKey: ATTEMPT_SECRET_KEY,
      pendingKey: PENDING_CLAIM_KEY,
      returnKey: LOGIN_RETURN_KEY,
    },
  );
  expect(clearedHandoff).toEqual({ secret: null, pending: null, returnTo: null });

  await page.goto('/cbt/wrong-answers');
  await expect(page.getByRole('heading', { name: '오답 노트' })).toBeVisible();
  expect(state.externalRequestCount()).toBe(0);
  await assertBrowserSurfaceHealthy(page, state);
  state.assertSatisfied();
});

test('retries one wrong answer and returns to its resolved row', async ({ page }) => {
  await prepareCbtBrowser(page, START_TIME);
  const state = await installCbtScenario(page, [
    { ...sessionRoute('session'), minCalls: 2, maxCalls: 2 },
    wrongListRoute('wrong-list-active', wrongAnswerContract),
    {
      id: 'create-retry',
      method: 'POST',
      path: '/api/v1/cbt/me/wrong-answers/retry-attempt',
      body: exactJsonBody({ questionIds: [502] }),
      headers: { idempotencyKey: 'required', jsonContent: true },
      response: canonicalJson(wrongRetryContract),
    },
    {
      id: 'retry-detail',
      method: 'GET',
      path: `/api/v1/cbt/attempts/${RETRY_ATTEMPT_ID}`,
      body: noBody,
      response: canonicalJson(wrongRetryAttemptDetailContract),
    },
    {
      id: 'retry-save',
      method: 'PUT',
      path: `/api/v1/cbt/attempts/${RETRY_ATTEMPT_ID}/answers/${RETRY_QUESTION.attemptQuestionId}`,
      body: exactJsonBody({ selectedChoiceId: RETRY_CHOICE_ID }),
      headers: { jsonContent: true },
      response: canonicalJson(wrongRetrySavedAnswerContract),
    },
    {
      id: 'retry-check',
      method: 'POST',
      path: `/api/v1/cbt/attempts/${RETRY_ATTEMPT_ID}/answers/${RETRY_QUESTION.attemptQuestionId}/check`,
      body: exactJsonBody({ selectedChoiceId: RETRY_CHOICE_ID }),
      headers: { jsonContent: true },
      response: canonicalJson(correctPracticeCheckContract),
    },
    {
      id: 'retry-result',
      method: 'GET',
      path: `/api/v1/cbt/attempts/${RETRY_ATTEMPT_ID}/result`,
      body: noBody,
      response: canonicalJson(wrongRetryAttemptResultContract),
    },
    wrongListRoute('wrong-list-resolved', resolvedWrongAnswerContract),
  ]);

  await page.goto('/cbt/wrong-answers');
  await page.getByRole('checkbox', { name: 'Choose the second answer. 선택' }).check();
  await page.getByRole('button', { name: '선택 문항 다시 풀기' }).click();
  await expect(page.getByText('포함 1개, 제외 1개')).toBeVisible();
  await page.getByRole('button', { name: '재응시 계속하기' }).click();

  await expect(page).toHaveURL(new RegExp(`/cbt/attempts/${RETRY_ATTEMPT_ID}$`));
  await page.getByRole('radio', { name: '1. Gamma' }).check();
  await expect.poll(() => state.count('retry-save')).toBe(1);
  await page.getByRole('button', { name: '1번 정답 확인' }).click();
  await expect(page).toHaveURL(
    new RegExp(`/cbt/attempts/${RETRY_ATTEMPT_ID}/result$`),
  );
  await expect(page.getByRole('heading', { name: '응시 결과' })).toBeVisible();
  await expect(page.getByText('1 / 1')).toBeVisible();
  await expect(page.getByText('서버 판정: 정답')).toBeVisible();
  await page.goto('/cbt/wrong-answers');

  await expect(page).toHaveURL(/\/cbt\/wrong-answers$/);
  await expect(page.getByRole('heading', { name: '오답 노트' })).toBeVisible();
  const resolvedRow = page.getByText('Choose the second answer.').locator('..');
  await expect(resolvedRow.getByText('해결됨')).toBeVisible();
  expect(state.count('create-retry')).toBe(1);
  expect(state.count('retry-save')).toBe(1);
  expect(state.count('retry-check')).toBe(1);
  expect(state.count('retry-result')).toBe(1);
  expect(state.externalRequestCount()).toBe(0);
  await assertBrowserSurfaceHealthy(page, state);
  state.assertSatisfied();
});
