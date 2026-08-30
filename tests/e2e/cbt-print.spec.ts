import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

import {
  crossExamQuestionPreviewContract,
  guestPrintableCreateContract,
  printableExplanationsContract,
  printableQuestionsOnlyContract,
  userPrintableCreateContract,
} from '../../src/test/fixtures/cbtFixtures';
import {
  anonymousSessionRoute,
  canonicalJson,
  exactJsonBody,
  installCbtScenario,
  noBody,
  prepareCbtBrowser,
  printCallCount,
  type CbtScenarioRoute,
} from './support';
import {
  PRINT_OPTIONS,
  assertPrintScenarioComplete,
  attachA4Pdf,
  authenticatedSessionRoute,
  controlledPrintAssetRoute,
  extractPdfText,
  waitForControlledPrintAsset,
} from './printScenario';

const START_TIME = '2026-08-11T00:00:00Z';
const PRINTABLE_SET_ID = guestPrintableCreateContract.data.printableSetId;
const PRINTABLE_TOKEN = guestPrintableCreateContract.data.guestToken;
const PRINT_STYLES = readFileSync(
  'src/features/cbt/printable-set/print.css',
  'utf8',
);

function pageNumberEvidence(text: string) {
  const numbers = [...text.matchAll(/페이지\s+(\d+)/g)].map((match) =>
    Number(match[1]),
  );
  return {
    numbers,
    labelCount: text.match(/페이지/g)?.length ?? 0,
    hasZero: numbers.includes(0),
    pageCount: text.match(/\f/g)?.length ?? 0,
  };
}

function guestPreviewRoute(id: string, maxCalls = 1): CbtScenarioRoute {
  return {
    id,
    method: 'GET',
    path: `/api/v1/cbt/printable-sets/${PRINTABLE_SET_ID}/preview`,
    body: noBody,
    headers: { printableToken: PRINTABLE_TOKEN },
    response: canonicalJson(printableQuestionsOnlyContract),
    minCalls: 1,
    maxCalls,
  };
}

test('journey 6 builds a guest full-paper set and prints an A4 document once', async ({
  page,
}, testInfo) => {
  await prepareCbtBrowser(page, START_TIME);
  const state = await installCbtScenario(page, [
    anonymousSessionRoute(),
    {
      id: 'create-full-paper',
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
    guestPreviewRoute('preview-full-paper'),
    controlledPrintAssetRoute(),
  ]);

  await page.goto('/cbt/print-builder?type=FULL_PAPER&paperId=41');
  await expect(page.getByRole('heading', { name: '인쇄 구성' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: '구성 방식' })).toHaveValue(
    'FULL_PAPER',
  );
  await expect(page.getByRole('spinbutton', { name: '시험지 ID' })).toHaveValue('41');
  await page.getByRole('button', { name: '인쇄 세트 만들기' }).click();

  await expect(page).toHaveURL(`/cbt/print/${PRINTABLE_SET_ID}`);
  await expect(
    page.getByRole('heading', { name: printableQuestionsOnlyContract.data.set.title }),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: '문제지' })).toBeVisible();
  await waitForControlledPrintAsset(page);
  const printAction = page.getByRole('button', { name: '인쇄 / PDF로 저장' });
  await expect(printAction).toBeEnabled();

  const fullPaperPdf = await attachA4Pdf(
    page,
    testInfo,
    'journey-6-full-paper-a4.pdf',
  );
  const fullPaperPages = pageNumberEvidence(fullPaperPdf.text);
  expect(fullPaperPages.numbers).toEqual([1]);
  expect(fullPaperPages.labelCount).toBe(1);
  expect(fullPaperPages.hasZero).toBe(false);
  expect(await printCallCount(page)).toBe(0);
  await printAction.click();
  await expect.poll(() => printCallCount(page)).toBe(1);

  expect(state.count('create-full-paper')).toBe(1);
  expect(state.count('preview-full-paper')).toBe(1);
  await assertPrintScenarioComplete(page, state);
});

test('journey 7 normalizes random filters then creates a cross-exam manual set', async ({
  page,
}) => {
  await prepareCbtBrowser(page, START_TIME);
  const state = await installCbtScenario(page, [
    anonymousSessionRoute(),
    {
      id: 'create-random',
      method: 'POST',
      path: '/api/v1/cbt/printable-sets',
      body: exactJsonBody({
        type: 'RANDOM',
        examSlug: 'exam-a',
        subjectIds: [11, 12],
        years: [2025, 2026],
        rounds: ['10', '2'],
        questionCount: 20,
        answerMode: 'QUESTIONS_ONLY',
        options: PRINT_OPTIONS,
      }),
      headers: { idempotencyKey: 'required', jsonContent: true },
      response: canonicalJson(guestPrintableCreateContract),
    },
    {
      id: 'create-manual',
      method: 'POST',
      path: '/api/v1/cbt/printable-sets',
      body: exactJsonBody({
        type: 'MANUAL',
        questionIds: [51, 52],
        answerMode: 'QUESTIONS_ONLY',
        options: PRINT_OPTIONS,
      }),
      headers: { idempotencyKey: 'required', jsonContent: true },
      response: canonicalJson(guestPrintableCreateContract),
    },
    guestPreviewRoute('preview-random'),
    guestPreviewRoute('preview-manual'),
    {
      id: 'manual-questions',
      method: 'GET',
      path: '/api/v1/cbt/questions',
      query: '?size=100',
      body: noBody,
      response: canonicalJson(crossExamQuestionPreviewContract),
      minCalls: 1,
      maxCalls: 2,
    },
    controlledPrintAssetRoute(),
  ]);

  await page.goto('/cbt/print-builder?type=RANDOM');
  await page.getByRole('textbox', { name: '시험 slug' }).fill('exam-a');
  await page.getByRole('textbox', { name: '과목 ID' }).fill('12,11');
  await page.getByRole('textbox', { name: '연도' }).fill('2026,2025');
  await page.getByRole('textbox', { name: '회차' }).fill('2,10');
  await page.getByRole('spinbutton', { name: '문항 수' }).fill('20');
  await page.getByRole('button', { name: '인쇄 세트 만들기' }).click();

  await expect(page).toHaveURL(`/cbt/print/${PRINTABLE_SET_ID}`);
  await expect(
    page.getByRole('heading', { name: printableQuestionsOnlyContract.data.set.title }),
  ).toBeVisible();
  await waitForControlledPrintAsset(page);
  expect(state.count('create-random')).toBe(1);
  expect(state.count('preview-random')).toBe(1);

  await page.goBack();
  await expect(page).toHaveURL('/cbt/print-builder?type=RANDOM');
  await page.getByRole('combobox', { name: '구성 방식' }).selectOption('MANUAL');
  const firstQuestion = page.getByRole('checkbox', {
    name: 'Example Certification · Which option is correct?',
  });
  const secondQuestion = page.getByRole('checkbox', {
    name: 'Second Certification · Which second option is correct?',
  });
  await expect(firstQuestion).toBeVisible();
  await expect(secondQuestion).toBeVisible();
  await firstQuestion.check();
  await secondQuestion.check();
  await page.getByRole('button', { name: '인쇄 세트 만들기' }).click();

  await expect(page).toHaveURL(`/cbt/print/${PRINTABLE_SET_ID}`);
  await expect(page.getByRole('region', { name: '문제지' })).toBeVisible();
  await waitForControlledPrintAsset(page);
  expect(state.count('create-manual')).toBe(1);
  expect(state.count('preview-manual')).toBe(1);
  expect(state.count('manual-questions')).toBe(1);
  await assertPrintScenarioComplete(page, state);
});

test('journey 8 builds an authenticated wrong-answer set with explanations and prints once', async ({
  page,
}, testInfo) => {
  await prepareCbtBrowser(page, START_TIME);
  const state = await installCbtScenario(page, [
    authenticatedSessionRoute(),
    {
      id: 'create-wrong-answer-set',
      method: 'POST',
      path: '/api/v1/cbt/me/wrong-answers/printable-set',
      body: exactJsonBody({
        questionIds: [502, 501],
        answerMode: 'ANSWER_AND_EXPLANATION',
        options: PRINT_OPTIONS,
      }),
      headers: { idempotencyKey: 'required', jsonContent: true },
      response: canonicalJson(userPrintableCreateContract),
    },
    {
      id: 'preview-wrong-answer-set',
      method: 'GET',
      path: `/api/v1/cbt/printable-sets/${PRINTABLE_SET_ID}/preview`,
      body: noBody,
      response: canonicalJson(printableExplanationsContract),
    },
    controlledPrintAssetRoute(),
  ]);

  await page.goto('/cbt/print-builder?type=WRONG&questionIds=502,501');
  await expect(page.getByRole('combobox', { name: '구성 방식' })).toHaveValue('WRONG');
  await page
    .getByRole('combobox', { name: '정답 구성' })
    .selectOption('ANSWER_AND_EXPLANATION');
  await expect(page.getByRole('checkbox', { name: '내가 선택한 답 표시' })).toBeChecked();
  await page.getByRole('button', { name: '인쇄 세트 만들기' }).click();

  await expect(page).toHaveURL(`/cbt/print/${PRINTABLE_SET_ID}`);
  await expect(page.getByRole('heading', { name: '선택 오답 2문항' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '정답 및 해설' })).toBeVisible();
  await expect(page.getByText('1번 문제 정답: 1번')).toBeVisible();
  await expect(page.getByText('2번 문제 정답: 2번')).toBeVisible();
  await expect(page.getByText('내가 선택한 답: 2번')).toBeVisible();
  await expect(page.getByText('내가 선택한 답: 1번')).toBeVisible();
  await expect(page.getByText('해설: Delta is correct.')).toBeVisible();
  await waitForControlledPrintAsset(page);
  const printAction = page.getByRole('button', { name: '인쇄 / PDF로 저장' });
  await expect(printAction).toBeEnabled();

  const wrongAnswerPdf = await attachA4Pdf(
    page,
    testInfo,
    'journey-8-wrong-answer-a4.pdf',
  );
  const wrongAnswerPages = pageNumberEvidence(wrongAnswerPdf.text);
  expect(wrongAnswerPages.numbers).toEqual([1, 2]);
  expect(wrongAnswerPages.labelCount).toBe(2);
  expect(wrongAnswerPages.hasZero).toBe(false);
  expect(await printCallCount(page)).toBe(0);
  await printAction.click();
  await expect.poll(() => printCallCount(page)).toBe(1);

  expect(userPrintableCreateContract.data.guestToken).toBeNull();
  expect(state.count('create-wrong-answer-set')).toBe(1);
  expect(state.count('preview-wrong-answer-set')).toBe(1);
  await assertPrintScenarioComplete(page, state);
});

test('regression guard keeps an unnumbered multi-page print document free of page labels', async ({
  page,
}, testInfo) => {
  await page.setContent(`
    <!doctype html>
    <html lang="ko">
      <head>
        <meta charset="utf-8">
        <style>${PRINT_STYLES}</style>
      </head>
      <body>
        <article class="print-document">
          <section>
            <h1>번호 없는 문제지</h1>
            <p>첫 번째 면</p>
          </section>
          <section class="answer-section">
            <h2>두 번째 면</h2>
            <p>번호 옵션이 꺼진 정적 문서</p>
          </section>
        </article>
      </body>
    </html>
  `);

  await expect(page.locator('.print-document')).toHaveCount(1);
  await expect(page.locator('.print-document--numbered')).toHaveCount(0);
  await expect(page.locator('.print-page-number')).toHaveCount(0);

  const unnumberedPdf = await attachA4Pdf(
    page,
    testInfo,
    'unnumbered-multi-page-a4.pdf',
  );
  const unnumberedPages = pageNumberEvidence(unnumberedPdf.text);
  expect(unnumberedPages.pageCount).toBe(2);
  expect(unnumberedPages.numbers).toEqual([]);
  expect(unnumberedPages.labelCount).toBe(0);
  expect(unnumberedPages.hasZero).toBe(false);
});

test('regression guard redacts PDF text extraction failures', async ({}, testInfo) => {
  const privateMarker = 'opaque-private-marker';
  let caught: unknown;
  try {
    await extractPdfText(testInfo.outputPath(`${privateMarker}.pdf`));
  } catch (error) {
    caught = error;
  }

  expect(caught).toBeInstanceOf(Error);
  expect(String(caught)).toBe('Error: E2E_PDF_TEXT_UNAVAILABLE');
  expect(String(caught)).not.toContain(privateMarker);
  expect(String(caught)).not.toContain('pdftotext');
});
