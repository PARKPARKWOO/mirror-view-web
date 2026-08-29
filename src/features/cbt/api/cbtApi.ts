import { httpRequest, type HttpRequestConfig } from '../../../app/api/httpClient';
import {
  CbtContractError,
  type AttemptCreated,
  type AttemptMode,
  type AttemptStatus,
  type AttemptHistoryItem,
  type AttemptResult,
  type AttemptView,
  type CursorPage,
  type ExamCategory,
  type ExamDetail,
  type ExamSummary,
  type PaperDetail,
  type PaperSummary,
  type PracticeFeedback,
  type QuestionPreview,
  type SavedAnswer,
  type WrongAnswerRow,
  type WrongAnswerStatus,
  type WrongRetryCreated,
  parseAttemptHistoryPage,
  parseAttemptCreated,
  parseAttemptResult,
  parseAttemptView,
  parseExamDetail,
  parseExamPage,
  parsePaperDetail,
  parsePaperPage,
  parsePracticeFeedback,
  parseQuestionPreviewPage,
  parseSavedAnswer,
  parseWrongAnswerPage,
  parseWrongAnswerRow,
  parseWrongRetryCreated,
} from './contracts';
import { requirePositiveCbtId } from './cbtId';

export interface ExamFilters {
  q?: string;
  category?: ExamCategory;
  cursor?: string;
  size?: number;
}

export interface PaperFilters {
  year?: number;
  round?: string;
  subjectId?: number;
  cursor?: string;
  size?: number;
}

export interface QuestionPreviewFilters {
  examSlug?: string;
  subjectId?: number;
  year?: number;
  paperId?: number;
  cursor?: string;
  size?: number;
}

export interface AttemptHistoryFilters {
  mode?: AttemptMode;
  status?: AttemptStatus;
  cursor?: string;
  size?: number;
}

export interface WrongAnswerFilters {
  status?: WrongAnswerStatus;
  cursor?: string;
  size?: number;
}

function requireSize(size: number | undefined): number | undefined {
  if (
    size !== undefined &&
    (!Number.isSafeInteger(size) || size < 1 || size > 100)
  ) {
    throw new CbtContractError('CBT_PAGE_SIZE_INVALID');
  }
  return size;
}

function requireYear(year: number | undefined): number | undefined {
  if (
    year !== undefined &&
    (!Number.isSafeInteger(year) || year < 1900 || year > 9999)
  ) {
    throw new CbtContractError('CBT_YEAR_INVALID');
  }
  return year;
}

function requireSlug(slug: string, field: string): string {
  if (slug.length === 0 || slug.length > 120) {
    throw new CbtContractError(`${field} is invalid`);
  }
  return slug;
}

function optionalId(value: number | undefined, field: string): number | undefined {
  return value === undefined ? undefined : requirePositiveCbtId(value, field);
}

function requireEnum<T extends string>(value: T | undefined, allowed: readonly T[]): T | undefined {
  if (value !== undefined && !allowed.includes(value)) throw new CbtContractError();
  return value;
}

function requireQuestionIds(questionIds: readonly number[]): number[] {
  if (questionIds.length < 1 || questionIds.length > 200) throw new CbtContractError();
  const safe = questionIds.map((id) => requirePositiveCbtId(id, 'questionId'));
  if (new Set(safe).size !== safe.length) throw new CbtContractError();
  return safe;
}

async function requestAndParse<T, TBody = unknown>(
  config: HttpRequestConfig<TBody>,
  parse: (value: unknown) => T,
): Promise<T> {
  const value = await httpRequest<unknown, TBody>(config);
  return parse(value);
}

export const cbtApi = {
  async listMyAttempts(
    filters: AttemptHistoryFilters,
    signal?: AbortSignal,
  ): Promise<CursorPage<AttemptHistoryItem>> {
    return requestAndParse(
      {
        method: 'GET',
        url: '/api/v1/cbt/me/attempts',
        authMode: 'REQUIRED',
        params: {
          mode: requireEnum(filters.mode, ['EXAM', 'PRACTICE']),
          status: requireEnum(filters.status, ['IN_PROGRESS', 'SUBMITTED', 'ABANDONED']),
          cursor: filters.cursor,
          size: requireSize(filters.size),
        },
        signal,
      },
      parseAttemptHistoryPage,
    );
  },

  async listWrongAnswers(
    filters: WrongAnswerFilters,
    signal?: AbortSignal,
  ): Promise<CursorPage<WrongAnswerRow>> {
    return requestAndParse(
      {
        method: 'GET',
        url: '/api/v1/cbt/me/wrong-answers',
        authMode: 'REQUIRED',
        params: {
          status: requireEnum(filters.status, ['ACTIVE', 'RESOLVED']),
          cursor: filters.cursor,
          size: requireSize(filters.size),
        },
        signal,
      },
      parseWrongAnswerPage,
    );
  },

  async resolveWrongAnswer(questionId: number): Promise<WrongAnswerRow> {
    const safeId = requirePositiveCbtId(questionId, 'questionId');
    const resolved = await requestAndParse(
      {
        method: 'POST',
        url: `/api/v1/cbt/me/wrong-answers/${safeId}/resolve`,
        authMode: 'REQUIRED',
      },
      parseWrongAnswerRow,
    );
    if (resolved.questionId !== safeId) throw new CbtContractError('CBT_WRONG_RESOLVE_MISMATCH');
    return resolved;
  },

  async createWrongRetry(
    questionIds: readonly number[],
    idempotencyKey: string,
  ): Promise<WrongRetryCreated> {
    return requestAndParse(
      {
        method: 'POST',
        url: '/api/v1/cbt/me/wrong-answers/retry-attempt',
        authMode: 'REQUIRED',
        data: { questionIds: requireQuestionIds(questionIds) },
        idempotencyKey,
      },
      parseWrongRetryCreated,
    );
  },

  async listExams(filters: ExamFilters, signal?: AbortSignal): Promise<CursorPage<ExamSummary>> {
    return requestAndParse(
      {
        method: 'GET',
        url: '/api/v1/cbt/exams',
        authMode: 'NONE',
        params: {
          q: filters.q,
          category: filters.category,
          cursor: filters.cursor,
          size: requireSize(filters.size),
        },
        signal,
      },
      parseExamPage,
    );
  },

  async getExam(slug: string, signal?: AbortSignal): Promise<ExamDetail> {
    const safeSlug = encodeURIComponent(requireSlug(slug, 'examSlug'));
    return requestAndParse(
      {
        method: 'GET',
        url: `/api/v1/cbt/exams/${safeSlug}`,
        authMode: 'NONE',
        signal,
      },
      parseExamDetail,
    );
  },

  async listPapers(
    slug: string,
    filters: PaperFilters,
    signal?: AbortSignal,
  ): Promise<CursorPage<PaperSummary>> {
    const safeSlug = encodeURIComponent(requireSlug(slug, 'examSlug'));
    return requestAndParse(
      {
        method: 'GET',
        url: `/api/v1/cbt/exams/${safeSlug}/papers`,
        authMode: 'NONE',
        params: {
          year: requireYear(filters.year),
          round: filters.round,
          subjectId: optionalId(filters.subjectId, 'subjectId'),
          cursor: filters.cursor,
          size: requireSize(filters.size),
        },
        signal,
      },
      parsePaperPage,
    );
  },

  async getPaper(id: number, signal?: AbortSignal): Promise<PaperDetail> {
    const paperId = requirePositiveCbtId(id, 'paperId');
    return requestAndParse(
      {
        method: 'GET',
        url: `/api/v1/cbt/papers/${paperId}`,
        authMode: 'NONE',
        signal,
      },
      parsePaperDetail,
    );
  },

  async listQuestionPreviews(
    filters: QuestionPreviewFilters,
    signal?: AbortSignal,
  ): Promise<CursorPage<QuestionPreview>> {
    return requestAndParse(
      {
        method: 'GET',
        url: '/api/v1/cbt/questions',
        authMode: 'NONE',
        params: {
          examSlug: filters.examSlug,
          subjectId: optionalId(filters.subjectId, 'subjectId'),
          year: requireYear(filters.year),
          paperId: optionalId(filters.paperId, 'paperId'),
          cursor: filters.cursor,
          size: requireSize(filters.size),
        },
        signal,
      },
      parseQuestionPreviewPage,
    );
  },

  async createAttempt(
    body: { paperId: number; mode: AttemptMode; clientPlatform: 'WEB' },
    idempotencyKey: string,
  ): Promise<AttemptCreated> {
    const safeBody = {
      paperId: requirePositiveCbtId(body.paperId, 'paperId'),
      mode: body.mode,
      clientPlatform: body.clientPlatform,
    };
    if (!['EXAM', 'PRACTICE'].includes(safeBody.mode) || safeBody.clientPlatform !== 'WEB') {
      throw new CbtContractError('CBT_ATTEMPT_CREATE_INVALID');
    }
    return requestAndParse(
      {
        method: 'POST',
        url: '/api/v1/cbt/attempts',
        authMode: 'OPTIONAL',
        data: safeBody,
        idempotencyKey,
      },
      parseAttemptCreated,
    );
  },

  async getAttempt(id: number, token?: string): Promise<AttemptView> {
    const attemptId = requirePositiveCbtId(id, 'attemptId');
    return requestAndParse(
      {
        method: 'GET',
        url: `/api/v1/cbt/attempts/${attemptId}`,
        authMode: 'OPTIONAL',
        attemptToken: token,
      },
      parseAttemptView,
    );
  },

  async saveAnswer(
    id: number,
    qid: number,
    choiceId: number,
    token?: string,
  ): Promise<SavedAnswer> {
    const attemptId = requirePositiveCbtId(id, 'attemptId');
    const attemptQuestionId = requirePositiveCbtId(qid, 'attemptQuestionId');
    const selectedChoiceId = requirePositiveCbtId(choiceId, 'selectedChoiceId');
    return requestAndParse(
      {
        method: 'PUT',
        url: `/api/v1/cbt/attempts/${attemptId}/answers/${attemptQuestionId}`,
        authMode: 'OPTIONAL',
        attemptToken: token,
        data: { selectedChoiceId },
      },
      parseSavedAnswer,
    );
  },

  async checkAnswer(
    id: number,
    qid: number,
    choiceId: number,
    token?: string,
  ): Promise<PracticeFeedback> {
    const attemptId = requirePositiveCbtId(id, 'attemptId');
    const attemptQuestionId = requirePositiveCbtId(qid, 'attemptQuestionId');
    const selectedChoiceId = requirePositiveCbtId(choiceId, 'selectedChoiceId');
    return requestAndParse(
      {
        method: 'POST',
        url: `/api/v1/cbt/attempts/${attemptId}/answers/${attemptQuestionId}/check`,
        authMode: 'OPTIONAL',
        attemptToken: token,
        data: { selectedChoiceId },
      },
      parsePracticeFeedback,
    );
  },

  async submitAttempt(id: number, token?: string): Promise<AttemptResult> {
    const attemptId = requirePositiveCbtId(id, 'attemptId');
    return requestAndParse(
      {
        method: 'POST',
        url: `/api/v1/cbt/attempts/${attemptId}/submit`,
        authMode: 'OPTIONAL',
        attemptToken: token,
      },
      parseAttemptResult,
    );
  },

  async getResult(id: number, token?: string): Promise<AttemptResult> {
    const attemptId = requirePositiveCbtId(id, 'attemptId');
    return requestAndParse(
      {
        method: 'GET',
        url: `/api/v1/cbt/attempts/${attemptId}/result`,
        authMode: 'OPTIONAL',
        attemptToken: token,
      },
      parseAttemptResult,
    );
  },

  async claimAttempt(
    id: number,
    token: string | null,
    idempotencyKey: string,
  ): Promise<AttemptResult> {
    const attemptId = requirePositiveCbtId(id, 'attemptId');
    return requestAndParse(
      {
        method: 'POST',
        url: `/api/v1/cbt/attempts/${attemptId}/claim`,
        authMode: 'REQUIRED',
        attemptToken: token ?? undefined,
        idempotencyKey,
      },
      parseAttemptResult,
    );
  },
};
