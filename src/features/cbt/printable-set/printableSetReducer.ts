import { CbtContractError, type AnswerMode, type PrintableSetCreateRequest, type PrintOptions, type WrongPrintableSetCreateRequest } from '../api/contracts';

export const defaultPrintOptions: PrintOptions = {
  showSource: true,
  showPageNumber: true,
  shuffleChoices: false,
  showWorkingSpace: false,
  showUserAnswer: true,
};
export const defaultAnswerMode: AnswerMode = 'QUESTIONS_ONLY';

const maximumExplicitQuestionIds = 200;
const maximumRandomSubjectIds = 10_000;
const maximumRandomYears = 8_100;
const maximumRandomRounds = 10_000;

export type BuilderType = PrintableSetCreateRequest['type'] | 'WRONG';
export interface PrintableSetState {
  type: BuilderType;
  paperId: number | null;
  examSlug: string;
  subjectIds: number[];
  years: number[];
  rounds: string[];
  questionCount: number;
  questionIds: number[];
  answerMode: AnswerMode;
  options: PrintOptions;
  generation: number;
}

export const initialPrintableSetState: PrintableSetState = {
  type: 'MANUAL', paperId: null, examSlug: '', subjectIds: [], years: [], rounds: [],
  questionCount: 20, questionIds: [], answerMode: defaultAnswerMode,
  options: { ...defaultPrintOptions }, generation: 0,
};

export type PrintableSetAction =
  | { type: 'SET_TYPE'; value: BuilderType }
  | { type: 'SET_PAPER'; value: number }
  | { type: 'SET_RANDOM'; examSlug: string; subjectIds: number[]; years: number[]; rounds: string[]; questionCount: number }
  | { type: 'SET_ANSWER_MODE'; value: AnswerMode }
  | { type: 'SET_OPTION'; name: keyof PrintOptions; value: boolean }
  | { type: 'TOGGLE_QUESTION'; id: number; allowed: boolean; checked: boolean };

function arraysEqual<T>(left: readonly T[], right: readonly T[]): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

export function printableSetReducer(state: PrintableSetState, action: PrintableSetAction): PrintableSetState {
  if (action.type === 'SET_TYPE') {
    if (state.type === action.value) return state;
    return { ...initialPrintableSetState, type: action.value, generation: state.generation + 1 };
  }
  if (action.type === 'SET_PAPER') {
    if (state.paperId === action.value) return state;
    return { ...state, paperId: action.value, generation: state.generation + 1 };
  }
  if (action.type === 'SET_RANDOM') {
    if (
      state.type === 'RANDOM' &&
      state.examSlug === action.examSlug &&
      arraysEqual(state.subjectIds, action.subjectIds) &&
      arraysEqual(state.years, action.years) &&
      arraysEqual(state.rounds, action.rounds) &&
      state.questionCount === action.questionCount
    ) {
      return state;
    }
    return {
      ...state,
      type: 'RANDOM',
      examSlug: action.examSlug,
      subjectIds: action.subjectIds,
      years: action.years,
      rounds: action.rounds,
      questionCount: action.questionCount,
      generation: state.generation + 1,
    };
  }
  if (action.type === 'SET_ANSWER_MODE') {
    if (state.answerMode === action.value) return state;
    return {
      ...state,
      answerMode: action.value,
      generation: state.generation + 1,
    };
  }
  if (action.type === 'SET_OPTION') {
    if (
      (action.name === 'showUserAnswer' && state.type !== 'WRONG') ||
      state.options[action.name] === action.value
    ) {
      return state;
    }
    return {
      ...state,
      options: { ...state.options, [action.name]: action.value },
      generation: state.generation + 1,
    };
  }
  if (!action.allowed || !Number.isSafeInteger(action.id) || action.id <= 0) return state;
  const selectedIndex = state.questionIds.indexOf(action.id);
  if (action.checked) {
    if (selectedIndex >= 0 || state.questionIds.length >= maximumExplicitQuestionIds) {
      return state;
    }
    return {
      ...state,
      questionIds: [...state.questionIds, action.id],
      generation: state.generation + 1,
    };
  }
  if (selectedIndex < 0) return state;
  return {
    ...state,
    questionIds: state.questionIds.filter((id) => id !== action.id),
    generation: state.generation + 1,
  };
}

export function parsePrintablePositiveId(raw: string | null): number | null {
  if (raw === null || !/^[1-9]\d*$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function parsePrintableIdsParameter(raw: string | null): number[] | null {
  if (raw === null || raw.length === 0) return null;
  const parts = raw.split(',');
  if (parts.length < 1 || parts.length > maximumExplicitQuestionIds) return null;
  const parsed = parts.map((part) => parsePrintablePositiveId(part));
  if (parsed.some((id) => id === null)) return null;
  const ids = parsed as number[];
  return new Set(ids).size === ids.length ? ids : null;
}

function requireIds(ids: readonly number[]): number[] {
  if (ids.length < 1 || ids.length > maximumExplicitQuestionIds || ids.some((id) => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length) {
    throw new CbtContractError('CBT_PRINTABLE_IDS_INVALID');
  }
  return [...ids];
}

function requireSetIds(ids: readonly number[], maximum: number): number[] {
  if (ids.length > maximum || ids.some((id) => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length) throw new CbtContractError('CBT_PRINTABLE_FILTER_INVALID');
  return [...ids].sort((left, right) => left - right);
}

export function normalizePrintableRequest(request: PrintableSetCreateRequest): PrintableSetCreateRequest {
  if (request.type === 'FULL_PAPER') {
    if (!Number.isSafeInteger(request.paperId) || request.paperId <= 0) throw new CbtContractError('CBT_PRINTABLE_PAPER_INVALID');
    return { ...request, options: { ...request.options } };
  }
  if (request.type === 'MANUAL') return { ...request, questionIds: requireIds(request.questionIds), options: { ...request.options } };
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(request.examSlug) || !Number.isSafeInteger(request.questionCount) || request.questionCount < 1 || request.questionCount > 200) {
    throw new CbtContractError('CBT_PRINTABLE_RANDOM_INVALID');
  }
  if (request.years.length > maximumRandomYears || request.years.some((year) => !Number.isSafeInteger(year) || year < 1900 || year > 9999) || new Set(request.years).size !== request.years.length) throw new CbtContractError('CBT_PRINTABLE_RANDOM_INVALID');
  const rounds = request.rounds.map((round) => round.trim());
  if (rounds.length > maximumRandomRounds || rounds.some((round) => round.length < 1 || round.length > 80) || new Set(rounds).size !== rounds.length) throw new CbtContractError('CBT_PRINTABLE_RANDOM_INVALID');
  return { ...request, subjectIds: requireSetIds(request.subjectIds, maximumRandomSubjectIds), years: [...request.years].sort((a, b) => a - b), rounds: rounds.sort(), options: { ...request.options } };
}

export function normalizeWrongPrintableRequest(request: WrongPrintableSetCreateRequest): WrongPrintableSetCreateRequest {
  return { ...request, questionIds: requireIds(request.questionIds), options: { ...request.options } };
}

export function recursivelySortPropertyNames(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(recursivelySortPropertyNames);
  if (value !== null && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>).sort().reduce<Record<string, unknown>>((sorted, key) => {
      sorted[key] = recursivelySortPropertyNames((value as Record<string, unknown>)[key]);
      return sorted;
    }, {});
  }
  return value;
}

export function printableOperationName(request: PrintableSetCreateRequest | WrongPrintableSetCreateRequest): string {
  return `printable:create:${JSON.stringify(recursivelySortPropertyNames(request))}`;
}
