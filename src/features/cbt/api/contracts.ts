import { requirePositiveCbtId } from './cbtId';
import { isCanonicalUtcInstant } from './isoInstant';

export type ISO8601 = string;
export type ExamCategory = 'PUBLIC_SERVICE' | 'CERTIFICATION';
export type AttemptMode = 'EXAM' | 'PRACTICE';
export type AttemptSourceType = 'PAPER' | 'WRONG_RETRY';
export type AttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'ABANDONED';
export type AnswerOutcome = 'CORRECT' | 'INCORRECT' | 'OMITTED';
export type ControlledAssetMimeType = 'image/png' | 'image/jpeg' | 'image/webp';
export type AnswerMode = 'QUESTIONS_ONLY' | 'SEPARATE_ANSWER_KEY' | 'ANSWER_AND_EXPLANATION';
export type PrintableSetType = 'FULL_PAPER' | 'RANDOM' | 'MANUAL' | 'WRONG';

export interface PrintOptions {
  showSource: boolean;
  showPageNumber: boolean;
  shuffleChoices: boolean;
  showWorkingSpace: boolean;
  showUserAnswer: boolean;
}

interface PrintableBase {
  answerMode: AnswerMode;
  options: PrintOptions;
}

export type PrintableSetCreateRequest =
  | (PrintableBase & { type: 'FULL_PAPER'; paperId: number })
  | (PrintableBase & {
      type: 'RANDOM';
      examSlug: string;
      subjectIds: number[];
      years: number[];
      rounds: string[];
      questionCount: number;
    })
  | (PrintableBase & { type: 'MANUAL'; questionIds: number[] });
export type WrongPrintableSetCreateRequest = PrintableBase & { questionIds: number[] };

export interface PrintableSetCreated {
  printableSetId: number;
  expiresAt: ISO8601;
  questionCount: number;
  guestToken: string | null;
}

export interface PrintableSetMeta {
  printableSetId: number;
  type: PrintableSetType;
  answerMode: AnswerMode;
  title: string;
  options: PrintOptions;
  expiresAt: ISO8601;
  questionCount: number;
}

export interface PrintQuestion {
  sequence: number;
  questionId: number;
  questionRevisionId: number;
  subjectName: string;
  body: string;
  choices: Choice[];
  assets: ControlledAsset[];
  sourceDisplay: string | null;
}

export interface PrintAnswer {
  sequence: number;
  correctChoiceNo: number;
}

export interface PrintExplanation extends PrintAnswer {
  explanation: string | null;
  userChoiceNo: number | null;
}

type PrintableMetaWithAnswerMode<TMode extends AnswerMode> = Omit<
  PrintableSetMeta,
  'answerMode'
> & { answerMode: TMode };

export type PrintablePreview =
  | {
      set: PrintableMetaWithAnswerMode<'QUESTIONS_ONLY'>;
      questions: PrintQuestion[];
      answerKey?: never;
      answers?: never;
    }
  | {
      set: PrintableMetaWithAnswerMode<'SEPARATE_ANSWER_KEY'>;
      questions: PrintQuestion[];
      answerKey: PrintAnswer[];
      answers?: never;
    }
  | {
      set: PrintableMetaWithAnswerMode<'ANSWER_AND_EXPLANATION'>;
      questions: PrintQuestion[];
      answerKey?: never;
      answers: PrintExplanation[];
    };

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Subject {
  id: number;
  name: string;
  order: number;
}

export interface ExamSummary {
  slug: string;
  name: string;
  category: ExamCategory;
  organization: string;
  publishedPaperCount: number;
}

export interface ExamDetail extends ExamSummary {
  subjects: Subject[];
  years: number[];
}

export interface PaperSummary {
  id: number;
  examSlug: string;
  title: string;
  year: number;
  round: string;
  examDate: string | null;
  durationMinutes: number;
  questionCount: number;
}

export interface PaperSubject extends Subject {
  questionCount: number;
}

export interface PaperDetail extends PaperSummary {
  subjects: PaperSubject[];
  practiceAvailable: boolean;
  examAvailable: boolean;
  sourceLabels: string[];
}

export interface Choice {
  id: number;
  choiceNo: number;
  content: string;
}

export interface ControlledAsset {
  id: number;
  url: string;
  alt: string;
  mimeType: ControlledAssetMimeType;
}

export interface QuestionPreview {
  questionId: number;
  questionRevisionId: number;
  examSlug: string;
  examName: string;
  paperId: number;
  subject: Subject;
  sequence: number;
  bodyPreview: string;
  choices: Choice[];
  assets: ControlledAsset[];
  sourceDisplay: string;
  printAllowed: boolean;
}

export interface AttemptCreated {
  attemptId: number;
  status: AttemptStatus;
  startedAt: ISO8601;
  deadlineAt: ISO8601 | null;
  expiresAt: ISO8601 | null;
  guestToken: string | null;
}

export interface AttemptQuestion {
  attemptQuestionId: number;
  questionRevisionId: number;
  sequence: number;
  subjectName: string;
  body: string;
  choices: Choice[];
  assets: ControlledAsset[];
  selectedChoiceId: number | null;
  checked: boolean;
}

export interface AttemptView {
  id: number;
  sourceType: AttemptSourceType;
  mode: AttemptMode;
  status: AttemptStatus;
  startedAt: ISO8601;
  deadlineAt: ISO8601 | null;
  submittedAt: ISO8601 | null;
  totalCount: number;
  questions: AttemptQuestion[];
}

export interface SavedAnswer {
  attemptQuestionId: number;
  selectedChoiceId: number;
  answerState: 'SAVED';
}

export interface PracticeFeedback {
  attemptQuestionId: number;
  outcome: AnswerOutcome;
  correctChoiceId: number;
  explanation: string | null;
  sourceLabel: string;
  attemptStatus: AttemptStatus;
}

export interface AttemptResultItem {
  attemptQuestionId: number;
  sequence: number;
  body: string;
  choices: Choice[];
  assets: ControlledAsset[];
  selectedChoiceId: number | null;
  outcome: AnswerOutcome;
  correctChoiceId: number;
  explanation: string | null;
  sourceLabel: string;
  correctedSinceAttempt: boolean;
}

export interface AttemptResult {
  attemptId: number;
  score: number;
  correctCount: number;
  totalCount: number;
  submittedAt: ISO8601;
  items: AttemptResultItem[];
}

export interface AttemptHistoryItem {
  attemptId: number;
  sourceType: AttemptSourceType;
  examName: string | null;
  paperTitle: string | null;
  mode: AttemptMode;
  status: AttemptStatus;
  submittedAt: ISO8601 | null;
  score: number | null;
  correctCount: number | null;
  totalCount: number;
}

export type WrongAnswerStatus = 'ACTIVE' | 'RESOLVED';

export interface WrongAnswerRow {
  questionId: number;
  currentQuestionRevisionId: number;
  status: WrongAnswerStatus;
  wrongCount: number;
  lastWrongAt: ISO8601;
  subjectName: string;
  bodyPreview: string;
  correctedSinceLastWrong: boolean;
}

export interface WrongRetryCreated {
  attemptId: number;
  includedCount: number;
  excludedCount: number;
}

export class CbtContractError extends Error {
  constructor(message = 'CBT_CONTRACT_INVALID') {
    super(message);
    this.name = 'CbtContractError';
  }
}

const allowedAssetMimeTypes = new Set<ControlledAssetMimeType>([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

function requireRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new CbtContractError();
  }

  return value as Record<string, unknown>;
}

function requireExactKeys(record: Record<string, unknown>, keys: readonly string[]): void {
  const actual = Object.keys(record).sort();
  const expected = [...keys].sort();

  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    throw new CbtContractError();
  }
}

function requireString(value: unknown): string {
  if (typeof value !== 'string') throw new CbtContractError();
  return value;
}

function requireNullableString(value: unknown): string | null {
  return value === null ? null : requireString(value);
}

function requireBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new CbtContractError();
  return value;
}

function requireNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new CbtContractError();
  return value;
}

function requireInteger(value: unknown, minimum = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) {
    throw new CbtContractError();
  }
  return value;
}

function requireNullableId(value: unknown, field: string): number | null {
  return value === null ? null : requirePositiveCbtId(value, field);
}

function requireArray<T>(value: unknown, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new CbtContractError();
  return value.map(parse);
}

function requireLiteral<T extends string>(value: unknown, allowed: ReadonlySet<T>): T {
  if (typeof value !== 'string' || !allowed.has(value as T)) throw new CbtContractError();
  return value as T;
}

const examCategories = new Set<ExamCategory>(['PUBLIC_SERVICE', 'CERTIFICATION']);
const attemptModes = new Set<AttemptMode>(['EXAM', 'PRACTICE']);
const attemptSourceTypes = new Set<AttemptSourceType>(['PAPER', 'WRONG_RETRY']);
const attemptStatuses = new Set<AttemptStatus>(['IN_PROGRESS', 'SUBMITTED', 'ABANDONED']);
const answerOutcomes = new Set<AnswerOutcome>(['CORRECT', 'INCORRECT', 'OMITTED']);
const wrongAnswerStatuses = new Set<WrongAnswerStatus>(['ACTIVE', 'RESOLVED']);

export function requireControlledAsset(value: unknown): ControlledAsset {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new CbtContractError('CBT_ASSET_INVALID');
  }

  const asset = value as Record<string, unknown>;
  if (Object.keys(asset).sort().join(',') !== 'alt,id,mimeType,url') {
    throw new CbtContractError('CBT_ASSET_INVALID');
  }

  const id = requirePositiveCbtId(asset.id, 'assetId');
  const expectedUrl = `/api/v1/cbt/assets/${id}`;
  if (
    asset.url !== expectedUrl ||
    new URL(expectedUrl, window.location.origin).origin !== window.location.origin ||
    typeof asset.alt !== 'string' ||
    !allowedAssetMimeTypes.has(String(asset.mimeType) as ControlledAssetMimeType)
  ) {
    throw new CbtContractError('CBT_ASSET_INVALID');
  }

  return {
    id,
    url: expectedUrl,
    alt: asset.alt,
    mimeType: asset.mimeType as ControlledAssetMimeType,
  };
}

function parseSubject(value: unknown): Subject {
  const subject = requireRecord(value);
  requireExactKeys(subject, ['id', 'name', 'order']);
  return {
    id: requirePositiveCbtId(subject.id, 'subjectId'),
    name: requireString(subject.name),
    order: requirePositiveCbtId(subject.order, 'subjectOrder'),
  };
}

function parsePaperSubject(value: unknown): PaperSubject {
  const subject = requireRecord(value);
  requireExactKeys(subject, ['id', 'name', 'order', 'questionCount']);
  return {
    id: requirePositiveCbtId(subject.id, 'subjectId'),
    name: requireString(subject.name),
    order: requirePositiveCbtId(subject.order, 'subjectOrder'),
    questionCount: requireInteger(subject.questionCount),
  };
}

function parseChoice(value: unknown): Choice {
  const choice = requireRecord(value);
  requireExactKeys(choice, ['id', 'choiceNo', 'content']);
  return {
    id: requirePositiveCbtId(choice.id, 'choiceId'),
    choiceNo: requirePositiveCbtId(choice.choiceNo, 'choiceNo'),
    content: requireString(choice.content),
  };
}

function parseExamSummary(value: unknown): ExamSummary {
  const exam = requireRecord(value);
  requireExactKeys(exam, ['slug', 'name', 'category', 'organization', 'publishedPaperCount']);
  return {
    slug: requireString(exam.slug),
    name: requireString(exam.name),
    category: requireLiteral(exam.category, examCategories),
    organization: requireString(exam.organization),
    publishedPaperCount: requireInteger(exam.publishedPaperCount),
  };
}

function parsePaperSummary(value: unknown): PaperSummary {
  const paper = requireRecord(value);
  requireExactKeys(paper, [
    'id',
    'examSlug',
    'title',
    'year',
    'round',
    'examDate',
    'durationMinutes',
    'questionCount',
  ]);
  return {
    id: requirePositiveCbtId(paper.id, 'paperId'),
    examSlug: requireString(paper.examSlug),
    title: requireString(paper.title),
    year: requireInteger(paper.year, 1900),
    round: requireString(paper.round),
    examDate: requireNullableString(paper.examDate),
    durationMinutes: requirePositiveCbtId(paper.durationMinutes, 'durationMinutes'),
    questionCount: requireInteger(paper.questionCount),
  };
}

function parseQuestionPreview(value: unknown): QuestionPreview {
  const question = requireRecord(value);
  requireExactKeys(question, [
    'questionId',
    'questionRevisionId',
    'examSlug',
    'examName',
    'paperId',
    'subject',
    'sequence',
    'bodyPreview',
    'choices',
    'assets',
    'sourceDisplay',
    'printAllowed',
  ]);
  const choices = requireArray(question.choices, parseChoice);
  if (
    choices.length < 2 ||
    new Set(choices.map((choice) => choice.id)).size !== choices.length ||
    new Set(choices.map((choice) => choice.choiceNo)).size !== choices.length ||
    choices.some((choice) => choice.choiceNo > choices.length)
  ) {
    throw new CbtContractError('CBT_PREVIEW_CHOICES_INVALID');
  }
  return {
    questionId: requirePositiveCbtId(question.questionId, 'questionId'),
    questionRevisionId: requirePositiveCbtId(question.questionRevisionId, 'questionRevisionId'),
    examSlug: requireString(question.examSlug),
    examName: requireString(question.examName),
    paperId: requirePositiveCbtId(question.paperId, 'paperId'),
    subject: parseSubject(question.subject),
    sequence: requirePositiveCbtId(question.sequence, 'sequence'),
    bodyPreview: requireString(question.bodyPreview),
    choices,
    assets: requireArray(question.assets, requireControlledAsset),
    sourceDisplay: requireString(question.sourceDisplay),
    printAllowed: requireBoolean(question.printAllowed),
  };
}

function parseCursorPage<T>(value: unknown, parseItem: (item: unknown) => T): CursorPage<T> {
  const page = requireRecord(value);
  requireExactKeys(page, ['items', 'nextCursor']);
  return {
    items: requireArray(page.items, parseItem),
    nextCursor: requireNullableString(page.nextCursor),
  };
}

export function parseExamPage(value: unknown): CursorPage<ExamSummary> {
  return parseCursorPage(value, parseExamSummary);
}

export function parseExamDetail(value: unknown): ExamDetail {
  const exam = requireRecord(value);
  requireExactKeys(exam, [
    'slug',
    'name',
    'category',
    'organization',
    'publishedPaperCount',
    'subjects',
    'years',
  ]);
  return {
    slug: requireString(exam.slug),
    name: requireString(exam.name),
    category: requireLiteral(exam.category, examCategories),
    organization: requireString(exam.organization),
    publishedPaperCount: requireInteger(exam.publishedPaperCount),
    subjects: requireArray(exam.subjects, parseSubject),
    years: requireArray(exam.years, (year) => requireInteger(year, 1900)),
  };
}

export function parsePaperPage(value: unknown): CursorPage<PaperSummary> {
  return parseCursorPage(value, parsePaperSummary);
}

export function parsePaperDetail(value: unknown): PaperDetail {
  const paper = requireRecord(value);
  requireExactKeys(paper, [
    'id',
    'examSlug',
    'title',
    'year',
    'round',
    'examDate',
    'durationMinutes',
    'questionCount',
    'subjects',
    'practiceAvailable',
    'examAvailable',
    'sourceLabels',
  ]);
  return {
    id: requirePositiveCbtId(paper.id, 'paperId'),
    examSlug: requireString(paper.examSlug),
    title: requireString(paper.title),
    year: requireInteger(paper.year, 1900),
    round: requireString(paper.round),
    examDate: requireNullableString(paper.examDate),
    durationMinutes: requirePositiveCbtId(paper.durationMinutes, 'durationMinutes'),
    questionCount: requireInteger(paper.questionCount),
    subjects: requireArray(paper.subjects, parsePaperSubject),
    practiceAvailable: requireBoolean(paper.practiceAvailable),
    examAvailable: requireBoolean(paper.examAvailable),
    sourceLabels: requireArray(paper.sourceLabels, requireString),
  };
}

export function parseQuestionPreviewPage(value: unknown): CursorPage<QuestionPreview> {
  return parseCursorPage(value, parseQuestionPreview);
}

export function parseAttemptCreated(value: unknown): AttemptCreated {
  const attempt = requireRecord(value);
  requireExactKeys(attempt, [
    'attemptId',
    'status',
    'startedAt',
    'deadlineAt',
    'expiresAt',
    'guestToken',
  ]);
  return {
    attemptId: requirePositiveCbtId(attempt.attemptId, 'attemptId'),
    status: requireLiteral(attempt.status, attemptStatuses),
    startedAt: requireString(attempt.startedAt),
    deadlineAt: requireNullableString(attempt.deadlineAt),
    expiresAt: requireNullableString(attempt.expiresAt),
    guestToken: requireNullableString(attempt.guestToken),
  };
}

function parseAttemptQuestion(value: unknown): AttemptQuestion {
  const question = requireRecord(value);
  requireExactKeys(question, [
    'attemptQuestionId',
    'questionRevisionId',
    'sequence',
    'subjectName',
    'body',
    'choices',
    'assets',
    'selectedChoiceId',
    'checked',
  ]);
  return {
    attemptQuestionId: requirePositiveCbtId(question.attemptQuestionId, 'attemptQuestionId'),
    questionRevisionId: requirePositiveCbtId(question.questionRevisionId, 'questionRevisionId'),
    sequence: requirePositiveCbtId(question.sequence, 'sequence'),
    subjectName: requireString(question.subjectName),
    body: requireString(question.body),
    choices: requireArray(question.choices, parseChoice),
    assets: requireArray(question.assets, requireControlledAsset),
    selectedChoiceId: requireNullableId(question.selectedChoiceId, 'selectedChoiceId'),
    checked: requireBoolean(question.checked),
  };
}

export function parseAttemptView(value: unknown): AttemptView {
  const attempt = requireRecord(value);
  requireExactKeys(attempt, [
    'id',
    'sourceType',
    'mode',
    'status',
    'startedAt',
    'deadlineAt',
    'submittedAt',
    'totalCount',
    'questions',
  ]);
  return {
    id: requirePositiveCbtId(attempt.id, 'attemptId'),
    sourceType: requireLiteral(attempt.sourceType, attemptSourceTypes),
    mode: requireLiteral(attempt.mode, attemptModes),
    status: requireLiteral(attempt.status, attemptStatuses),
    startedAt: requireString(attempt.startedAt),
    deadlineAt: requireNullableString(attempt.deadlineAt),
    submittedAt: requireNullableString(attempt.submittedAt),
    totalCount: requireInteger(attempt.totalCount),
    questions: requireArray(attempt.questions, parseAttemptQuestion),
  };
}

export function parseSavedAnswer(value: unknown): SavedAnswer {
  const answer = requireRecord(value);
  requireExactKeys(answer, ['attemptQuestionId', 'selectedChoiceId', 'answerState']);
  if (answer.answerState !== 'SAVED') throw new CbtContractError();
  return {
    attemptQuestionId: requirePositiveCbtId(answer.attemptQuestionId, 'attemptQuestionId'),
    selectedChoiceId: requirePositiveCbtId(answer.selectedChoiceId, 'selectedChoiceId'),
    answerState: 'SAVED',
  };
}

export function parsePracticeFeedback(value: unknown): PracticeFeedback {
  const feedback = requireRecord(value);
  requireExactKeys(feedback, [
    'attemptQuestionId',
    'outcome',
    'correctChoiceId',
    'explanation',
    'sourceLabel',
    'attemptStatus',
  ]);
  return {
    attemptQuestionId: requirePositiveCbtId(feedback.attemptQuestionId, 'attemptQuestionId'),
    outcome: requireLiteral(feedback.outcome, answerOutcomes),
    correctChoiceId: requirePositiveCbtId(feedback.correctChoiceId, 'correctChoiceId'),
    explanation: requireNullableString(feedback.explanation),
    sourceLabel: requireString(feedback.sourceLabel),
    attemptStatus: requireLiteral(feedback.attemptStatus, attemptStatuses),
  };
}

function parseAttemptResultItem(value: unknown): AttemptResultItem {
  const item = requireRecord(value);
  requireExactKeys(item, [
    'attemptQuestionId',
    'sequence',
    'body',
    'choices',
    'assets',
    'selectedChoiceId',
    'outcome',
    'correctChoiceId',
    'explanation',
    'sourceLabel',
    'correctedSinceAttempt',
  ]);
  return {
    attemptQuestionId: requirePositiveCbtId(item.attemptQuestionId, 'attemptQuestionId'),
    sequence: requirePositiveCbtId(item.sequence, 'sequence'),
    body: requireString(item.body),
    choices: requireArray(item.choices, parseChoice),
    assets: requireArray(item.assets, requireControlledAsset),
    selectedChoiceId: requireNullableId(item.selectedChoiceId, 'selectedChoiceId'),
    outcome: requireLiteral(item.outcome, answerOutcomes),
    correctChoiceId: requirePositiveCbtId(item.correctChoiceId, 'correctChoiceId'),
    explanation: requireNullableString(item.explanation),
    sourceLabel: requireString(item.sourceLabel),
    correctedSinceAttempt: requireBoolean(item.correctedSinceAttempt),
  };
}

export function parseAttemptResult(value: unknown): AttemptResult {
  const result = requireRecord(value);
  requireExactKeys(result, [
    'attemptId',
    'score',
    'correctCount',
    'totalCount',
    'submittedAt',
    'items',
  ]);
  return {
    attemptId: requirePositiveCbtId(result.attemptId, 'attemptId'),
    score: requireNumber(result.score),
    correctCount: requireInteger(result.correctCount),
    totalCount: requireInteger(result.totalCount),
    submittedAt: requireString(result.submittedAt),
    items: requireArray(result.items, parseAttemptResultItem),
  };
}

function parseAttemptHistoryItem(value: unknown): AttemptHistoryItem {
  const item = requireRecord(value);
  requireExactKeys(item, [
    'attemptId', 'sourceType', 'examName', 'paperTitle', 'mode', 'status',
    'submittedAt', 'score', 'correctCount', 'totalCount',
  ]);
  const status = requireLiteral(item.status, attemptStatuses);
  const sourceType = requireLiteral(item.sourceType, attemptSourceTypes);
  const examName = requireNullableString(item.examName);
  const paperTitle = requireNullableString(item.paperTitle);
  const submittedAt = requireNullableString(item.submittedAt);
  const score = item.score === null ? null : requireNumber(item.score);
  const correctCount = item.correctCount === null ? null : requireInteger(item.correctCount);
  if (
    (status === 'SUBMITTED' && (submittedAt === null || score === null || correctCount === null)) ||
    (status !== 'SUBMITTED' && (submittedAt !== null || score !== null || correctCount !== null))
  ) {
    throw new CbtContractError('CBT_HISTORY_STATUS_INVALID');
  }
  if (
    (sourceType === 'PAPER' && (examName === null || paperTitle === null)) ||
    (sourceType === 'WRONG_RETRY' && (examName !== null || paperTitle !== null))
  ) {
    throw new CbtContractError('CBT_HISTORY_SOURCE_INVALID');
  }
  return {
    attemptId: requirePositiveCbtId(item.attemptId, 'attemptId'),
    sourceType,
    examName,
    paperTitle,
    mode: requireLiteral(item.mode, attemptModes),
    status,
    submittedAt,
    score,
    correctCount,
    totalCount: requireInteger(item.totalCount),
  };
}

export function parseAttemptHistoryPage(value: unknown): CursorPage<AttemptHistoryItem> {
  return parseCursorPage(value, parseAttemptHistoryItem);
}

export function parseWrongAnswerRow(value: unknown): WrongAnswerRow {
  const row = requireRecord(value);
  requireExactKeys(row, [
    'questionId', 'currentQuestionRevisionId', 'status', 'wrongCount', 'lastWrongAt',
    'subjectName', 'bodyPreview', 'correctedSinceLastWrong',
  ]);
  return {
    questionId: requirePositiveCbtId(row.questionId, 'questionId'),
    currentQuestionRevisionId: requirePositiveCbtId(
      row.currentQuestionRevisionId,
      'currentQuestionRevisionId',
    ),
    status: requireLiteral(row.status, wrongAnswerStatuses),
    wrongCount: requirePositiveCbtId(row.wrongCount, 'wrongCount'),
    lastWrongAt: requireString(row.lastWrongAt),
    subjectName: requireString(row.subjectName),
    bodyPreview: requireString(row.bodyPreview),
    correctedSinceLastWrong: requireBoolean(row.correctedSinceLastWrong),
  };
}

export function parseWrongAnswerPage(value: unknown): CursorPage<WrongAnswerRow> {
  return parseCursorPage(value, parseWrongAnswerRow);
}

export function parseWrongRetryCreated(value: unknown): WrongRetryCreated {
  const created = requireRecord(value);
  requireExactKeys(created, ['attemptId', 'includedCount', 'excludedCount']);
  return {
    attemptId: requirePositiveCbtId(created.attemptId, 'attemptId'),
    includedCount: requireInteger(created.includedCount),
    excludedCount: requireInteger(created.excludedCount),
  };
}

export function parsePrintableSetCreated(value: unknown): PrintableSetCreated {
  const created = requireRecord(value);
  requireExactKeys(created, ['printableSetId', 'expiresAt', 'questionCount', 'guestToken']);
  const expiresAt = requireString(created.expiresAt);
  const expiresAtMillis = Date.parse(expiresAt);
  if (
    !isCanonicalUtcInstant(expiresAt) ||
    !Number.isFinite(expiresAtMillis) ||
    expiresAtMillis <= Date.now()
  ) {
    throw new CbtContractError('CBT_PRINTABLE_EXPIRY_INVALID');
  }
  const questionCount = requireInteger(created.questionCount, 1);
  if (questionCount > 200) throw new CbtContractError('CBT_PRINTABLE_COUNT_INVALID');
  return {
    printableSetId: requirePositiveCbtId(created.printableSetId, 'printableSetId'),
    expiresAt,
    questionCount,
    guestToken: requireNullableString(created.guestToken),
  };
}

const printableSetTypes = new Set<PrintableSetType>([
  'FULL_PAPER',
  'RANDOM',
  'MANUAL',
  'WRONG',
]);
const printableAnswerModes = new Set<AnswerMode>([
  'QUESTIONS_ONLY',
  'SEPARATE_ANSWER_KEY',
  'ANSWER_AND_EXPLANATION',
]);

function parsePrintableOptions(value: unknown): PrintOptions {
  const options = requireRecord(value);
  requireExactKeys(options, [
    'showSource',
    'showPageNumber',
    'shuffleChoices',
    'showWorkingSpace',
    'showUserAnswer',
  ]);
  return {
    showSource: requireBoolean(options.showSource),
    showPageNumber: requireBoolean(options.showPageNumber),
    shuffleChoices: requireBoolean(options.shuffleChoices),
    showWorkingSpace: requireBoolean(options.showWorkingSpace),
    showUserAnswer: requireBoolean(options.showUserAnswer),
  };
}

export function parsePrintableSetMeta(value: unknown): PrintableSetMeta {
  const set = requireRecord(value);
  requireExactKeys(set, [
    'printableSetId',
    'type',
    'answerMode',
    'title',
    'options',
    'expiresAt',
    'questionCount',
  ]);
  const expiresAt = requireString(set.expiresAt);
  if (!isCanonicalUtcInstant(expiresAt)) {
    throw new CbtContractError('CBT_PRINTABLE_EXPIRY_INVALID');
  }
  const questionCount = requireInteger(set.questionCount, 1);
  if (questionCount > 200) {
    throw new CbtContractError('CBT_PRINTABLE_COUNT_INVALID');
  }
  return {
    printableSetId: requirePositiveCbtId(set.printableSetId, 'printableSetId'),
    type: requireLiteral(set.type, printableSetTypes),
    answerMode: requireLiteral(set.answerMode, printableAnswerModes),
    title: requireString(set.title),
    options: parsePrintableOptions(set.options),
    expiresAt,
    questionCount,
  };
}

function parsePrintQuestion(value: unknown): PrintQuestion {
  const question = requireRecord(value);
  requireExactKeys(question, [
    'sequence',
    'questionId',
    'questionRevisionId',
    'subjectName',
    'body',
    'choices',
    'assets',
    'sourceDisplay',
  ]);
  const choices = requireArray(question.choices, parseChoice);
  if (
    choices.length < 2 ||
    new Set(choices.map((choice) => choice.id)).size !== choices.length ||
    new Set(choices.map((choice) => choice.choiceNo)).size !== choices.length
  ) {
    throw new CbtContractError('CBT_PRINTABLE_CHOICES_INVALID');
  }
  return {
    sequence: requireInteger(question.sequence, 1),
    questionId: requirePositiveCbtId(question.questionId, 'questionId'),
    questionRevisionId: requirePositiveCbtId(
      question.questionRevisionId,
      'questionRevisionId',
    ),
    subjectName: requireString(question.subjectName),
    body: requireString(question.body),
    choices,
    assets: requireArray(question.assets, requireControlledAsset),
    sourceDisplay: requireNullableString(question.sourceDisplay),
  };
}

function parsePrintableQuestions(
  value: unknown,
  expectedCount: number,
): PrintQuestion[] {
  const questions = requireArray(value, parsePrintQuestion);
  if (
    questions.length !== expectedCount ||
    new Set(questions.map((question) => question.sequence)).size !== questions.length ||
    new Set(questions.map((question) => question.questionId)).size !== questions.length ||
    new Set(questions.map((question) => question.questionRevisionId)).size !== questions.length
  ) {
    throw new CbtContractError('CBT_PRINTABLE_QUESTIONS_INVALID');
  }
  return questions;
}

function requirePrintableChoiceNo(value: unknown): number {
  return requireInteger(value, 1);
}

function parsePrintAnswer(value: unknown): PrintAnswer {
  const answer = requireRecord(value);
  requireExactKeys(answer, ['sequence', 'correctChoiceNo']);
  return {
    sequence: requireInteger(answer.sequence, 1),
    correctChoiceNo: requirePrintableChoiceNo(answer.correctChoiceNo),
  };
}

function parsePrintExplanation(value: unknown): PrintExplanation {
  const answer = requireRecord(value);
  requireExactKeys(answer, [
    'sequence',
    'correctChoiceNo',
    'explanation',
    'userChoiceNo',
  ]);
  return {
    sequence: requireInteger(answer.sequence, 1),
    correctChoiceNo: requirePrintableChoiceNo(answer.correctChoiceNo),
    explanation: requireNullableString(answer.explanation),
    userChoiceNo:
      answer.userChoiceNo === null ? null : requirePrintableChoiceNo(answer.userChoiceNo),
  };
}

function requireAlignedPrintableAnswers<TAnswer extends PrintAnswer>(
  questions: readonly PrintQuestion[],
  answers: TAnswer[],
): TAnswer[] {
  if (answers.length !== questions.length) {
    throw new CbtContractError('CBT_PRINTABLE_ANSWERS_INVALID');
  }
  answers.forEach((answer, index) => {
    const question = questions[index];
    if (
      question === undefined ||
      answer.sequence !== question.sequence ||
      !question.choices.some((choice) => choice.choiceNo === answer.correctChoiceNo)
    ) {
      throw new CbtContractError('CBT_PRINTABLE_ANSWERS_INVALID');
    }
    if (
      'userChoiceNo' in answer &&
      answer.userChoiceNo !== null &&
      !question.choices.some((choice) => choice.choiceNo === answer.userChoiceNo)
    ) {
      throw new CbtContractError('CBT_PRINTABLE_ANSWERS_INVALID');
    }
  });
  return answers;
}

export function parsePrintablePreview(value: unknown): PrintablePreview {
  const preview = requireRecord(value);
  const set = parsePrintableSetMeta(preview.set);
  const questions = parsePrintableQuestions(preview.questions, set.questionCount);

  if (set.answerMode === 'QUESTIONS_ONLY') {
    requireExactKeys(preview, ['set', 'questions']);
    return {
      set: { ...set, answerMode: 'QUESTIONS_ONLY' },
      questions,
    };
  }

  if (set.answerMode === 'SEPARATE_ANSWER_KEY') {
    requireExactKeys(preview, ['set', 'questions', 'answerKey']);
    const answerKey = requireAlignedPrintableAnswers(
      questions,
      requireArray(preview.answerKey, parsePrintAnswer),
    );
    return {
      set: { ...set, answerMode: 'SEPARATE_ANSWER_KEY' },
      questions,
      answerKey,
    };
  }

  requireExactKeys(preview, ['set', 'questions', 'answers']);
  const answers = requireAlignedPrintableAnswers(
    questions,
    requireArray(preview.answers, parsePrintExplanation),
  );
  return {
    set: { ...set, answerMode: 'ANSWER_AND_EXPLANATION' },
    questions,
    answers,
  };
}
