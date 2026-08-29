import { describe, expect, it } from 'vitest';

import type { AttemptView } from '../api/contracts';
import {
  attemptReducer,
  createAttemptState,
  type AttemptQuestionState,
} from './attemptReducer';

function attemptFixture(overrides: Partial<AttemptView> = {}): AttemptView {
  return {
    id: 41,
    sourceType: 'PAPER',
    mode: 'PRACTICE',
    status: 'IN_PROGRESS',
    startedAt: '2026-08-11T00:00:00Z',
    deadlineAt: null,
    submittedAt: null,
    totalCount: 2,
    questions: [
      {
        attemptQuestionId: 91,
        questionRevisionId: 61,
        sequence: 1,
        subjectName: 'Core',
        body: 'Which option is correct?',
        choices: [
          { id: 71, choiceNo: 1, content: 'Alpha' },
          { id: 72, choiceNo: 2, content: 'Beta' },
        ],
        assets: [],
        selectedChoiceId: 71,
        checked: false,
      },
      {
        attemptQuestionId: 92,
        questionRevisionId: 62,
        sequence: 2,
        subjectName: 'Core',
        body: 'Choose the second answer.',
        choices: [
          { id: 73, choiceNo: 1, content: 'Gamma' },
          { id: 74, choiceNo: 2, content: 'Delta' },
        ],
        assets: [],
        selectedChoiceId: null,
        checked: false,
      },
    ],
    ...overrides,
  };
}

describe('attemptReducer', () => {
  it('initializes drafts and save state only from the exact server answer fields', () => {
    const attempt = attemptFixture();
    const state = createAttemptState(attempt);

    expect(state.attempt).toBe(attempt);
    expect(state.questions[91]).toEqual({
      view: attempt.questions[0],
      draftChoiceId: 71,
      saveStatus: 'saved',
      feedback: null,
      queuedChoiceId: null,
    });
    expect(state.questions[92]).toEqual({
      view: attempt.questions[1],
      draftChoiceId: null,
      saveStatus: 'idle',
      feedback: null,
      queuedChoiceId: null,
    });
    expect(Object.keys(state.questions[91] as AttemptQuestionState).sort()).toEqual([
      'draftChoiceId',
      'feedback',
      'queuedChoiceId',
      'saveStatus',
      'view',
    ]);
    expect(JSON.stringify(state)).not.toContain('answerVersion');
    expect(JSON.stringify(state)).not.toContain('clientAnswer');
  });

  it('SELECT changes only the numeric question and marks its first request as saving', () => {
    const initial = createAttemptState(attemptFixture());
    const next = attemptReducer(initial, { type: 'SELECT', qid: 92, choiceId: 74 });

    expect(next.questions[91]).toBe(initial.questions[91]);
    expect(next.questions[92]).toMatchObject({
      draftChoiceId: 74,
      saveStatus: 'saving',
      queuedChoiceId: null,
    });
  });

  it('keeps only the latest queued numeric choice while an earlier save is active', () => {
    const initial = createAttemptState(attemptFixture());
    const first = attemptReducer(initial, { type: 'SELECT', qid: 92, choiceId: 73 });
    const second = attemptReducer(first, { type: 'SELECT', qid: 92, choiceId: 74 });
    const third = attemptReducer(second, { type: 'SELECT', qid: 92, choiceId: 73 });

    expect(third.questions[92]).toMatchObject({
      draftChoiceId: 73,
      saveStatus: 'saving',
      queuedChoiceId: 73,
    });
  });

  it('does not let an earlier response overwrite a later draft or server-owned answer state', () => {
    const initial = createAttemptState(attemptFixture());
    const first = attemptReducer(initial, { type: 'SELECT', qid: 92, choiceId: 73 });
    const queued = attemptReducer(first, { type: 'SELECT', qid: 92, choiceId: 74 });
    const earlierCompleted = attemptReducer(queued, {
      type: 'SAVE_SUCCEEDED',
      qid: 92,
      choiceId: 73,
    });

    expect(earlierCompleted.questions[92]).toMatchObject({
      draftChoiceId: 74,
      saveStatus: 'saving',
      queuedChoiceId: null,
    });
    expect(earlierCompleted.questions[92]?.view.selectedChoiceId).toBeNull();

    const latestCompleted = attemptReducer(earlierCompleted, {
      type: 'SAVE_SUCCEEDED',
      qid: 92,
      choiceId: 74,
    });
    expect(latestCompleted.questions[92]).toMatchObject({
      draftChoiceId: 74,
      saveStatus: 'saved',
      queuedChoiceId: null,
    });
    expect(latestCompleted.questions[92]?.view.selectedChoiceId).toBe(74);
  });

  it('returns the same state for duplicate choices and locked practice questions', () => {
    const initial = createAttemptState(attemptFixture());

    expect(attemptReducer(initial, { type: 'SELECT', qid: 91, choiceId: 71 })).toBe(initial);

    const lockedAttempt = attemptFixture({
      questions: attemptFixture().questions.map((question) =>
        question.attemptQuestionId === 91 ? { ...question, checked: true } : question,
      ),
    });
    const locked = createAttemptState(lockedAttempt);
    expect(attemptReducer(locked, { type: 'SELECT', qid: 91, choiceId: 72 })).toBe(locked);
  });

  it('keeps the latest draft retryable after a failure and retries only that value', () => {
    const initial = createAttemptState(attemptFixture());
    const saving = attemptReducer(initial, { type: 'SELECT', qid: 92, choiceId: 74 });
    const failed = attemptReducer(saving, { type: 'SAVE_FAILED', qid: 92 });

    expect(failed.questions[92]).toMatchObject({
      draftChoiceId: 74,
      saveStatus: 'retry-needed',
      queuedChoiceId: 74,
    });

    const retrying = attemptReducer(failed, { type: 'RETRY_SAVE', qid: 92 });
    expect(retrying.questions[92]).toMatchObject({
      draftChoiceId: 74,
      saveStatus: 'saving',
      queuedChoiceId: null,
    });
  });

  it('locks only the successfully checked practice question', () => {
    const initial = createAttemptState(attemptFixture());
    const feedback = {
      attemptQuestionId: 92,
      outcome: 'INCORRECT' as const,
      correctChoiceId: 74,
      explanation: 'Delta is correct.',
      sourceLabel: 'Example Authority archive',
      attemptStatus: 'IN_PROGRESS' as const,
    };
    const checked = attemptReducer(initial, {
      type: 'PRACTICE_CHECK_SUCCEEDED',
      qid: 92,
      feedback,
    });

    expect(checked.questions[92]?.feedback).toBe(feedback);
    expect(checked.questions[92]?.view.checked).toBe(true);
    expect(checked.questions[91]).toBe(initial.questions[91]);
    expect(attemptReducer(checked, { type: 'SELECT', qid: 92, choiceId: 73 })).toBe(
      checked,
    );
  });

  it('accepts the server attempt status returned by a successful practice check', () => {
    const initial = createAttemptState(attemptFixture());
    const checked = attemptReducer(initial, {
      type: 'PRACTICE_CHECK_SUCCEEDED',
      qid: 92,
      feedback: {
        attemptQuestionId: 92,
        outcome: 'CORRECT',
        correctChoiceId: 74,
        explanation: null,
        sourceLabel: 'Example Authority archive',
        attemptStatus: 'SUBMITTED',
      },
    });

    expect(checked.attempt.status).toBe('SUBMITTED');
  });

  it('freezes selections synchronously when terminal submission is requested', () => {
    const initial = createAttemptState(attemptFixture());
    const submitting = attemptReducer(initial, { type: 'SUBMIT_REQUESTED' });

    expect(submitting.submitting).toBe(true);
    expect(submitting.submitRequested).toBe(true);
    expect(attemptReducer(submitting, { type: 'SELECT', qid: 92, choiceId: 74 })).toBe(
      submitting,
    );
  });
});
