import { HttpResponse, http } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { clearIdempotencyKey, getOrCreateIdempotencyKey } from '../../../app/api/idempotency';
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
