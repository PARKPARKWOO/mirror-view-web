import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { ApiError } from '../../../app/api/apiError';
import {
  clearPreparedIdempotencyKeyIfMatches,
  getOrCreatePreparedIdempotencyKey,
  prepareIdempotencyOperation,
  type PreparedIdempotencyOperation,
} from '../../../app/api/idempotency';
import { useAuthSession } from '../../../app/session/AuthSession';
import { cbtApi } from '../api/cbtApi';
import {
  CbtContractError,
  parsePrintableSetCreated,
  type PrintableSetCreateRequest,
  type QuestionPreview,
  type WrongPrintableSetCreateRequest,
} from '../api/contracts';
import {
  guestSecretStore,
  type StoredGuestSecret,
} from '../session/guestSecretStore';
import {
  initialPrintableSetState,
  normalizePrintableRequest,
  normalizeWrongPrintableRequest,
  parsePrintableIdsParameter,
  parsePrintablePositiveId,
  printableOperationName,
  printableSetReducer,
  type PrintableSetAction,
  type PrintableSetState,
} from './printableSetReducer';

type CreateState =
  | 'idle'
  | 'running'
  | 'uncertain'
  | 'fresh-key'
  | 'rights'
  | 'rejected';
type OperationOwner = 'CHECKING' | 'GUEST' | `USER:${string}`;

interface NormalizedOperationRequest {
  request: PrintableSetCreateRequest | WrongPrintableSetCreateRequest;
  wrong: boolean;
}

interface CreateOperation extends NormalizedOperationRequest {
  owner: OperationOwner;
  generation: number;
  name: string;
  prepared: PreparedIdempotencyOperation | null;
  key: string | null;
  inFlight: boolean;
}

interface PreviewPageState {
  items: QuestionPreview[];
  status: 'loading' | 'loading-more' | 'ready' | 'error';
  nextCursor: string | null;
  failedCursor: string | null;
  replaceOnRetry: boolean;
}

interface RandomFilterDrafts {
  subjectIds: string;
  years: string;
  rounds: string;
}

const initialPreviewPageState: PreviewPageState = {
  items: [],
  status: 'loading',
  nextCursor: null,
  failedCursor: null,
  replaceOnRetry: true,
};

function parsePositiveIdList(raw: string): number[] | null {
  if (raw.length === 0) return [];
  const parsed = raw.split(',').map((part) => parsePrintablePositiveId(part));
  if (parsed.some((id) => id === null)) return null;
  const ids = parsed as number[];
  return new Set(ids).size === ids.length ? ids : null;
}

function parseRoundList(raw: string): string[] | null {
  if (raw.length === 0) return [];
  const rounds = raw.split(',').map((round) => round.trim());
  if (
    rounds.some((round) => round.length === 0 || round.length > 80) ||
    new Set(rounds).size !== rounds.length
  ) {
    return null;
  }
  return rounds;
}

function initialState(params: URLSearchParams): PrintableSetState {
  const rawType = params.get('type');
  const type =
    rawType === 'FULL_PAPER' || rawType === 'RANDOM' || rawType === 'WRONG'
      ? rawType
      : 'MANUAL';
  return {
    ...initialPrintableSetState,
    type,
    paperId:
      type === 'FULL_PAPER'
        ? parsePrintablePositiveId(params.get('paperId'))
        : null,
    questionIds:
      type === 'WRONG'
        ? (parsePrintableIdsParameter(params.get('questionIds')) ?? [])
        : [],
  };
}

function randomFilterDrafts(builder: PrintableSetState): RandomFilterDrafts {
  return {
    subjectIds: builder.subjectIds.join(','),
    years: builder.years.join(','),
    rounds: builder.rounds.join(','),
  };
}

function buildNormalizedRequest(
  builder: PrintableSetState,
  owner: OperationOwner,
  drafts: RandomFilterDrafts,
): NormalizedOperationRequest {
  if (builder.type === 'WRONG') {
    if (!owner.startsWith('USER:')) {
      throw new CbtContractError('CBT_PRINTABLE_USER_REQUIRED');
    }
    return {
      wrong: true,
      request: normalizeWrongPrintableRequest({
        questionIds: builder.questionIds,
        answerMode: builder.answerMode,
        options: builder.options,
      }),
    };
  }

  let request: PrintableSetCreateRequest;
  if (builder.type === 'FULL_PAPER') {
    request = {
      type: 'FULL_PAPER',
      paperId: builder.paperId ?? 0,
      answerMode: builder.answerMode,
      options: builder.options,
    };
  } else if (builder.type === 'RANDOM') {
    const subjectIds = parsePositiveIdList(drafts.subjectIds);
    const years = parsePositiveIdList(drafts.years);
    const rounds = parseRoundList(drafts.rounds);
    if (subjectIds === null || years === null || rounds === null) {
      throw new CbtContractError('CBT_PRINTABLE_FILTER_INVALID');
    }
    request = {
      type: 'RANDOM',
      examSlug: builder.examSlug,
      subjectIds,
      years,
      rounds,
      questionCount: builder.questionCount,
      answerMode: builder.answerMode,
      options: builder.options,
    };
  } else {
    request = {
      type: 'MANUAL',
      questionIds: builder.questionIds,
      answerMode: builder.answerMode,
      options: builder.options,
    };
  }
  return { wrong: false, request: normalizePrintableRequest(request) };
}

function hasUniquePreviewIds(items: readonly QuestionPreview[]): boolean {
  return new Set(items.map((item) => item.questionId)).size === items.length;
}

export function PrintBuilderPage() {
  const location = useLocation();
  const routeIdentity = `${location.key}:${location.search}`;

  return (
    <PrintBuilderPageState
      key={routeIdentity}
      params={new URLSearchParams(location.search)}
    />
  );
}

function PrintBuilderPageState({ params }: { params: URLSearchParams }) {
  const navigate = useNavigate();
  const { status, user } = useAuthSession();
  const owner: OperationOwner =
    status === 'authenticated' && user !== null
      ? `USER:${user.id}`
      : status === 'anonymous'
        ? 'GUEST'
        : 'CHECKING';
  const [builder, dispatch] = useReducer(printableSetReducer, params, initialState);
  const builderRef = useRef(builder);
  const [randomDraft, setRandomDraft] = useState<RandomFilterDrafts>(() =>
    randomFilterDrafts(builder),
  );
  const randomDraftRef = useRef(randomDraft);
  const ownerRef = useRef(owner);
  const previousOwnerRef = useRef(owner);
  const mountedRef = useRef(true);
  const operationRef = useRef<CreateOperation | null>(null);
  const previewGenerationRef = useRef(0);
  const previewAbortRef = useRef<AbortController | null>(null);
  const [createState, setCreateState] = useState<CreateState>('idle');
  const [previewPage, setPreviewPage] = useState<PreviewPageState>(
    initialPreviewPageState,
  );

  builderRef.current = builder;
  randomDraftRef.current = randomDraft;
  ownerRef.current = owner;

  const invalidateOperation = useCallback(() => {
    operationRef.current = null;
    setCreateState('idle');
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      operationRef.current = null;
      previewGenerationRef.current += 1;
      previewAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (previousOwnerRef.current === owner) return;
    previousOwnerRef.current = owner;
    invalidateOperation();
  }, [invalidateOperation, owner]);

  const loadPreviewPage = useCallback(
    (cursor: string | null, replace: boolean) => {
      previewAbortRef.current?.abort();
      const controller = new AbortController();
      previewAbortRef.current = controller;
      const requestGeneration = previewGenerationRef.current + 1;
      previewGenerationRef.current = requestGeneration;
      setPreviewPage((current) =>
        replace
          ? { ...initialPreviewPageState }
          : { ...current, status: 'loading-more' },
      );

      void cbtApi.listQuestionPreviews(
        { cursor: cursor ?? undefined, size: 100 },
        controller.signal,
      ).then(
        (page) => {
          if (
            controller.signal.aborted ||
            !mountedRef.current ||
            previewGenerationRef.current !== requestGeneration ||
            builderRef.current.type !== 'MANUAL'
          ) {
            return;
          }
          setPreviewPage((current) => {
            const items = replace ? page.items : [...current.items, ...page.items];
            if (!hasUniquePreviewIds(items)) {
              return {
                ...current,
                status: 'error',
                failedCursor: cursor,
                replaceOnRetry: replace,
              };
            }
            return {
              items,
              status: 'ready',
              nextCursor: page.nextCursor,
              failedCursor: null,
              replaceOnRetry: false,
            };
          });
        },
        () => {
          if (
            controller.signal.aborted ||
            !mountedRef.current ||
            previewGenerationRef.current !== requestGeneration ||
            builderRef.current.type !== 'MANUAL'
          ) {
            return;
          }
          setPreviewPage((current) => ({
            ...current,
            status: 'error',
            failedCursor: cursor,
            replaceOnRetry: replace,
          }));
        },
      );
    },
    [],
  );

  useEffect(() => {
    if (builder.type !== 'MANUAL') {
      previewGenerationRef.current += 1;
      previewAbortRef.current?.abort();
      return;
    }
    loadPreviewPage(null, true);
    return () => {
      previewGenerationRef.current += 1;
      previewAbortRef.current?.abort();
    };
  }, [builder.type, loadPreviewPage]);

  function ownsOperation(operation: CreateOperation): boolean {
    if (
      !mountedRef.current ||
      operationRef.current !== operation ||
      ownerRef.current !== operation.owner ||
      builderRef.current.generation !== operation.generation
    ) {
      return false;
    }
    try {
      const current = buildNormalizedRequest(
        builderRef.current,
        ownerRef.current,
        randomDraftRef.current,
      );
      return (
        current.wrong === operation.wrong &&
        printableOperationName(current.request) === operation.name
      );
    } catch {
      return false;
    }
  }

  function clearOperationKey(operation: CreateOperation): boolean {
    if (operation.key === null) return true;
    if (operation.prepared === null) return false;
    try {
      return clearPreparedIdempotencyKeyIfMatches(
        operation.prepared,
        operation.key,
      );
    } catch {
      return false;
    }
  }

  function rollbackSecret(id: number, secret: StoredGuestSecret | null): void {
    if (secret === null) return;
    try {
      guestSecretStore.removePrintableIfMatches(id, secret);
    } catch {
      // A compare-remove failure must never expose the secret or enable navigation.
    }
  }

  function finishRejected(
    operation: CreateOperation,
    requestedState: Exclude<CreateState, 'idle' | 'running' | 'uncertain'>,
  ): void {
    if (!ownsOperation(operation)) return;
    const cleared = clearOperationKey(operation);
    if (!ownsOperation(operation)) return;
    operationRef.current = null;
    setCreateState(cleared ? requestedState : 'rejected');
  }

  function handleCreated(operation: CreateOperation, value: unknown): void {
    if (!ownsOperation(operation)) return;

    let created;
    try {
      created = parsePrintableSetCreated(value);
    } catch {
      finishRejected(operation, 'rejected');
      return;
    }

    const userOwned = operation.owner.startsWith('USER:');
    const validToken = userOwned
      ? created.guestToken === null
      : typeof created.guestToken === 'string' && created.guestToken.length > 0;
    if (!validToken || (operation.wrong && !userOwned)) {
      finishRejected(operation, 'rejected');
      return;
    }

    const secret: StoredGuestSecret | null =
      created.guestToken === null
        ? null
        : { token: created.guestToken, expiresAt: created.expiresAt };
    if (secret !== null) {
      if (!ownsOperation(operation)) return;
      try {
        guestSecretStore.putPrintable(
          created.printableSetId,
          secret.token,
          secret.expiresAt,
        );
      } catch {
        rollbackSecret(created.printableSetId, secret);
        finishRejected(operation, 'rejected');
        return;
      }
      if (!ownsOperation(operation)) {
        rollbackSecret(created.printableSetId, secret);
        return;
      }
    }

    if (!clearOperationKey(operation)) {
      rollbackSecret(created.printableSetId, secret);
      if (ownsOperation(operation)) {
        operationRef.current = null;
        setCreateState('rejected');
      }
      return;
    }
    if (!ownsOperation(operation)) {
      rollbackSecret(created.printableSetId, secret);
      return;
    }

    operationRef.current = null;
    navigate(`/cbt/print/${created.printableSetId}`);
  }

  function handleFailure(operation: CreateOperation, error: unknown): void {
    if (!ownsOperation(operation)) return;
    if (
      error instanceof ApiError &&
      (error.status === 0 || error.status === 408 || error.status >= 500)
    ) {
      setCreateState('uncertain');
      return;
    }
    if (
      error instanceof ApiError &&
      error.status === 409 &&
      error.code === 'CBT_IDEMPOTENCY_CONFLICT'
    ) {
      finishRejected(operation, 'fresh-key');
      return;
    }
    if (
      error instanceof ApiError &&
      error.status === 422 &&
      error.code === 'CBT_PRINT_NOT_ALLOWED'
    ) {
      finishRejected(operation, 'rights');
      return;
    }
    finishRejected(operation, 'rejected');
  }

  async function executeOperation(operation: CreateOperation): Promise<void> {
    try {
      const created = operation.wrong
        ? await cbtApi.createWrongPrintableSet(
            operation.request as WrongPrintableSetCreateRequest,
            operation.key as string,
          )
        : await cbtApi.createPrintableSet(
            operation.request as PrintableSetCreateRequest,
            operation.key as string,
          );
      handleCreated(operation, created);
    } catch (error) {
      handleFailure(operation, error);
    } finally {
      operation.inFlight = false;
    }
  }

  function run(operation: CreateOperation): void {
    if (
      operation.inFlight ||
      operation.key === null ||
      !ownsOperation(operation)
    ) {
      return;
    }
    operation.inFlight = true;
    setCreateState('running');
    void executeOperation(operation);
  }

  async function prepareAndRun(operation: CreateOperation): Promise<void> {
    try {
      const prepared = await prepareIdempotencyOperation(operation.name);
      if (!ownsOperation(operation)) return;
      operation.prepared = prepared;
      operation.key = getOrCreatePreparedIdempotencyKey(prepared);
    } catch {
      if (ownsOperation(operation)) {
        operationRef.current = null;
        setCreateState('rejected');
      }
      return;
    }

    if (!ownsOperation(operation)) {
      clearOperationKey(operation);
      return;
    }
    run(operation);
  }

  function submit(): void {
    if (operationRef.current !== null || owner === 'CHECKING') return;

    let normalized: NormalizedOperationRequest;
    try {
      normalized = buildNormalizedRequest(
        builderRef.current,
        ownerRef.current,
        randomDraftRef.current,
      );
    } catch {
      setCreateState('rejected');
      return;
    }

    const name = printableOperationName(normalized.request);
    const operation: CreateOperation = {
      ...normalized,
      owner: ownerRef.current,
      generation: builderRef.current.generation,
      name,
      prepared: null,
      key: null,
      inFlight: false,
    };
    operationRef.current = operation;
    setCreateState('running');
    void prepareAndRun(operation);
  }

  function applyBuilderAction(action: PrintableSetAction): void {
    const current = builderRef.current;
    const next = printableSetReducer(current, action);
    if (next === current) return;
    invalidateOperation();
    if (action.type === 'SET_TYPE') {
      const nextDraft = randomFilterDrafts(next);
      randomDraftRef.current = nextDraft;
      setRandomDraft(nextDraft);
    }
    builderRef.current = next;
    dispatch(action);
  }

  function updateRandomDraft(
    field: keyof RandomFilterDrafts,
    value: string,
  ): void {
    if (randomDraftRef.current[field] === value) return;
    invalidateOperation();
    const next = { ...randomDraftRef.current, [field]: value };
    randomDraftRef.current = next;
    setRandomDraft(next);
  }

  function setRandom(
    update: Partial<
      Pick<
        PrintableSetState,
        'examSlug' | 'subjectIds' | 'years' | 'rounds' | 'questionCount'
      >
    >,
  ): void {
    const current = builderRef.current;
    applyBuilderAction({
      type: 'SET_RANDOM',
      examSlug: update.examSlug ?? current.examSlug,
      subjectIds: update.subjectIds ?? current.subjectIds,
      years: update.years ?? current.years,
      rounds: update.rounds ?? current.rounds,
      questionCount: update.questionCount ?? current.questionCount,
    });
  }

  return (
    <main className="cbt-page" aria-labelledby="print-builder-title">
      <h1 id="print-builder-title">인쇄 구성</h1>
      <label htmlFor="print-type">구성 방식</label>
      <select
        id="print-type"
        value={builder.type}
        onChange={(event) =>
          applyBuilderAction({
            type: 'SET_TYPE',
            value: event.target.value as PrintableSetState['type'],
          })
        }
      >
        <option value="MANUAL">문항 직접 선택</option>
        <option value="FULL_PAPER">시험지 전체</option>
        <option value="RANDOM">무작위 구성</option>
        <option value="WRONG">선택 오답</option>
      </select>

      <label htmlFor="print-answer-mode">정답 구성</label>
      <select
        id="print-answer-mode"
        value={builder.answerMode}
        onChange={(event) =>
          applyBuilderAction({
            type: 'SET_ANSWER_MODE',
            value: event.target.value as PrintableSetState['answerMode'],
          })
        }
      >
        <option value="QUESTIONS_ONLY">문제만</option>
        <option value="SEPARATE_ANSWER_KEY">별도 정답표</option>
        <option value="ANSWER_AND_EXPLANATION">정답 및 해설</option>
      </select>

      <fieldset>
        <legend>인쇄 옵션</legend>
        <label>
          <input
            type="checkbox"
            checked={builder.options.showSource}
            onChange={(event) =>
              applyBuilderAction({
                type: 'SET_OPTION',
                name: 'showSource',
                value: event.target.checked,
              })
            }
          />
          출처 표시
        </label>
        <label>
          <input
            type="checkbox"
            checked={builder.options.showPageNumber}
            onChange={(event) =>
              applyBuilderAction({
                type: 'SET_OPTION',
                name: 'showPageNumber',
                value: event.target.checked,
              })
            }
          />
          페이지 번호 표시
        </label>
        <label>
          <input
            type="checkbox"
            checked={builder.options.shuffleChoices}
            onChange={(event) =>
              applyBuilderAction({
                type: 'SET_OPTION',
                name: 'shuffleChoices',
                value: event.target.checked,
              })
            }
          />
          선택지 순서 섞기
        </label>
        <label>
          <input
            type="checkbox"
            checked={builder.options.showWorkingSpace}
            onChange={(event) =>
              applyBuilderAction({
                type: 'SET_OPTION',
                name: 'showWorkingSpace',
                value: event.target.checked,
              })
            }
          />
          풀이 여백 표시
        </label>
        {builder.type === 'WRONG' ? (
          <label>
            <input
              type="checkbox"
              checked={builder.options.showUserAnswer}
              onChange={(event) =>
                applyBuilderAction({
                  type: 'SET_OPTION',
                  name: 'showUserAnswer',
                  value: event.target.checked,
                })
              }
            />
            내가 선택한 답 표시
          </label>
        ) : null}
      </fieldset>

      {builder.type === 'FULL_PAPER' ? (
        <>
          <label htmlFor="print-paper">시험지 ID</label>
          <input
            id="print-paper"
            type="number"
            value={builder.paperId ?? ''}
            onChange={(event) =>
              applyBuilderAction({
                type: 'SET_PAPER',
                value: Number(event.target.value),
              })
            }
          />
        </>
      ) : null}

      {builder.type === 'RANDOM' ? (
        <fieldset>
          <legend>무작위 조건</legend>
          <label>
            시험 slug
            <input
              value={builder.examSlug}
              onChange={(event) => setRandom({ examSlug: event.target.value })}
            />
          </label>
          <label>
            과목 ID
            <input
              value={randomDraft.subjectIds}
              onChange={(event) =>
                updateRandomDraft('subjectIds', event.target.value)
              }
            />
          </label>
          <label>
            연도
            <input
              value={randomDraft.years}
              onChange={(event) => updateRandomDraft('years', event.target.value)}
            />
          </label>
          <label>
            회차
            <input
              value={randomDraft.rounds}
              onChange={(event) => updateRandomDraft('rounds', event.target.value)}
            />
          </label>
          <label>
            문항 수
            <input
              type="number"
              min="1"
              max="200"
              value={builder.questionCount}
              onChange={(event) =>
                setRandom({ questionCount: Number(event.target.value) })
              }
            />
          </label>
        </fieldset>
      ) : null}

      {builder.type === 'MANUAL' ? (
        <section aria-label="문항 선택">
          {previewPage.status === 'loading' ? (
            <p role="status">문항을 불러오는 중입니다.</p>
          ) : null}
          {previewPage.status === 'loading-more' ? (
            <p role="status">다음 문항을 불러오는 중입니다.</p>
          ) : null}
          {previewPage.status === 'error' ? (
            <>
              <p role="alert">문항을 불러오지 못했습니다.</p>
              <button
                type="button"
                onClick={() =>
                  loadPreviewPage(
                    previewPage.failedCursor,
                    previewPage.replaceOnRetry,
                  )
                }
              >
                문항 다시 불러오기
              </button>
            </>
          ) : null}
          {previewPage.status === 'ready' && previewPage.items.length === 0 ? (
            <p>선택할 수 있는 문항이 없습니다.</p>
          ) : null}
          <p aria-live="polite">선택 {builder.questionIds.length}/200</p>
          {previewPage.items.map((preview) => {
            const checked = builder.questionIds.includes(preview.questionId);
            return (
              <label key={preview.questionId}>
                <input
                  type="checkbox"
                  disabled={
                    !preview.printAllowed ||
                    (!checked && builder.questionIds.length >= 200)
                  }
                  checked={checked}
                  onChange={(event) =>
                    applyBuilderAction({
                      type: 'TOGGLE_QUESTION',
                      id: preview.questionId,
                      allowed: preview.printAllowed,
                      checked: event.target.checked,
                    })
                  }
                />
                {preview.examName} · {preview.bodyPreview}
                {!preview.printAllowed ? ' (인쇄 불가)' : ''}
              </label>
            );
          })}
          {previewPage.status === 'ready' && previewPage.nextCursor !== null ? (
            <button
              type="button"
              onClick={() => loadPreviewPage(previewPage.nextCursor, false)}
            >
              문항 더 불러오기
            </button>
          ) : null}
        </section>
      ) : null}

      {builder.type === 'WRONG' && status !== 'authenticated' ? (
        <p role="alert">오답 인쇄는 로그인이 필요합니다.</p>
      ) : null}
      {createState === 'running' ? (
        <p role="status">인쇄 세트를 만들고 있습니다.</p>
      ) : null}
      {createState === 'uncertain' ? (
        <>
          <p role="alert">생성 결과를 확인하지 못했습니다.</p>
          <button
            type="button"
            onClick={() => operationRef.current && run(operationRef.current)}
          >
            같은 요청으로 다시 시도
          </button>
        </>
      ) : null}
      {createState === 'fresh-key' ? (
        <>
          <p role="alert">새 요청 키로 다시 확인해 주세요.</p>
          <button type="button" onClick={submit}>
            새 요청 키로 다시 시도
          </button>
        </>
      ) : null}
      {createState === 'rights' ? (
        <p role="alert">
          현재 출처 권리로는 인쇄할 수 없습니다. 다른 시험지를 선택해 주세요.
        </p>
      ) : null}
      {createState === 'rejected' ? (
        <p role="alert">인쇄 세트를 만들 수 없습니다.</p>
      ) : null}
      {createState === 'idle' ? (
        <button
          type="button"
          disabled={
            owner === 'CHECKING' ||
            (builder.type === 'WRONG' && !owner.startsWith('USER:'))
          }
          onClick={submit}
        >
          인쇄 세트 만들기
        </button>
      ) : null}
    </main>
  );
}
