import { HttpResponse, http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearIdempotencyKey, getOrCreateIdempotencyKey } from '../../../app/api/idempotency';
import { setRequiredUnauthorizedHandler } from '../../../app/api/httpClient';
import {
  attemptClaimContract,
  attemptDetailContract,
  attemptHistoryContract,
  attemptResultContract,
  catalogExamDetailContract,
  catalogExamsContract,
  catalogPaperDetailContract,
  catalogPapersContract,
  catalogQuestionPreviewContract,
  guestAttemptCreateContract,
  guestPrintableCreateContract,
  practiceCheckContract,
  printableAnswerKeyContract,
  printableExplanationsContract,
  printableQuestionsOnlyContract,
  savedAnswerContract,
  wrongAnswerContract,
  wrongRetryContract,
} from '../../../test/fixtures/cbtFixtures';
import { server } from '../../../test/msw/server';
import { CbtContractError } from './contracts';
import type { PrintableSetCreateRequest, PrintOptions } from './contracts';
import { cbtApi } from './cbtApi';
import { CbtRouteIdError, parsePositiveCbtId } from './cbtId';

const API_BASE_URL = 'http://localhost:10000';

const allContracts = [
  catalogExamsContract,
  catalogExamDetailContract,
  catalogPapersContract,
  catalogPaperDetailContract,
  catalogQuestionPreviewContract,
  guestAttemptCreateContract,
  attemptDetailContract,
  savedAnswerContract,
  practiceCheckContract,
  attemptResultContract,
  attemptClaimContract,
  attemptHistoryContract,
  wrongAnswerContract,
  wrongRetryContract,
  guestPrintableCreateContract,
  printableQuestionsOnlyContract,
  printableAnswerKeyContract,
  printableExplanationsContract,
] as const;

function visitContract(value: unknown, visit: (key: string, value: unknown) => void): void {
  if (Array.isArray(value)) {
    value.forEach((item) => visitContract(item, visit));
    return;
  }

  if (value === null || typeof value !== 'object') {
    return;
  }

  Object.entries(value).forEach(([key, child]) => {
    visit(key, child);
    visitContract(child, visit);
  });
}

beforeEach(() => {
  window.sessionStorage.clear();
  document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-08-11T00:00:00Z'));
});

afterEach(() => {
  setRequiredUnauthorizedHandler(null);
  vi.restoreAllMocks();
});

describe('printable set creation contracts', () => {
  const options: PrintOptions = {
    showSource: true,
    showPageNumber: true,
    shuffleChoices: false,
    showWorkingSpace: false,
    showUserAnswer: true,
  };
  const fullPaperRequest: PrintableSetCreateRequest = {
    type: 'FULL_PAPER',
    paperId: 101,
    answerMode: 'QUESTIONS_ONLY',
    options,
  };

  it.each<PrintableSetCreateRequest>([
    fullPaperRequest,
    {
      type: 'RANDOM',
      examSlug: 'exam-a',
      subjectIds: [11, 12],
      years: [2025, 2026],
      rounds: ['1', '2'],
      questionCount: 20,
      answerMode: 'QUESTIONS_ONLY',
      options,
    },
    {
      type: 'MANUAL',
      questionIds: [501, 902],
      answerMode: 'QUESTIONS_ONLY',
      options,
    },
  ])('sends exact public $type body with only idempotency and optional cookie auth', async (body) => {
    let request!: Request;
    let captured: unknown;
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/printable-sets`, async ({ request: value }) => {
        request = value;
        captured = await value.json();
        return HttpResponse.json(guestPrintableCreateContract);
      }),
    );

    await expect(
      cbtApi.createPrintableSet(body, '11111111-1111-4111-8111-111111111111'),
    ).resolves.toEqual(guestPrintableCreateContract.data);

    expect(captured).toEqual(body);
    expect(request.headers.get('Idempotency-Key')).toBe(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(
      Array.from(request.headers.keys()).filter((name) => name === 'idempotency-key'),
    ).toHaveLength(1);
    expect(request.headers.get('Authorization')).toBeNull();
    expect(request.headers.get('X-CBT-Attempt-Token')).toBeNull();
    expect(request.headers.get('X-CBT-Printable-Token')).toBeNull();
    expect(request.headers.get('X-CBT-Installation-Id')).toBeNull();
  });

  it('sends exact WRONG body to required-user endpoint without a type or token header', async () => {
    const body = { questionIds: [502, 501], answerMode: 'QUESTIONS_ONLY' as const, options };
    let request!: Request;
    let captured: unknown;
    server.use(
      http.post(
        `${API_BASE_URL}/api/v1/cbt/me/wrong-answers/printable-set`,
        async ({ request: value }) => {
          request = value;
          captured = await value.json();
          return HttpResponse.json(guestPrintableCreateContract);
        },
      ),
    );

    await expect(
      cbtApi.createWrongPrintableSet(body, '11111111-1111-4111-8111-111111111111'),
    ).resolves.toEqual(guestPrintableCreateContract.data);

    expect(captured).toEqual(body);
    expect(captured).not.toHaveProperty('type');
    expect(request.headers.get('Idempotency-Key')).toBe(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(
      Array.from(request.headers.keys()).filter((name) => name === 'idempotency-key'),
    ).toHaveLength(1);
    expect(request.headers.get('Authorization')).toBeNull();
    expect(request.headers.get('X-CBT-Attempt-Token')).toBeNull();
    expect(request.headers.get('X-CBT-Printable-Token')).toBeNull();
    expect(request.headers.get('X-CBT-Installation-Id')).toBeNull();
  });

  it('marks a required-user WRONG 401 unauthorized without changing an optional public request', async () => {
    const unauthorized = vi.fn();
    setRequiredUnauthorizedHandler(unauthorized);
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/me/wrong-answers/printable-set`, () =>
        HttpResponse.json(
          { success: false, code: 'UNAUTHORIZED', message: 'unauthorized' },
          { status: 401 },
        )),
      http.post(`${API_BASE_URL}/api/v1/cbt/printable-sets`, () =>
        HttpResponse.json(
          { success: false, code: 'UNAUTHORIZED', message: 'unauthorized' },
          { status: 401 },
        )),
    );

    await expect(
      cbtApi.createPrintableSet(fullPaperRequest, '11111111-1111-4111-8111-111111111111'),
    ).rejects.toMatchObject({ status: 401 });
    expect(unauthorized).not.toHaveBeenCalled();

    await expect(
      cbtApi.createWrongPrintableSet(
        { questionIds: [501], answerMode: 'QUESTIONS_ONLY', options },
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(unauthorized).toHaveBeenCalledOnce();
  });

  it.each([
    ['an unknown FULL_PAPER field', { ...fullPaperRequest, questionIds: [501] }],
    [
      'a missing FULL_PAPER field',
      { type: 'FULL_PAPER', answerMode: 'QUESTIONS_ONLY', options },
    ],
    ['an unsafe paper ID', { ...fullPaperRequest, paperId: 0 }],
    [
      'an invalid RANDOM slug',
      {
        type: 'RANDOM',
        examSlug: 'Exam A',
        subjectIds: [],
        years: [],
        rounds: [],
        questionCount: 1,
        answerMode: 'QUESTIONS_ONLY',
        options,
      },
    ],
    [
      'duplicate RANDOM subject IDs',
      {
        type: 'RANDOM',
        examSlug: 'exam-a',
        subjectIds: [11, 11],
        years: [],
        rounds: [],
        questionCount: 1,
        answerMode: 'QUESTIONS_ONLY',
        options,
      },
    ],
    [
      'an out-of-range RANDOM year',
      {
        type: 'RANDOM',
        examSlug: 'exam-a',
        subjectIds: [],
        years: [1899],
        rounds: [],
        questionCount: 1,
        answerMode: 'QUESTIONS_ONLY',
        options,
      },
    ],
    [
      'a non-canonical RANDOM round',
      {
        type: 'RANDOM',
        examSlug: 'exam-a',
        subjectIds: [],
        years: [],
        rounds: [' 1'],
        questionCount: 1,
        answerMode: 'QUESTIONS_ONLY',
        options,
      },
    ],
    [
      'a RANDOM count above the Web set maximum',
      {
        type: 'RANDOM',
        examSlug: 'exam-a',
        subjectIds: [],
        years: [],
        rounds: [],
        questionCount: 201,
        answerMode: 'QUESTIONS_ONLY',
        options,
      },
    ],
    [
      'empty MANUAL IDs',
      { type: 'MANUAL', questionIds: [], answerMode: 'QUESTIONS_ONLY', options },
    ],
    [
      'duplicate MANUAL IDs',
      { type: 'MANUAL', questionIds: [501, 501], answerMode: 'QUESTIONS_ONLY', options },
    ],
    [
      'an unknown print option',
      {
        ...fullPaperRequest,
        options: { ...options, serverSeed: false },
      },
    ],
    [
      'a non-boolean print option',
      {
        ...fullPaperRequest,
        options: { ...options, showSource: 'true' },
      },
    ],
    ['an unknown answer mode', { ...fullPaperRequest, answerMode: 'ANSWERS_INLINE' }],
  ])('rejects %s before the public printable request boundary', async (_name, body) => {
    let requests = 0;
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/printable-sets`, () => {
        requests += 1;
        return HttpResponse.json(guestPrintableCreateContract);
      }),
    );

    await expect(
      cbtApi.createPrintableSet(
        body as PrintableSetCreateRequest,
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toThrow();
    expect(requests).toBe(0);
  });

  it.each([
    [
      'a type field',
      { type: 'WRONG', questionIds: [501], answerMode: 'QUESTIONS_ONLY', options },
    ],
    ['empty IDs', { questionIds: [], answerMode: 'QUESTIONS_ONLY', options }],
    [
      'duplicate IDs',
      { questionIds: [501, 501], answerMode: 'QUESTIONS_ONLY', options },
    ],
    ['an unsafe ID', { questionIds: [0], answerMode: 'QUESTIONS_ONLY', options }],
    [
      'an unknown option',
      {
        questionIds: [501],
        answerMode: 'QUESTIONS_ONLY',
        options: { ...options, seed: 1 },
      },
    ],
  ])('rejects WRONG input with %s before the USER request boundary', async (_name, body) => {
    let requests = 0;
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/me/wrong-answers/printable-set`, () => {
        requests += 1;
        return HttpResponse.json(guestPrintableCreateContract);
      }),
    );

    await expect(
      cbtApi.createWrongPrintableSet(
        body as Parameters<typeof cbtApi.createWrongPrintableSet>[0],
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toThrow();
    expect(requests).toBe(0);
  });
});

describe('CBT IDs and frozen fixtures', () => {
  it.each(['', '0', '-1', '1.5', '01', '9007199254740992', undefined])(
    'rejects an unsafe CBT route ID %s before transport',
    (raw) => expect(() => parsePositiveCbtId(raw, 'attemptId')).toThrow(CbtRouteIdError),
  );

  it('parses a positive safe CBT route ID exactly once', () => {
    expect(parsePositiveCbtId('41', 'attemptId')).toBe(41);
  });

  it('keeps every non-null fixture ID numeric and safe', () => {
    const ids: unknown[] = [];
    allContracts.forEach((contract) => {
      visitContract(contract, (key, value) => {
        if ((key === 'id' || key.endsWith('Id')) && value !== null) {
          ids.push(value);
        }
      });
    });

    expect(ids.length).toBeGreaterThan(20);
    ids.forEach((id) => {
      expect(typeof id).toBe('number');
      expect(Number.isSafeInteger(id)).toBe(true);
      expect(id).toBeGreaterThan(0);
    });
  });

  it('keeps every choice and public controlled asset at its exact response shape', () => {
    const choices: unknown[] = [];
    const assets: unknown[] = [];
    allContracts.forEach((contract) => {
      visitContract(contract, (key, value) => {
        if (key === 'choices' && Array.isArray(value)) choices.push(...value);
        if (key === 'assets' && Array.isArray(value)) assets.push(...value);
      });
    });

    expect(choices.length).toBeGreaterThan(10);
    choices.forEach((choice) => {
      expect(Object.keys(choice as object).sort()).toEqual(['choiceNo', 'content', 'id']);
      expect(choice).toEqual({
        id: expect.any(Number),
        choiceNo: expect.any(Number),
        content: expect.any(String),
      });
    });
    expect(assets.length).toBeGreaterThan(0);
    assets.forEach((asset) => {
      expect(Object.keys(asset as object).sort()).toEqual(['alt', 'id', 'mimeType', 'url']);
      expect(asset).toEqual({
        id: expect.any(Number),
        url: expect.any(String),
        alt: expect.any(String),
        mimeType: expect.any(String),
      });
    });
  });
});

describe('cbtApi catalog contracts', () => {
  it('consumes each shared catalog fixture only from its matching endpoint', async () => {
    await expect(cbtApi.listExams({})).resolves.toEqual(catalogExamsContract.data);
    await expect(cbtApi.getExam('example-cert')).resolves.toEqual(catalogExamDetailContract.data);
    await expect(cbtApi.listPapers('example-cert', {})).resolves.toEqual(catalogPapersContract.data);
    await expect(cbtApi.getPaper(41)).resolves.toEqual(catalogPaperDetailContract.data);
    await expect(cbtApi.listQuestionPreviews({ paperId: 41 })).resolves.toEqual(
      catalogQuestionPreviewContract.data,
    );

    expect(Object.keys(await cbtApi.listExams({})).sort()).toEqual(['items', 'nextCursor']);
    expect(Object.keys(await cbtApi.listPapers('example-cert', {})).sort()).toEqual([
      'items',
      'nextCursor',
    ]);
    expect(Object.keys(await cbtApi.listQuestionPreviews({ paperId: 41 })).sort()).toEqual([
      'items',
      'nextCursor',
    ]);
  });

  it('serializes the exact exam filter names and omits absent values', async () => {
    let capturedUrl: URL | undefined;
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/exams`, ({ request }) => {
        capturedUrl = new URL(request.url);
        return HttpResponse.json(catalogExamsContract);
      }),
    );

    await cbtApi.listExams({
      q: '기사',
      category: 'CERTIFICATION',
      cursor: 'opaque-exam-cursor',
      size: 20,
    });

    expect(Array.from(capturedUrl?.searchParams.entries() ?? [])).toEqual([
      ['q', '기사'],
      ['category', 'CERTIFICATION'],
      ['cursor', 'opaque-exam-cursor'],
      ['size', '20'],
    ]);
  });

  it('serializes the exact five paper filter names and omits absent values', async () => {
    let capturedUrl: URL | undefined;
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/exams/exam-a/papers`, ({ request }) => {
        capturedUrl = new URL(request.url);
        return HttpResponse.json(catalogPapersContract);
      }),
    );

    await cbtApi.listPapers('exam-a', {
      year: 2026,
      round: '2',
      subjectId: 11,
      cursor: 'opaque-paper-cursor',
      size: 20,
    });

    expect(Array.from(capturedUrl?.searchParams.entries() ?? [])).toEqual([
      ['year', '2026'],
      ['round', '2'],
      ['subjectId', '11'],
      ['cursor', 'opaque-paper-cursor'],
      ['size', '20'],
    ]);
  });

  it('sends an opaque next cursor unchanged on the second page', async () => {
    const cursors: Array<string | null> = [];
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/exams`, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        cursors.push(cursor);
        return HttpResponse.json({
          success: true,
          data: { ...catalogExamsContract.data, nextCursor: cursor === null ? 'v1.X_/+=opaque' : null },
        });
      }),
    );

    const first = await cbtApi.listExams({ size: 20 });
    await cbtApi.listExams({ size: 20, cursor: first.nextCursor ?? undefined });

    expect(cursors).toEqual([null, 'v1.X_/+=opaque']);
  });

  it.each([0, 101, 1.5, Number.NaN])('rejects list size %s before transport', async (size) => {
    let requests = 0;
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/exams`, () => {
        requests += 1;
        return HttpResponse.json(catalogExamsContract);
      }),
    );

    await expect(cbtApi.listExams({ size })).rejects.toThrow(CbtContractError);
    expect(requests).toBe(0);
  });
});

describe('cbtApi account learning contracts', () => {
  it('parses copied history and wrong-answer fixtures and serializes exact filters', async () => {
    const urls: URL[] = [];
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/me/attempts`, ({ request }) => {
        urls.push(new URL(request.url));
        return HttpResponse.json(attemptHistoryContract);
      }),
      http.get(`${API_BASE_URL}/api/v1/cbt/me/wrong-answers`, ({ request }) => {
        urls.push(new URL(request.url));
        return HttpResponse.json(wrongAnswerContract);
      }),
    );

    await expect(cbtApi.listMyAttempts({ mode: 'EXAM', status: 'ABANDONED', cursor: 'NDE', size: 20 }))
      .resolves.toEqual(attemptHistoryContract.data);
    await expect(cbtApi.listWrongAnswers({ status: 'ACTIVE', cursor: 'NTE', size: 30 }))
      .resolves.toEqual(wrongAnswerContract.data);
    expect(Array.from(urls[0]!.searchParams.entries())).toEqual([
      ['mode', 'EXAM'], ['status', 'ABANDONED'], ['cursor', 'NDE'], ['size', '20'],
    ]);
    expect(Array.from(urls[1]!.searchParams.entries())).toEqual([
      ['status', 'ACTIVE'], ['cursor', 'NTE'], ['size', '30'],
    ]);
  });

  it('enforces history nullability, enums, page sizes, and exact response keys', async () => {
    await expect(cbtApi.listMyAttempts({ size: 0 })).rejects.toThrow(CbtContractError);
    await expect(cbtApi.listWrongAnswers({ size: 101 })).rejects.toThrow(CbtContractError);
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/me/attempts`, () => HttpResponse.json({
        success: true,
        data: { items: [{ ...attemptHistoryContract.data.items[0], status: 'SUBMITTED' }], nextCursor: null },
      })),
    );
    await expect(cbtApi.listMyAttempts({})).rejects.toThrow(CbtContractError);
  });

  it('resolves with zero body and adopts the exact server row', async () => {
    let request: Request | undefined;
    const resolved = { ...wrongAnswerContract.data.items[0], status: 'RESOLVED' as const };
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/me/wrong-answers/501/resolve`, ({ request: next }) => {
        request = next.clone();
        return HttpResponse.json({ success: true, data: resolved });
      }),
    );

    await expect(cbtApi.resolveWrongAnswer(501)).resolves.toEqual(resolved);
    expect(await request!.text()).toBe('');
    await expect(cbtApi.resolveWrongAnswer(0)).rejects.toThrow();
  });

  it('rejects a resolve response for a different requested question', async () => {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/me/wrong-answers/501/resolve`, () =>
        HttpResponse.json({ success: true, data: { ...wrongAnswerContract.data.items[0], questionId: 502 } }),
      ),
    );
    await expect(cbtApi.resolveWrongAnswer(501)).rejects.toThrow(CbtContractError);
  });

  it('accepts nullable WRONG_RETRY labels and rejects source/label mismatches', async () => {
    const retryItem = {
      ...attemptHistoryContract.data.items[0],
      sourceType: 'WRONG_RETRY',
      examName: null,
      paperTitle: null,
    };
    server.use(http.get(`${API_BASE_URL}/api/v1/cbt/me/attempts`, () => HttpResponse.json({
      success: true, data: { items: [retryItem], nextCursor: null },
    })));
    await expect(cbtApi.listMyAttempts({})).resolves.toMatchObject({ items: [retryItem] });

    server.use(http.get(`${API_BASE_URL}/api/v1/cbt/me/attempts`, () => HttpResponse.json({
      success: true,
      data: { items: [{ ...retryItem, sourceType: 'PAPER' }], nextCursor: null },
    })));
    await expect(cbtApi.listMyAttempts({})).rejects.toThrow(CbtContractError);
  });

  it('sends exact ordered unique retry IDs and parses the flat copied response', async () => {
    let request: Request | undefined;
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/me/wrong-answers/retry-attempt`, ({ request: next }) => {
        request = next.clone();
        return HttpResponse.json(wrongRetryContract);
      }),
    );

    await expect(cbtApi.createWrongRetry([502, 501], 'retry-key')).resolves.toEqual(wrongRetryContract.data);
    expect(await request!.json()).toEqual({ questionIds: [502, 501] });
    expect(request!.headers.get('Idempotency-Key')).toBe('retry-key');
    await expect(cbtApi.createWrongRetry([], 'key')).rejects.toThrow(CbtContractError);
    await expect(cbtApi.createWrongRetry([501, 501], 'key')).rejects.toThrow(CbtContractError);
    await expect(cbtApi.createWrongRetry(Array.from({ length: 201 }, (_, index) => index + 1), 'key'))
      .rejects.toThrow(CbtContractError);
  });
});

describe('cbtApi attempt contracts and headers', () => {
  it('creates exactly one WEB attempt without an installation or guest header', async () => {
    let capturedBody: unknown;
    let capturedHeaders: Headers | undefined;
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/attempts`, async ({ request }) => {
        capturedBody = await request.json();
        capturedHeaders = request.headers;
        return HttpResponse.json(guestAttemptCreateContract);
      }),
    );

    await expect(
      cbtApi.createAttempt(
        { paperId: 101, mode: 'PRACTICE', clientPlatform: 'WEB' },
        '12345678-1234-4234-9234-123456789012',
      ),
    ).resolves.toEqual(guestAttemptCreateContract.data);

    expect(capturedBody).toEqual({ paperId: 101, mode: 'PRACTICE', clientPlatform: 'WEB' });
    expect(capturedHeaders?.get('Idempotency-Key')).toBe('12345678-1234-4234-9234-123456789012');
    expect(capturedHeaders?.get('X-CBT-Attempt-Token')).toBeNull();
    expect(capturedHeaders?.get('X-CBT-Printable-Token')).toBeNull();
    expect(capturedHeaders?.get('X-CBT-Installation-Id')).toBeNull();
  });

  it('uses only the attempt header and never places an opaque secret in the URL', async () => {
    const secret = 'v1.X_/opaque+secret==';
    let capturedRequest: Request | undefined;
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/attempts/41`, ({ request }) => {
        capturedRequest = request;
        return HttpResponse.json(attemptDetailContract);
      }),
    );

    await expect(cbtApi.getAttempt(41, secret)).resolves.toEqual(attemptDetailContract.data);

    expect(capturedRequest?.url).not.toContain(secret);
    expect(capturedRequest?.headers.get('X-CBT-Attempt-Token')).toBe(secret);
    expect(capturedRequest?.headers.get('X-CBT-Printable-Token')).toBeNull();
    expect(capturedRequest?.headers.get('X-CBT-Installation-Id')).toBeNull();
  });

  it('uses the frozen answer, check, submit, result, and nullable claim contracts', async () => {
    await expect(cbtApi.saveAnswer(41, 92, 73, 'attempt-token')).resolves.toEqual(
      savedAnswerContract.data,
    );
    await expect(cbtApi.checkAnswer(41, 92, 73, 'attempt-token')).resolves.toEqual(
      practiceCheckContract.data,
    );
    await expect(cbtApi.submitAttempt(41, 'attempt-token')).resolves.toEqual(
      attemptResultContract.data,
    );
    await expect(cbtApi.getResult(41, 'attempt-token')).resolves.toEqual(
      attemptResultContract.data,
    );

    let claimHeaders: Headers | undefined;
    let claimBody = 'not-observed';
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/attempts/41/claim`, async ({ request }) => {
        claimHeaders = request.headers;
        claimBody = await request.text();
        return HttpResponse.json(attemptClaimContract);
      }),
    );
    await expect(
      cbtApi.claimAttempt(41, null, '12345678-1234-4234-9234-123456789012'),
    ).resolves.toEqual(attemptClaimContract.data);
    expect(claimBody).toBe('');
    expect(claimHeaders?.get('X-CBT-Attempt-Token')).toBeNull();
    expect(claimHeaders?.get('Idempotency-Key')).toBe('12345678-1234-4234-9234-123456789012');
    expect(claimHeaders?.get('X-CBT-Installation-Id')).toBeNull();
  });

  it.each([
    ['attempt id', () => cbtApi.getAttempt(0)],
    ['paper id', () => cbtApi.getPaper(Number.MAX_SAFE_INTEGER + 1)],
    ['attempt question id', () => cbtApi.saveAnswer(41, -1, 73)],
    ['choice id', () => cbtApi.checkAnswer(41, 92, 1.5)],
  ])('rejects an unsafe requested %s before transport', async (_name, request) => {
    let calls = 0;
    server.use(
      http.all(`${API_BASE_URL}/api/v1/cbt/*`, () => {
        calls += 1;
        return HttpResponse.json({ success: true, data: null });
      }),
    );

    await expect(request()).rejects.toThrow(CbtRouteIdError);
    expect(calls).toBe(0);
  });

  it('keeps one idempotency UUID stable until it is explicitly cleared', () => {
    vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce('11111111-1111-4111-8111-111111111111')
      .mockReturnValueOnce('22222222-2222-4222-8222-222222222222');

    const operation = 'attempt:create:101:PRACTICE';
    expect(getOrCreateIdempotencyKey(operation)).toBe('11111111-1111-4111-8111-111111111111');
    expect(getOrCreateIdempotencyKey(operation)).toBe('11111111-1111-4111-8111-111111111111');
    clearIdempotencyKey(operation);
    expect(getOrCreateIdempotencyKey(operation)).toBe('22222222-2222-4222-8222-222222222222');
  });
});

describe('cbtApi strict response parsing', () => {
  const fullPaperRequest: PrintableSetCreateRequest = {
    type: 'FULL_PAPER',
    paperId: 101,
    answerMode: 'QUESTIONS_ONLY',
    options: {
      showSource: true,
      showPageNumber: true,
      shuffleChoices: false,
      showWorkingSpace: false,
      showUserAnswer: true,
    },
  };

  async function requestPrintableWith(data: Record<string, unknown>): Promise<unknown> {
    server.use(
      http.post(`${API_BASE_URL}/api/v1/cbt/printable-sets`, () =>
        HttpResponse.json({ success: true, data })),
    );
    return cbtApi.createPrintableSet(
      fullPaperRequest,
      '11111111-1111-4111-8111-111111111111',
    );
  }

  it('parses the byte-identical Task 2 PrintableSet creation fixture', async () => {
    await expect(
      cbtApi.createPrintableSet(
        fullPaperRequest,
        '11111111-1111-4111-8111-111111111111',
      ),
    ).resolves.toEqual(guestPrintableCreateContract.data);
  });

  it('keeps creation DTO parsing ownership-neutral for a null USER token', async () => {
    const data = { ...guestPrintableCreateContract.data, guestToken: null };

    await expect(requestPrintableWith(data)).resolves.toEqual(data);
  });

  it.each([
    [
      'an unknown key',
      { ...guestPrintableCreateContract.data, owner: 'GUEST' },
    ],
    [
      'a missing key',
      Object.fromEntries(
        Object.entries(guestPrintableCreateContract.data).filter(([key]) => key !== 'guestToken'),
      ),
    ],
    ['a zero printable ID', { ...guestPrintableCreateContract.data, printableSetId: 0 }],
    ['a string printable ID', { ...guestPrintableCreateContract.data, printableSetId: '71' }],
    ['a zero question count', { ...guestPrintableCreateContract.data, questionCount: 0 }],
    ['a count above 200', { ...guestPrintableCreateContract.data, questionCount: 201 }],
    ['a fractional count', { ...guestPrintableCreateContract.data, questionCount: 1.5 }],
    ['a non-string guest token', { ...guestPrintableCreateContract.data, guestToken: 71 }],
    [
      'a past expiry',
      { ...guestPrintableCreateContract.data, expiresAt: '2026-08-10T23:59:59Z' },
    ],
    [
      'an expiry equal to now',
      { ...guestPrintableCreateContract.data, expiresAt: '2026-08-11T00:00:00Z' },
    ],
    [
      'an impossible expiry',
      { ...guestPrintableCreateContract.data, expiresAt: '2099-02-30T00:00:00Z' },
    ],
    [
      'an offset expiry',
      { ...guestPrintableCreateContract.data, expiresAt: '2099-08-12T00:00:00+00:00' },
    ],
  ])('rejects PrintableSet creation data with %s', async (_name, data) => {
    await expect(requestPrintableWith(data)).rejects.toThrow();
  });

  it('accepts an existing canonical fractional UTC instant without rewriting it', async () => {
    const data = {
      ...guestPrintableCreateContract.data,
      expiresAt: '2099-08-12T00:00:00.123456789Z',
    };

    await expect(requestPrintableWith(data)).resolves.toEqual(data);
  });

  type PreviewItemFixture = Record<string, unknown> & {
    subject: Record<string, unknown>;
    choices: Array<Record<string, unknown>>;
    assets: Array<Record<string, unknown>>;
  };
  type PreviewContractFixture = {
    success: true;
    data: Record<string, unknown> & {
      items: PreviewItemFixture[];
      nextCursor: unknown;
    };
  };

  function previewFixture(): PreviewContractFixture {
    return structuredClone(catalogQuestionPreviewContract) as unknown as PreviewContractFixture;
  }

  async function requestPreviewWith(fixture: PreviewContractFixture): Promise<unknown> {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/questions`, () => HttpResponse.json(fixture)),
    );
    return cbtApi.listQuestionPreviews({ paperId: 41 });
  }

  it.each([
    [
      'an unknown page key',
      (fixture: PreviewContractFixture) => {
        fixture.data.debug = true;
      },
    ],
    [
      'a missing page key',
      (fixture: PreviewContractFixture) => {
        delete fixture.data.nextCursor;
      },
    ],
    [
      'an unknown question key',
      (fixture: PreviewContractFixture) => {
        fixture.data.items[0]!.answer = 1;
      },
    ],
    [
      'a missing question key',
      (fixture: PreviewContractFixture) => {
        delete fixture.data.items[0]!.printAllowed;
      },
    ],
    [
      'an unknown subject key',
      (fixture: PreviewContractFixture) => {
        fixture.data.items[0]!.subject.code = 'core';
      },
    ],
    [
      'a missing subject key',
      (fixture: PreviewContractFixture) => {
        delete fixture.data.items[0]!.subject.name;
      },
    ],
    [
      'an unknown choice key',
      (fixture: PreviewContractFixture) => {
        fixture.data.items[0]!.choices[0]!.correct = true;
      },
    ],
    [
      'a missing choice key',
      (fixture: PreviewContractFixture) => {
        delete fixture.data.items[0]!.choices[0]!.content;
      },
    ],
    [
      'a missing asset key',
      (fixture: PreviewContractFixture) => {
        delete fixture.data.items[0]!.assets[0]!.alt;
      },
    ],
  ])('rejects a question preview with %s', async (_name, mutate) => {
    const fixture = previewFixture();
    mutate(fixture);

    await expect(requestPreviewWith(fixture)).rejects.toThrow(CbtContractError);
  });

  it.each([
    [
      'a zero question ID',
      (item: PreviewItemFixture) => {
        item.questionId = 0;
      },
    ],
    [
      'an unsafe revision ID',
      (item: PreviewItemFixture) => {
        item.questionRevisionId = Number.MAX_SAFE_INTEGER + 1;
      },
    ],
    [
      'a string paper ID',
      (item: PreviewItemFixture) => {
        item.paperId = '41';
      },
    ],
    [
      'a negative subject ID',
      (item: PreviewItemFixture) => {
        item.subject.id = -1;
      },
    ],
    [
      'a zero subject order',
      (item: PreviewItemFixture) => {
        item.subject.order = 0;
      },
    ],
    [
      'a fractional sequence',
      (item: PreviewItemFixture) => {
        item.sequence = 1.5;
      },
    ],
    [
      'a zero choice ID',
      (item: PreviewItemFixture) => {
        item.choices[0]!.id = 0;
      },
    ],
    [
      'a zero choice number',
      (item: PreviewItemFixture) => {
        item.choices[0]!.choiceNo = 0;
      },
    ],
  ])('rejects a question preview with %s', async (_name, mutate) => {
    const fixture = previewFixture();
    mutate(fixture.data.items[0]!);

    await expect(requestPreviewWith(fixture)).rejects.toThrow();
  });

  it.each([
    [
      'only one choice',
      (item: PreviewItemFixture) => {
        item.choices = [item.choices[0]!];
      },
    ],
    [
      'duplicate choice IDs',
      (item: PreviewItemFixture) => {
        item.choices[1]!.id = item.choices[0]!.id;
      },
    ],
    [
      'duplicate choice numbers',
      (item: PreviewItemFixture) => {
        item.choices[1]!.choiceNo = item.choices[0]!.choiceNo;
      },
    ],
    [
      'an out-of-range choice number',
      (item: PreviewItemFixture) => {
        item.choices[1]!.choiceNo = 3;
      },
    ],
    [
      'a non-boolean printAllowed',
      (item: PreviewItemFixture) => {
        item.printAllowed = 1;
      },
    ],
  ])('rejects a question preview with %s before selection', async (_name, mutate) => {
    const fixture = previewFixture();
    mutate(fixture.data.items[0]!);

    await expect(requestPreviewWith(fixture)).rejects.toThrow(CbtContractError);
  });

  it.each([
    ['external absolute URL', { url: 'https://evil.example/asset.png' }],
    ['protocol-relative URL', { url: '//evil.example/asset.png' }],
    ['mismatched path ID', { url: '/api/v1/cbt/assets/82' }],
    ['query', { url: '/api/v1/cbt/assets/81?raw=1' }],
    ['fragment', { url: '/api/v1/cbt/assets/81#raw' }],
    ['forbidden MIME', { mimeType: 'image/svg+xml' }],
    ['private object key', { objectKey: 'private/key' }],
    ['private digest', { digest: 'private-digest' }],
    ['private scope', { scope: 'private-scope' }],
  ])('rejects a question-preview asset with %s before render', async (_name, mutation) => {
    const fixture = structuredClone(catalogQuestionPreviewContract) as {
      data: { items: Array<{ assets: Array<Record<string, unknown>> }> };
      success: true;
    };
    Object.assign(fixture.data.items[0]!.assets[0]!, mutation);
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/questions`, () => HttpResponse.json(fixture)),
    );

    await expect(cbtApi.listQuestionPreviews({ paperId: 41 })).rejects.toThrow(CbtContractError);
  });

  it.each([
    ['attempt detail', '/api/v1/cbt/attempts/41', attemptDetailContract],
    ['attempt result', '/api/v1/cbt/attempts/41/result', attemptResultContract],
  ] as const)('rejects an invalid asset in %s', async (_name, path, contract) => {
    const fixture = structuredClone(contract) as {
      data: { questions?: Array<{ assets: Array<Record<string, unknown>> }>; items?: Array<{ assets: Array<Record<string, unknown>> }> };
      success: true;
    };
    const item = fixture.data.questions?.[0] ?? fixture.data.items?.[0];
    Object.assign(item!.assets[0]!, { objectKey: 'must-never-reach-web' });
    server.use(http.get(`${API_BASE_URL}${path}`, () => HttpResponse.json(fixture)));

    const result = path.endsWith('/result')
      ? cbtApi.getResult(41, 'attempt-token')
      : cbtApi.getAttempt(41, 'attempt-token');
    await expect(result).rejects.toThrow(CbtContractError);
  });

  it('rejects a string backend ID instead of coercing it to a number', async () => {
    const fixture = structuredClone(attemptDetailContract) as unknown as {
      data: { questions: Array<{ choices: Array<{ id: unknown }> }> };
      success: true;
    };
    fixture.data.questions[0]!.choices[0]!.id = '71';
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/attempts/41`, () => HttpResponse.json(fixture)),
    );

    await expect(cbtApi.getAttempt(41, 'attempt-token')).rejects.toThrow(CbtRouteIdError);
  });

  it.each([
    ['unknown attempt status', { status: 'EXPIRED' }],
    ['unknown attempt source type', { sourceType: 'MANUAL' }],
  ])('rejects an %s', async (_name, mutation) => {
    const fixture = structuredClone(attemptDetailContract) as unknown as {
      data: Record<string, unknown>;
      success: true;
    };
    Object.assign(fixture.data, mutation);
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/attempts/41`, () => HttpResponse.json(fixture)),
    );

    await expect(cbtApi.getAttempt(41, 'attempt-token')).rejects.toThrow(CbtContractError);
  });
});

describe('cbtApi printable read contracts and security boundary', () => {
  type MutablePrintableFixture = {
    success: true;
    data: Record<string, unknown> & {
      set: Record<string, unknown> & { options: Record<string, unknown> };
      questions: Array<
        Record<string, unknown> & {
          choices: Array<Record<string, unknown>>;
          assets: Array<Record<string, unknown>>;
        }
      >;
      answerKey?: Array<Record<string, unknown>>;
      answers?: Array<Record<string, unknown>>;
    };
  };

  function printableFixture(
    source: typeof printableQuestionsOnlyContract | typeof printableAnswerKeyContract | typeof printableExplanationsContract =
      printableQuestionsOnlyContract,
  ): MutablePrintableFixture {
    return structuredClone(source) as unknown as MutablePrintableFixture;
  }

  async function requestPrintablePreviewWith(
    fixture: MutablePrintableFixture,
    requestedId = 71,
  ): Promise<unknown> {
    server.use(
      http.get(
        `${API_BASE_URL}/api/v1/cbt/printable-sets/${requestedId}/preview`,
        () => HttpResponse.json(fixture),
      ),
    );
    return cbtApi.getPrintablePreview(requestedId, 'opaque-printable-secret');
  }

  async function requestPrintableSetWith(
    data: Record<string, unknown>,
    requestedId = 71,
  ): Promise<unknown> {
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/printable-sets/${requestedId}`, () =>
        HttpResponse.json({ success: true, data })),
    );
    return cbtApi.getPrintableSet(requestedId, 'opaque-printable-secret');
  }

  it('parses metadata without treating a canonical server-owned expiry as a client clock decision', async () => {
    vi.mocked(Date.now).mockReturnValue(Date.parse('2099-01-01T00:00:00Z'));
    const metadata = structuredClone(printableQuestionsOnlyContract.data.set) as unknown as Record<
      string,
      unknown
    >;

    await expect(requestPrintableSetWith(metadata)).resolves.toEqual(metadata);
  });

  it.each([
    ['QUESTIONS_ONLY', printableQuestionsOnlyContract],
    ['SEPARATE_ANSWER_KEY', printableAnswerKeyContract],
    ['ANSWER_AND_EXPLANATION', printableExplanationsContract],
  ] as const)('parses the byte-identical %s Backend preview fixture', async (_mode, fixture) => {
    await expect(
      requestPrintablePreviewWith(printableFixture(fixture)),
    ).resolves.toEqual(fixture.data);
  });

  it.each([
    ['metadata without a token', false, undefined],
    ['metadata with a token', false, 'v1.X_/opaque+secret=='],
    ['preview without a token', true, undefined],
    ['preview with a token', true, 'v1.X_/opaque+secret=='],
  ] as const)(
    'sends exact OPTIONAL GET boundary for %s',
    async (_name, preview, printableToken) => {
      let capturedRequest: Request | undefined;
      const suffix = preview ? '/preview' : '';
      server.use(
        http.get(
          `${API_BASE_URL}/api/v1/cbt/printable-sets/71${suffix}`,
          ({ request }) => {
            capturedRequest = request.clone();
            return HttpResponse.json(
              preview
                ? printableQuestionsOnlyContract
                : { success: true, data: printableQuestionsOnlyContract.data.set },
            );
          },
        ),
      );

      const result = preview
        ? cbtApi.getPrintablePreview(71, printableToken)
        : cbtApi.getPrintableSet(71, printableToken);
      await expect(result).resolves.toBeDefined();

      const request = capturedRequest!;
      expect(request.method).toBe('GET');
      expect(request.url).toBe(`${API_BASE_URL}/api/v1/cbt/printable-sets/71${suffix}`);
      expect(new URL(request.url).search).toBe('');
      expect(await request.text()).toBe('');
      expect(request.headers.get('X-CBT-Printable-Token')).toBe(printableToken ?? null);
      expect(request.headers.get('X-CBT-Attempt-Token')).toBeNull();
      expect(request.headers.get('X-CBT-Installation-Id')).toBeNull();
      expect(request.headers.get('Idempotency-Key')).toBeNull();
      expect(request.headers.get('Authorization')).toBeNull();
      if (printableToken !== undefined) expect(request.url).not.toContain(printableToken);
    },
  );

  it.each([
    ['metadata', false],
    ['preview', true],
  ] as const)('forwards an AbortSignal to the %s GET', async (_name, preview) => {
    let requests = 0;
    const controller = new AbortController();
    controller.abort();
    server.use(
      http.get(`${API_BASE_URL}/api/v1/cbt/printable-sets/71*`, () => {
        requests += 1;
        return HttpResponse.json(printableQuestionsOnlyContract);
      }),
    );

    const result = preview
      ? cbtApi.getPrintablePreview(71, undefined, controller.signal)
      : cbtApi.getPrintableSet(71, undefined, controller.signal);
    await expect(result).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    expect(requests).toBe(0);
  });

  it.each([
    ['metadata', false],
    ['preview', true],
  ] as const)('rejects an unsafe requested printable ID before %s transport', async (_name, preview) => {
    let requests = 0;
    server.use(
      http.all(`${API_BASE_URL}/api/v1/cbt/printable-sets/*`, () => {
        requests += 1;
        return HttpResponse.json(printableQuestionsOnlyContract);
      }),
    );

    const result = preview
      ? cbtApi.getPrintablePreview(0, 'secret')
      : cbtApi.getPrintableSet(Number.MAX_SAFE_INTEGER + 1, 'secret');
    await expect(result).rejects.toThrow(CbtRouteIdError);
    expect(requests).toBe(0);
  });

  it.each([
    ['metadata', false],
    ['preview', true],
  ] as const)('rejects a returned printable ID that differs from the requested %s ID', async (_name, preview) => {
    const requestedId = 72;
    const result = preview
      ? requestPrintablePreviewWith(printableFixture(), requestedId)
      : requestPrintableSetWith(
          structuredClone(printableQuestionsOnlyContract.data.set) as unknown as Record<
            string,
            unknown
          >,
          requestedId,
        );

    await expect(result).rejects.toThrow(CbtContractError);
  });

  it.each([
    [
      'an unknown metadata key',
      (set: Record<string, unknown>) => {
        set.owner = 'GUEST';
      },
    ],
    [
      'a missing metadata key',
      (set: Record<string, unknown>) => {
        delete set.title;
      },
    ],
    [
      'a zero metadata ID',
      (set: Record<string, unknown>) => {
        set.printableSetId = 0;
      },
    ],
    [
      'an unsafe metadata ID',
      (set: Record<string, unknown>) => {
        set.printableSetId = Number.MAX_SAFE_INTEGER + 1;
      },
    ],
    [
      'an unknown printable type',
      (set: Record<string, unknown>) => {
        set.type = 'CUSTOM';
      },
    ],
    [
      'an unknown answer mode',
      (set: Record<string, unknown>) => {
        set.answerMode = 'INLINE';
      },
    ],
    [
      'a non-string title',
      (set: Record<string, unknown>) => {
        set.title = 71;
      },
    ],
    [
      'an unknown option',
      (set: Record<string, unknown>) => {
        (set.options as Record<string, unknown>).seed = 1;
      },
    ],
    [
      'a missing option',
      (set: Record<string, unknown>) => {
        delete (set.options as Record<string, unknown>).showSource;
      },
    ],
    [
      'a non-boolean option',
      (set: Record<string, unknown>) => {
        (set.options as Record<string, unknown>).showPageNumber = 1;
      },
    ],
    [
      'a zero question count',
      (set: Record<string, unknown>) => {
        set.questionCount = 0;
      },
    ],
    [
      'a fractional question count',
      (set: Record<string, unknown>) => {
        set.questionCount = 1.5;
      },
    ],
    [
      'a question count above the frozen set maximum',
      (set: Record<string, unknown>) => {
        set.questionCount = 201;
      },
    ],
    [
      'an unsafe question count',
      (set: Record<string, unknown>) => {
        set.questionCount = Number.MAX_SAFE_INTEGER + 1;
      },
    ],
    [
      'an impossible UTC expiry',
      (set: Record<string, unknown>) => {
        set.expiresAt = '2026-02-30T00:00:00Z';
      },
    ],
    [
      'an offset expiry',
      (set: Record<string, unknown>) => {
        set.expiresAt = '2026-08-12T09:00:00+09:00';
      },
    ],
    [
      'a UTC expiry with excessive precision',
      (set: Record<string, unknown>) => {
        set.expiresAt = '2026-08-12T00:00:00.1234567890Z';
      },
    ],
  ])('rejects PrintableSet metadata with %s', async (_name, mutate) => {
    const metadata = structuredClone(printableQuestionsOnlyContract.data.set) as unknown as Record<
      string,
      unknown
    >;
    mutate(metadata);

    await expect(requestPrintableSetWith(metadata)).rejects.toThrow();
  });

  it('accepts canonical fractional UTC metadata without inventing a wall-clock or precision rewrite', async () => {
    const metadata = structuredClone(printableQuestionsOnlyContract.data.set) as unknown as Record<
      string,
      unknown
    >;
    metadata.expiresAt = '2026-08-12T00:00:00.123456789Z';

    await expect(requestPrintableSetWith(metadata)).resolves.toEqual(metadata);
  });

  it.each([
    [
      'an unknown root key',
      (fixture: MutablePrintableFixture) => {
        fixture.data.debug = true;
      },
    ],
    [
      'a missing root key',
      (fixture: MutablePrintableFixture) => {
        delete fixture.data.questions;
      },
    ],
    [
      'an answer-bearing field in QUESTIONS_ONLY',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answerKey = [];
      },
    ],
    [
      'a root shape that does not match its answer mode',
      (fixture: MutablePrintableFixture) => {
        fixture.data.set.answerMode = 'SEPARATE_ANSWER_KEY';
      },
    ],
    [
      'a question-count mismatch',
      (fixture: MutablePrintableFixture) => {
        fixture.data.set.questionCount = 3;
      },
    ],
    [
      'a duplicate question ID',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[1]!.questionId = fixture.data.questions[0]!.questionId;
      },
    ],
    [
      'a duplicate revision ID',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[1]!.questionRevisionId =
          fixture.data.questions[0]!.questionRevisionId;
      },
    ],
    [
      'a duplicate sequence',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[1]!.sequence = fixture.data.questions[0]!.sequence;
      },
    ],
    [
      'an unknown question key',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.answer = 1;
      },
    ],
    [
      'a missing nullable source key',
      (fixture: MutablePrintableFixture) => {
        delete fixture.data.questions[0]!.sourceDisplay;
      },
    ],
    [
      'a non-nullable-or-string source',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.sourceDisplay = 1;
      },
    ],
    [
      'a zero question sequence',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.sequence = 0;
      },
    ],
    [
      'an unsafe question ID',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.questionId = Number.MAX_SAFE_INTEGER + 1;
      },
    ],
    [
      'a fractional revision ID',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.questionRevisionId = 61.5;
      },
    ],
    [
      'a non-string subject',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.subjectName = null;
      },
    ],
    [
      'a non-string body',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.body = 1;
      },
    ],
    [
      'fewer than two choices',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.choices = [fixture.data.questions[0]!.choices[0]!];
      },
    ],
    [
      'duplicate choice IDs',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.choices[1]!.id =
          fixture.data.questions[0]!.choices[0]!.id;
      },
    ],
    [
      'duplicate choice numbers',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.choices[1]!.choiceNo =
          fixture.data.questions[0]!.choices[0]!.choiceNo;
      },
    ],
    [
      'a zero choice number',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.choices[0]!.choiceNo = 0;
      },
    ],
    [
      'an unsafe choice number',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.choices[0]!.choiceNo = Number.MAX_SAFE_INTEGER + 1;
      },
    ],
    [
      'an unknown choice key',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.choices[0]!.correct = true;
      },
    ],
    [
      'a non-string choice body',
      (fixture: MutablePrintableFixture) => {
        fixture.data.questions[0]!.choices[0]!.content = 1;
      },
    ],
  ])('rejects a printable preview with %s', async (_name, mutate) => {
    const fixture = printableFixture();
    mutate(fixture);

    await expect(requestPrintablePreviewWith(fixture)).rejects.toThrow();
  });

  it('accepts nullable sourceDisplay while preserving server choice numbers', async () => {
    const fixture = printableFixture(printableAnswerKeyContract);
    fixture.data.questions[0]!.sourceDisplay = null;
    fixture.data.questions[0]!.choices[0]!.choiceNo = 7;
    fixture.data.answerKey![0]!.correctChoiceNo = 7;

    await expect(requestPrintablePreviewWith(fixture)).resolves.toEqual(fixture.data);
  });

  it.each([
    ['external absolute URL', { url: 'https://evil.example/asset.png' }],
    ['protocol-relative URL', { url: '//evil.example/asset.png' }],
    ['mismatched path ID', { url: '/api/v1/cbt/assets/82' }],
    ['query', { url: '/api/v1/cbt/assets/81?raw=1' }],
    ['fragment', { url: '/api/v1/cbt/assets/81#raw' }],
    ['forbidden MIME', { mimeType: 'image/svg+xml' }],
    ['private object key', { objectKey: 'private/key' }],
    ['private digest', { digest: 'private-digest' }],
    ['private scope', { scope: 'private-scope' }],
  ])('rejects an entire printable preview asset with %s', async (_name, mutation) => {
    const fixture = printableFixture();
    Object.assign(fixture.data.questions[0]!.assets[0]!, mutation);

    await expect(requestPrintablePreviewWith(fixture)).rejects.toThrow(CbtContractError);
  });

  it.each([
    [
      'a missing answerKey',
      (fixture: MutablePrintableFixture) => {
        delete fixture.data.answerKey;
      },
    ],
    [
      'an unknown answerKey key',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answerKey![0]!.explanation = null;
      },
    ],
    [
      'an answerKey length mismatch',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answerKey!.pop();
      },
    ],
    [
      'an answerKey sequence misalignment',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answerKey![0]!.sequence = 2;
      },
    ],
    [
      'an answerKey choice not supplied for that question',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answerKey![0]!.correctChoiceNo = 99;
      },
    ],
    [
      'a zero answerKey choice number',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answerKey![0]!.correctChoiceNo = 0;
      },
    ],
  ])('rejects SEPARATE_ANSWER_KEY with %s', async (_name, mutate) => {
    const fixture = printableFixture(printableAnswerKeyContract);
    mutate(fixture);

    await expect(requestPrintablePreviewWith(fixture)).rejects.toThrow(CbtContractError);
  });

  it.each([
    [
      'a missing nullable answer field',
      (fixture: MutablePrintableFixture) => {
        delete fixture.data.answers![0]!.explanation;
      },
    ],
    [
      'an unknown answer field',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answers![0]!.debug = true;
      },
    ],
    [
      'an answers length mismatch',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answers!.pop();
      },
    ],
    [
      'an answer sequence misalignment',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answers![1]!.sequence = 1;
      },
    ],
    [
      'a correct choice not supplied for that question',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answers![0]!.correctChoiceNo = 99;
      },
    ],
    [
      'a user choice not supplied for that question',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answers![0]!.userChoiceNo = 99;
      },
    ],
    [
      'a zero user choice number',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answers![0]!.userChoiceNo = 0;
      },
    ],
    [
      'a non-null-or-string explanation',
      (fixture: MutablePrintableFixture) => {
        fixture.data.answers![0]!.explanation = 1;
      },
    ],
  ])('rejects ANSWER_AND_EXPLANATION with %s', async (_name, mutate) => {
    const fixture = printableFixture(printableExplanationsContract);
    mutate(fixture);

    await expect(requestPrintablePreviewWith(fixture)).rejects.toThrow(CbtContractError);
  });
});
