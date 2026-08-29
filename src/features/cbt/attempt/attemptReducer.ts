import { ApiError } from '../../../app/api/apiError';
import type {
  AttemptQuestion,
  AttemptView,
  PracticeFeedback,
} from '../api/contracts';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'retry-needed';
export type AttemptQuestionView = AttemptQuestion;

export interface AttemptQuestionState {
  view: AttemptQuestionView;
  draftChoiceId: number | null;
  saveStatus: SaveStatus;
  feedback: PracticeFeedback | null;
  queuedChoiceId: number | null;
}

export interface AttemptState {
  attempt: AttemptView;
  questions: Record<number, AttemptQuestionState>;
  activeQuestionId: number;
  submitting: boolean;
  submitRequested: boolean;
  fatalError: ApiError | null;
}

export type AttemptAction =
  | { type: 'SELECT'; qid: number; choiceId: number }
  | { type: 'SAVE_SUCCEEDED'; qid: number; choiceId: number }
  | { type: 'SAVE_FAILED'; qid: number }
  | { type: 'RETRY_SAVE'; qid: number }
  | { type: 'PRACTICE_CHECK_SUCCEEDED'; qid: number; feedback: PracticeFeedback }
  | { type: 'SET_ACTIVE'; qid: number }
  | { type: 'SUBMIT_REQUESTED' }
  | { type: 'SUBMIT_FAILED'; error: ApiError };

function replaceQuestion(
  state: AttemptState,
  qid: number,
  nextQuestion: AttemptQuestionState,
): AttemptState {
  return {
    ...state,
    questions: {
      ...state.questions,
      [qid]: nextQuestion,
    },
  };
}

function isKnownChoice(question: AttemptQuestionState, choiceId: number): boolean {
  return (
    Number.isSafeInteger(choiceId) &&
    choiceId > 0 &&
    question.view.choices.some((choice) => choice.id === choiceId)
  );
}

export function createAttemptState(attempt: AttemptView): AttemptState {
  const orderedQuestions = [...attempt.questions].sort(
    (left, right) => left.sequence - right.sequence,
  );
  const questions = Object.fromEntries(
    orderedQuestions.map((view) => [
      view.attemptQuestionId,
      {
        view,
        draftChoiceId: view.selectedChoiceId,
        saveStatus: view.selectedChoiceId === null ? 'idle' : 'saved',
        feedback: null,
        queuedChoiceId: null,
      } satisfies AttemptQuestionState,
    ]),
  );

  return {
    attempt,
    questions,
    activeQuestionId: orderedQuestions[0]?.attemptQuestionId ?? 0,
    submitting: false,
    submitRequested: false,
    fatalError: null,
  };
}

export function attemptReducer(state: AttemptState, action: AttemptAction): AttemptState {
  if (action.type === 'SUBMIT_REQUESTED') {
    if (state.submitRequested) return state;
    return {
      ...state,
      submitting: true,
      submitRequested: true,
      fatalError: null,
    };
  }

  if (action.type === 'SUBMIT_FAILED') {
    return {
      ...state,
      submitting: false,
      submitRequested: false,
      fatalError: action.error,
    };
  }

  if (action.type === 'SET_ACTIVE') {
    if (!(action.qid in state.questions) || state.activeQuestionId === action.qid) {
      return state;
    }
    return { ...state, activeQuestionId: action.qid };
  }

  const question = state.questions[action.qid];
  if (question === undefined) return state;

  if (action.type === 'SELECT') {
    if (
      state.submitting ||
      state.attempt.status !== 'IN_PROGRESS' ||
      (state.attempt.mode === 'PRACTICE' && question.view.checked) ||
      !isKnownChoice(question, action.choiceId) ||
      question.draftChoiceId === action.choiceId
    ) {
      return state;
    }

    return replaceQuestion(state, action.qid, {
      ...question,
      draftChoiceId: action.choiceId,
      saveStatus: 'saving',
      queuedChoiceId: question.saveStatus === 'saving' ? action.choiceId : null,
    });
  }

  if (action.type === 'SAVE_SUCCEEDED') {
    if (!isKnownChoice(question, action.choiceId)) return state;

    if (question.draftChoiceId !== action.choiceId) {
      return replaceQuestion(state, action.qid, {
        ...question,
        saveStatus: 'saving',
        queuedChoiceId: null,
      });
    }

    return replaceQuestion(state, action.qid, {
      ...question,
      view: { ...question.view, selectedChoiceId: action.choiceId },
      saveStatus: 'saved',
      queuedChoiceId: null,
    });
  }

  if (action.type === 'SAVE_FAILED') {
    if (question.draftChoiceId === null) return state;
    return replaceQuestion(state, action.qid, {
      ...question,
      saveStatus: 'retry-needed',
      queuedChoiceId: question.draftChoiceId,
    });
  }

  if (action.type === 'RETRY_SAVE') {
    if (question.saveStatus !== 'retry-needed' || question.draftChoiceId === null) {
      return state;
    }
    return replaceQuestion(state, action.qid, {
      ...question,
      saveStatus: 'saving',
      queuedChoiceId: null,
    });
  }

  if (action.type === 'PRACTICE_CHECK_SUCCEEDED') {
    if (
      state.attempt.mode !== 'PRACTICE' ||
      action.feedback.attemptQuestionId !== action.qid
    ) {
      return state;
    }
    const withFeedback = replaceQuestion(state, action.qid, {
      ...question,
      view: { ...question.view, checked: true },
      feedback: action.feedback,
    });
    return {
      ...withFeedback,
      attempt: {
        ...state.attempt,
        status: action.feedback.attemptStatus,
      },
    };
  }

  return state;
}
