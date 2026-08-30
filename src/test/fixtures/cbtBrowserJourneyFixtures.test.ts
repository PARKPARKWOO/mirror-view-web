import { Buffer } from 'node:buffer';
import { HttpResponse, http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getCurrentSession } from '../../app/session/authApi';
import {
  parseAttemptCreated,
  parseAttemptResult,
  parseAttemptView,
  parsePracticeFeedback,
  parsePrintableSetCreated,
  parseQuestionPreviewPage,
  parseSavedAnswer,
  parseWrongAnswerPage,
} from '../../features/cbt/api/contracts';
import { server } from '../msw/server';
import {
  controlledAsset81Contract,
  correctPracticeCheckContract,
  crossExamQuestionPreviewContract,
  deadlineAttemptResultContract,
  examAttemptDetailContract,
  practiceCheckContract,
  practiceAttemptCreateContract,
  practiceUnsavedAttemptDetailContract,
  resolvedWrongAnswerContract,
  savedAnswerContract,
  userPrintableCreateContract,
  userSessionContract,
  wrongRetryAttemptDetailContract,
  wrongRetryAttemptResultContract,
  wrongRetrySavedAnswerContract,
} from './cbtFixtures';

const API_BASE_URL = 'http://localhost:10000';
const EXPECTED_SESSION_ID = '018f0000-0000-7000-8000-000000000051';
const CONTROLLED_ASSET_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const envelopes = [
  practiceAttemptCreateContract,
  practiceUnsavedAttemptDetailContract,
  examAttemptDetailContract,
  deadlineAttemptResultContract,
  wrongRetryAttemptDetailContract,
  wrongRetrySavedAnswerContract,
  correctPracticeCheckContract,
  wrongRetryAttemptResultContract,
  resolvedWrongAnswerContract,
  crossExamQuestionPreviewContract,
  userPrintableCreateContract,
  userSessionContract,
] as const;

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-08-11T00:00:00Z'));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('canonical CBT browser journey fixtures', () => {
  it('keeps every JSON response in the exact success-envelope shape', () => {
    envelopes.forEach((envelope) => {
      expect(Object.keys(envelope)).toEqual(['data', 'success']);
      expect(envelope.success).toBe(true);
      expect(envelope.data).toBeTypeOf('object');
    });
  });

  it('parses practice and exam attempt 41 with route-bound question and choice identities', () => {
    const created = parseAttemptCreated(practiceAttemptCreateContract.data);
    const practice = parseAttemptView(practiceUnsavedAttemptDetailContract.data);
    const saved = parseSavedAnswer(savedAnswerContract.data);
    const checked = parsePracticeFeedback(practiceCheckContract.data);
    const exam = parseAttemptView(examAttemptDetailContract.data);
    const deadlineResult = parseAttemptResult(deadlineAttemptResultContract.data);

    expect(created).toMatchObject({
      attemptId: 41,
      status: 'IN_PROGRESS',
      deadlineAt: null,
      guestToken: 'guest-practice-token-v1',
    });
    expect(practice).toMatchObject({
      id: 41,
      sourceType: 'PAPER',
      mode: 'PRACTICE',
      status: 'IN_PROGRESS',
      deadlineAt: null,
      totalCount: 2,
    });
    expect(practice.questions[0]).toMatchObject({
      attemptQuestionId: 91,
      selectedChoiceId: 71,
      checked: true,
    });
    expect(practice.questions[1]).toMatchObject({
      attemptQuestionId: 92,
      questionRevisionId: 62,
      selectedChoiceId: null,
      checked: false,
    });
    expect(saved).toEqual({ attemptQuestionId: 92, selectedChoiceId: 73, answerState: 'SAVED' });
    expect(checked).toMatchObject({
      attemptQuestionId: 92,
      outcome: 'INCORRECT',
      correctChoiceId: 74,
      attemptStatus: 'SUBMITTED',
    });
    expect(practice.questions[1]?.choices.map((choice) => choice.id)).toEqual([73, 74]);
    expect(saved.attemptQuestionId).toBe(practice.questions[1]?.attemptQuestionId);
    expect(checked.attemptQuestionId).toBe(practice.questions[1]?.attemptQuestionId);
    expect(exam).toMatchObject({
      id: 41,
      sourceType: 'PAPER',
      mode: 'EXAM',
      status: 'IN_PROGRESS',
      deadlineAt: '2026-08-11T02:00:00Z',
      totalCount: 2,
    });
    expect(exam.questions.map((question) => question.attemptQuestionId)).toEqual([91, 92]);
    expect(exam.questions.map((question) => question.selectedChoiceId)).toEqual([71, 74]);
    expect(exam.questions.every((question) => !question.checked)).toBe(true);
    expect(exam.questions[0]?.assets[0]?.id).toBe(81);

    expect(deadlineResult).toMatchObject({
      attemptId: 41,
      score: 100,
      correctCount: 2,
      totalCount: 2,
      submittedAt: '2026-08-11T02:00:00Z',
    });
    expect(deadlineResult.items.map((item) => item.selectedChoiceId)).toEqual([71, 74]);
    expect(deadlineResult.items.map((item) => item.correctChoiceId)).toEqual([71, 74]);
  });

  it('parses retry attempt 61 through current revision 603 and server-resolved question 502', () => {
    const retry = parseAttemptView(wrongRetryAttemptDetailContract.data);
    const saved = parseSavedAnswer(wrongRetrySavedAnswerContract.data);
    const feedback = parsePracticeFeedback(correctPracticeCheckContract.data);
    const result = parseAttemptResult(wrongRetryAttemptResultContract.data);
    const wrongPage = parseWrongAnswerPage(resolvedWrongAnswerContract.data);

    expect(retry).toMatchObject({
      id: 61,
      sourceType: 'WRONG_RETRY',
      mode: 'PRACTICE',
      startedAt: '2026-08-11T00:20:00Z',
      deadlineAt: null,
      submittedAt: null,
      totalCount: 1,
    });
    expect(retry.questions[0]).toMatchObject({
      attemptQuestionId: 93,
      questionRevisionId: 603,
      selectedChoiceId: null,
      checked: false,
    });
    expect(retry.questions[0]?.choices.map((choice) => choice.id)).toEqual([73, 74]);
    expect(saved).toEqual({
      attemptQuestionId: 93,
      selectedChoiceId: 73,
      answerState: 'SAVED',
    });
    expect(feedback).toMatchObject({
      attemptQuestionId: 93,
      outcome: 'CORRECT',
      correctChoiceId: 73,
      attemptStatus: 'SUBMITTED',
    });
    expect(result).toMatchObject({
      attemptId: 61,
      score: 100,
      correctCount: 1,
      totalCount: 1,
      submittedAt: '2026-08-11T00:21:00Z',
    });
    expect(result.items[0]).toMatchObject({
      attemptQuestionId: 93,
      selectedChoiceId: 73,
      correctChoiceId: 73,
      outcome: 'CORRECT',
      correctedSinceAttempt: false,
    });
    expect(wrongPage.items.map(({ questionId, status }) => ({ questionId, status }))).toEqual([
      { questionId: 501, status: 'ACTIVE' },
      { questionId: 502, status: 'RESOLVED' },
    ]);
    expect(wrongPage.items.map((item) => item.lastWrongAt)).toEqual([
      '2026-08-11T00:20:00Z',
      '2026-08-11T00:15:00Z',
    ]);
    expect(wrongPage.nextCursor).toBe('NTE');

    const paperQuestionIds = parseAttemptView(examAttemptDetailContract.data).questions.map(
      (question) => question.attemptQuestionId,
    );
    const paperResultQuestionIds = parseAttemptResult(deadlineAttemptResultContract.data).items.map(
      (item) => item.attemptQuestionId,
    );
    const retryQuestionIds = retry.questions.map((question) => question.attemptQuestionId);
    const retryResultQuestionIds = result.items.map((item) => item.attemptQuestionId);
    expect(paperResultQuestionIds).toEqual(paperQuestionIds);
    expect(retryResultQuestionIds).toEqual(retryQuestionIds);
    expect(paperQuestionIds).not.toContain(retryQuestionIds[0]);
    expect(saved.attemptQuestionId).toBe(retryQuestionIds[0]);
    expect(feedback.attemptQuestionId).toBe(retryQuestionIds[0]);
  });

  it('parses distinct cross-exam previews and the USER-owned printable creation', () => {
    const preview = parseQuestionPreviewPage(crossExamQuestionPreviewContract.data);
    const printable = parsePrintableSetCreated(userPrintableCreateContract.data);

    expect(preview.items.map((item) => item.questionId)).toEqual([51, 52]);
    expect(preview.items.map((item) => item.questionRevisionId)).toEqual([61, 63]);
    expect(preview.items.map((item) => item.examSlug)).toEqual(['example-cert', 'second-cert']);
    expect(preview.items.map((item) => item.paperId)).toEqual([41, 42]);
    expect(preview.nextCursor).toBeNull();
    expect(printable).toEqual({
      printableSetId: 71,
      expiresAt: '2026-08-12T00:00:00Z',
      questionCount: 2,
      guestToken: null,
    });
  });

  it('fixes the clock before parsing expiry and rejects the same fixture at expiry', () => {
    expect(() => parsePrintableSetCreated(userPrintableCreateContract.data)).not.toThrow();
    vi.mocked(Date.now).mockReturnValue(Date.parse('2026-08-12T00:00:00Z'));
    expect(() => parsePrintableSetCreated(userPrintableCreateContract.data)).toThrow(
      'CBT_PRINTABLE_EXPIRY_INVALID',
    );
  });

  it('parses the canonical full USER session through the production session adapter', async () => {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/users/me`, () => HttpResponse.json(userSessionContract)),
    );

    await expect(getCurrentSession()).resolves.toEqual({
      id: EXPECTED_SESSION_ID,
      displayName: 'user',
    });
  });

  it('decodes the canonical controlled asset descriptor as an exact 68-byte PNG', () => {
    expect(Object.keys(controlledAsset81Contract)).toEqual(['mimeType', 'base64']);
    expect(controlledAsset81Contract.mimeType).toBe('image/png');
    expect(controlledAsset81Contract.base64).toBe(CONTROLLED_ASSET_BASE64);
    const bytes = Buffer.from(controlledAsset81Contract.base64, 'base64');

    expect(bytes).toHaveLength(68);
    expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(bytes.toString('base64')).toBe(controlledAsset81Contract.base64);
  });
});
