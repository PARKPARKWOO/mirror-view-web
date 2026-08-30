import { httpRequest, type HttpRequestConfig } from '../../../app/api/httpClient';
import {
  CbtContractError,
  type AnswerMode,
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
  type PrintOptions,
  type PrintablePreview,
  type PrintableSetCreateRequest,
  type PrintableSetCreated,
  type PrintableSetMeta,
  type PracticeFeedback,
  type QuestionPreview,
  type SavedAnswer,
  type WrongAnswerRow,
  type WrongAnswerStatus,
  type WrongRetryCreated,
  type WrongPrintableSetCreateRequest,
  parseAttemptHistoryPage,
  parseAttemptCreated,
  parseAttemptResult,
  parseAttemptView,
  parseExamDetail,
  parseExamPage,
  parsePaperDetail,
  parsePaperPage,
  parsePrintablePreview,
  parsePrintableSetMeta,
  parsePrintableSetCreated,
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

function requireQuestionIds(questionIds: unknown): number[] {
  return requirePositiveUniqueIds(questionIds, 'questionId', false, 200);
}

function requireRequestRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
  }
  return value as Record<string, unknown>;
}

function requireExactRequestKeys(
  record: Record<string, unknown>,
  expected: readonly string[],
): void {
  const actual = Object.keys(record).sort();
  const sortedExpected = [...expected].sort();
  if (
    actual.length !== sortedExpected.length ||
    actual.some((key, index) => key !== sortedExpected[index])
  ) {
    throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
  }
}

function requirePositiveUniqueIds(
  value: unknown,
  field: string,
  allowEmpty: boolean,
  maximum: number,
): number[] {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0) || value.length > maximum) {
    throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
  }
  const safe = value.map((id) => requirePositiveCbtId(id, field));
  if (new Set(safe).size !== safe.length) throw new CbtContractError();
  return safe;
}

function requirePrintOptions(value: unknown): PrintOptions {
  const options = requireRequestRecord(value);
  requireExactRequestKeys(options, [
    'showSource',
    'showPageNumber',
    'shuffleChoices',
    'showWorkingSpace',
    'showUserAnswer',
  ]);
  if (
    typeof options.showSource !== 'boolean' ||
    typeof options.showPageNumber !== 'boolean' ||
    typeof options.shuffleChoices !== 'boolean' ||
    typeof options.showWorkingSpace !== 'boolean' ||
    typeof options.showUserAnswer !== 'boolean'
  ) {
    throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
  }
  return {
    showSource: options.showSource,
    showPageNumber: options.showPageNumber,
    shuffleChoices: options.shuffleChoices,
    showWorkingSpace: options.showWorkingSpace,
    showUserAnswer: options.showUserAnswer,
  };
}

function requireAnswerMode(value: unknown): AnswerMode {
  if (
    value !== 'QUESTIONS_ONLY' &&
    value !== 'SEPARATE_ANSWER_KEY' &&
    value !== 'ANSWER_AND_EXPLANATION'
  ) {
    throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
  }
  return value;
}

function requireRandomYears(value: unknown): number[] {
  if (!Array.isArray(value) || value.length > 8_100) {
    throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
  }
  const years = value.map((year) => {
    if (
      typeof year !== 'number' ||
      !Number.isSafeInteger(year) ||
      year < 1900 ||
      year > 9999
    ) {
      throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
    }
    return year;
  });
  if (new Set(years).size !== years.length) {
    throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
  }
  return years;
}

function requireRandomRounds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 10_000) {
    throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
  }
  const rounds = value.map((round) => {
    if (
      typeof round !== 'string' ||
      round.length === 0 ||
      round.length > 80 ||
      round.trim() !== round
    ) {
      throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
    }
    return round;
  });
  if (new Set(rounds).size !== rounds.length) {
    throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
  }
  return rounds;
}

function requirePrintableCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 200) {
    throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
  }
  return value;
}

function requirePrintableSetCreateRequest(value: unknown): PrintableSetCreateRequest {
  const request = requireRequestRecord(value);
  const answerMode = requireAnswerMode(request.answerMode);
  const options = requirePrintOptions(request.options);

  if (request.type === 'FULL_PAPER') {
    requireExactRequestKeys(request, ['type', 'paperId', 'answerMode', 'options']);
    return {
      type: 'FULL_PAPER',
      paperId: requirePositiveCbtId(request.paperId, 'paperId'),
      answerMode,
      options,
    };
  }

  if (request.type === 'RANDOM') {
    requireExactRequestKeys(request, [
      'type',
      'examSlug',
      'subjectIds',
      'years',
      'rounds',
      'questionCount',
      'answerMode',
      'options',
    ]);
    if (
      typeof request.examSlug !== 'string' ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(request.examSlug)
    ) {
      throw new CbtContractError('CBT_PRINTABLE_REQUEST_INVALID');
    }
    return {
      type: 'RANDOM',
      examSlug: request.examSlug,
      subjectIds: requirePositiveUniqueIds(request.subjectIds, 'subjectId', true, 10_000),
      years: requireRandomYears(request.years),
      rounds: requireRandomRounds(request.rounds),
      questionCount: requirePrintableCount(request.questionCount),
      answerMode,
      options,
    };
  }

  if (request.type === 'MANUAL') {
    requireExactRequestKeys(request, ['type', 'questionIds', 'answerMode', 'options']);
    return {
      type: 'MANUAL',
      questionIds: requireQuestionIds(request.questionIds),
      answerMode,
      options,
    };
  }

  throw new CbtContractError('CBT_PRINTABLE_TYPE_INVALID');
}

function requireWrongPrintableSetCreateRequest(value: unknown): WrongPrintableSetCreateRequest {
  const request = requireRequestRecord(value);
  requireExactRequestKeys(request, ['questionIds', 'answerMode', 'options']);
  return {
    questionIds: requireQuestionIds(request.questionIds),
    answerMode: requireAnswerMode(request.answerMode),
    options: requirePrintOptions(request.options),
  };
}

async function requestAndParse<T, TBody = unknown>(
  config: HttpRequestConfig<TBody>,
  parse: (value: unknown) => T,
): Promise<T> {
  const value = await httpRequest<unknown, TBody>(config);
  return parse(value);
}

export const cbtApi = {
  async createPrintableSet(
    body: PrintableSetCreateRequest,
    idempotencyKey: string,
  ): Promise<PrintableSetCreated> {
    const safeBody = requirePrintableSetCreateRequest(body);
    return requestAndParse(
      {
        method: 'POST',
        url: '/api/v1/cbt/printable-sets',
        authMode: 'OPTIONAL',
        data: safeBody,
        idempotencyKey,
      },
      parsePrintableSetCreated,
    );
  },

  async createWrongPrintableSet(
    body: WrongPrintableSetCreateRequest,
    idempotencyKey: string,
  ): Promise<PrintableSetCreated> {
    const safeBody = requireWrongPrintableSetCreateRequest(body);
    return requestAndParse(
      {
        method: 'POST',
        url: '/api/v1/cbt/me/wrong-answers/printable-set',
        authMode: 'REQUIRED',
        data: safeBody,
        idempotencyKey,
      },
      parsePrintableSetCreated,
    );
  },

  async getPrintableSet(
    id: number,
    printableToken?: string,
    signal?: AbortSignal,
  ): Promise<PrintableSetMeta> {
    const printableSetId = requirePositiveCbtId(id, 'printableSetId');
    const set = await requestAndParse(
      {
        method: 'GET',
        url: `/api/v1/cbt/printable-sets/${printableSetId}`,
        authMode: 'OPTIONAL',
        printableToken,
        signal,
      },
      parsePrintableSetMeta,
    );
    if (set.printableSetId !== printableSetId) {
      throw new CbtContractError('CBT_PRINTABLE_SET_MISMATCH');
    }
    return set;
  },

  async getPrintablePreview(
    id: number,
    printableToken?: string,
    signal?: AbortSignal,
  ): Promise<PrintablePreview> {
    const printableSetId = requirePositiveCbtId(id, 'printableSetId');
    const preview = await requestAndParse(
      {
        method: 'GET',
        url: `/api/v1/cbt/printable-sets/${printableSetId}/preview`,
        authMode: 'OPTIONAL',
        printableToken,
        signal,
      },
      parsePrintablePreview,
    );
    if (preview.set.printableSetId !== printableSetId) {
      throw new CbtContractError('CBT_PRINTABLE_SET_MISMATCH');
    }
    return preview;
  },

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
