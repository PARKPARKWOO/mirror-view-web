import { HttpResponse, http } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { platformAuthContract } from '../config/platformAuthContract';
import { ApiError } from './apiError';
import {
  DERIVED_MAX_RANDOM_IDEMPOTENCY_OPERATION_KEY_LENGTH,
  MAX_IDEMPOTENCY_OPERATION_KEY_LENGTH,
  clearIdempotencyKey,
  clearIdempotencyKeyIfMatches,
  clearPreparedIdempotencyKeyIfMatches,
  getOrCreateIdempotencyKey,
  getOrCreatePreparedIdempotencyKey,
  prepareIdempotencyOperation,
} from './idempotency';
import { httpRequest, setRequiredUnauthorizedHandler } from './httpClient';
import {
  normalizePrintableRequest,
  printableOperationName,
} from '../../features/cbt/printable-set/printableSetReducer';

const API_BASE_URL = 'http://localhost:10000';
const AUTH_BASE_URL = 'http://localhost:8081';
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));

afterEach(() => {
  server.resetHandlers();
  setRequiredUnauthorizedHandler(null);
  window.sessionStorage.clear();
  document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  vi.restoreAllMocks();
});

afterAll(() => server.close());

describe('httpRequest', () => {
  it('uses the Gateway origin, includes cookies, and unwraps a success envelope', async () => {
    let requestCredentials: RequestCredentials | undefined;
    let requestUrl: URL | undefined;

    server.use(
      http.get(`${API_BASE_URL}/api/v1/catalog`, ({ request }) => {
        requestCredentials = request.credentials;
        requestUrl = new URL(request.url);
        return HttpResponse.json({ success: true, data: { catalogId: 'catalog-1' } });
      }),
    );

    await expect(
      httpRequest<{ catalogId: string }>({
        method: 'GET',
        url: '/api/v1/catalog?view=compact',
        authMode: 'NONE',
        params: { q: '기사', size: 20, omitted: undefined },
      }),
    ).resolves.toEqual({ catalogId: 'catalog-1' });

    expect(requestCredentials).toBe('include');
    expect(requestUrl?.origin).toBe(API_BASE_URL);
    expect(requestUrl?.searchParams.get('view')).toBe('compact');
    expect(requestUrl?.searchParams.get('q')).toBe('기사');
    expect(requestUrl?.searchParams.get('size')).toBe('20');
    expect(requestUrl?.searchParams.has('omitted')).toBe(false);
  });

  it('copies only the frozen CSRF cookie into the frozen header for unsafe requests', async () => {
    document.cookie = 'XSRF-TOKEN=csrf-value-123; Path=/';
    document.cookie = 'legacy-xsrf=must-not-be-used; Path=/';
    let capturedHeaders: Headers | undefined;

    server.use(
      http.post(`${API_BASE_URL}/api/v1/attempts`, ({ request }) => {
        capturedHeaders = request.headers;
        return HttpResponse.json({ success: true, data: { attemptId: 'attempt-1' } });
      }),
    );

    await httpRequest({
      method: 'POST',
      url: '/api/v1/attempts',
      authMode: 'OPTIONAL',
      data: { catalogId: 'catalog-1' },
    });

    expect(capturedHeaders?.get('X-XSRF-TOKEN')).toBe('csrf-value-123');
    expect(capturedHeaders?.get('Authorization')).toBeNull();
    expect(capturedHeaders?.get('X-CBT-Installation-Id')).toBeNull();
  });

  it('adds only explicitly supplied CBT capability and idempotency headers', async () => {
    let capturedHeaders: Headers | undefined;

    server.use(
      http.patch(`${API_BASE_URL}/api/v1/attempts/attempt-1`, ({ request }) => {
        capturedHeaders = request.headers;
        return HttpResponse.json({ success: true, data: null });
      }),
    );

    await httpRequest({
      method: 'PATCH',
      url: '/api/v1/attempts/attempt-1',
      authMode: 'OPTIONAL',
      attemptToken: 'attempt-secret',
      printableToken: 'printable-secret',
      idempotencyKey: 'operation-id',
      data: { answer: 2 },
    });

    expect(capturedHeaders?.get('X-CBT-Attempt-Token')).toBe('attempt-secret');
    expect(capturedHeaders?.get('X-CBT-Printable-Token')).toBe('printable-secret');
    expect(capturedHeaders?.get('Idempotency-Key')).toBe('operation-id');
    expect(capturedHeaders?.get('Authorization')).toBeNull();
    expect(capturedHeaders?.get('X-CBT-Installation-Id')).toBeNull();
  });

  it.each([
    'https://evil.example/collect',
    '//evil.example/collect',
    '/\\evil.example/collect',
    'javascript:alert(1)',
  ])('rejects a non-Gateway target before credentials or capability headers can leave: %s', async (url) => {
    let escapedRequests = 0;
    document.cookie = 'XSRF-TOKEN=must-stay-local; Path=/';

    server.use(
      http.all('https://evil.example/*', () => {
        escapedRequests += 1;
        return HttpResponse.json({ success: true, data: null });
      }),
      http.all('http://evil.example/*', () => {
        escapedRequests += 1;
        return HttpResponse.json({ success: true, data: null });
      }),
    );

    await expect(
      httpRequest({
        method: 'POST',
        url,
        authMode: 'OPTIONAL',
        attemptToken: 'attempt-secret-that-must-stay-local',
        printableToken: 'printable-secret-that-must-stay-local',
        data: {},
      }),
    ).rejects.toMatchObject({ status: 0, code: 'REQUEST_URL_INVALID' });

    expect(escapedRequests).toBe(0);
  });

  it('rejects the exact Auth revoke URL before the Auth origin can be contacted', async () => {
    let authRequests = 0;

    server.use(
      http.post(`${AUTH_BASE_URL}${platformAuthContract.logoutPath}`, () => {
        authRequests += 1;
        return HttpResponse.json({ success: true, data: null });
      }),
    );

    await expect(
      httpRequest({
        method: 'POST',
        url: `${AUTH_BASE_URL}${platformAuthContract.logoutPath}`,
        authMode: 'REQUIRED',
      }),
    ).rejects.toMatchObject({ status: 0, code: 'REQUEST_URL_INVALID' });

    expect(authRequests).toBe(0);
  });

  it.each(['NONE', 'OPTIONAL'] as const)(
    'does not mutate the session or retry token reissue for a %s 401',
    async (authMode) => {
      const onRequiredUnauthorized = vi.fn();
      let reissueRequests = 0;
      let capturedHeaders: Headers | undefined;
      setRequiredUnauthorizedHandler(onRequiredUnauthorized);
      const storageRead = vi.spyOn(Storage.prototype, 'getItem');
      const storageWrite = vi.spyOn(Storage.prototype, 'setItem');

      server.use(
        http.get(`${API_BASE_URL}/api/v1/protected/${authMode}`, ({ request }) => {
          capturedHeaders = request.headers;
          return HttpResponse.json(
            { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
            { status: 401 },
          );
        }),
        http.all('*/api/v1/auth/token/reissue', () => {
          reissueRequests += 1;
          return HttpResponse.json({ success: true, data: null });
        }),
      );

      await expect(
        httpRequest({
          method: 'GET',
          url: `/api/v1/protected/${authMode}`,
          authMode,
        }),
      ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });

      expect(onRequiredUnauthorized).not.toHaveBeenCalled();
      expect(reissueRequests).toBe(0);
      expect(capturedHeaders?.get('Authorization')).toBeNull();
      expect(storageRead).not.toHaveBeenCalledWith('accessToken');
      expect(storageRead).not.toHaveBeenCalledWith('refreshToken');
      expect(storageWrite).not.toHaveBeenCalled();
    },
  );

  it('notifies the session exactly once for a REQUIRED 401 without retrying', async () => {
    const onRequiredUnauthorized = vi.fn();
    let protectedRequests = 0;
    let reissueRequests = 0;
    let capturedHeaders: Headers | undefined;
    setRequiredUnauthorizedHandler(onRequiredUnauthorized);
    const storageRead = vi.spyOn(Storage.prototype, 'getItem');
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem');

    server.use(
      http.get(`${API_BASE_URL}/api/v1/protected`, ({ request }) => {
        protectedRequests += 1;
        capturedHeaders = request.headers;
        return HttpResponse.json(
          { success: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
          { status: 401 },
        );
      }),
      http.all('*/api/v1/auth/token/reissue', () => {
        reissueRequests += 1;
        return HttpResponse.json({ success: true, data: null });
      }),
    );

    await expect(
      httpRequest({ method: 'GET', url: '/api/v1/protected', authMode: 'REQUIRED' }),
    ).rejects.toBeInstanceOf(ApiError);

    expect(onRequiredUnauthorized).toHaveBeenCalledTimes(1);
    expect(protectedRequests).toBe(1);
    expect(reissueRequests).toBe(0);
    expect(capturedHeaders?.get('Authorization')).toBeNull();
    expect(storageRead).not.toHaveBeenCalled();
    expect(storageWrite).not.toHaveBeenCalled();
  });

  it('does not mutate the session for a guest capability 403', async () => {
    const onRequiredUnauthorized = vi.fn();
    setRequiredUnauthorizedHandler(onRequiredUnauthorized);

    server.use(
      http.get(`${API_BASE_URL}/api/v1/guest-attempt`, () =>
        HttpResponse.json(
          { success: false, code: 'ATTEMPT_TOKEN_INVALID', message: '응시 토큰이 올바르지 않습니다.' },
          { status: 403 },
        ),
      ),
    );

    await expect(
      httpRequest({
        method: 'GET',
        url: '/api/v1/guest-attempt',
        authMode: 'OPTIONAL',
        attemptToken: 'invalid-token',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'ATTEMPT_TOKEN_INVALID' });

    expect(onRequiredUnauthorized).not.toHaveBeenCalled();
  });

  it('turns a failure envelope and a malformed envelope into typed errors without logging secrets', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleDebug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const consoleTrace = vi.spyOn(console, 'trace').mockImplementation(() => undefined);

    server.use(
      http.get(`${API_BASE_URL}/api/v1/failure`, () =>
        HttpResponse.json(
          {
            success: false,
            code: 'CATALOG_NOT_FOUND',
            message: '카탈로그를 찾을 수 없습니다.',
            details: { catalogId: 'missing' },
          },
          { status: 404 },
        ),
      ),
      http.get(`${API_BASE_URL}/api/v1/malformed`, () =>
        HttpResponse.json({ result: 'unexpected' }, { status: 200 }),
      ),
    );

    await expect(
      httpRequest({
        method: 'GET',
        url: '/api/v1/failure',
        authMode: 'NONE',
        attemptToken: 'raw-secret-that-must-not-be-logged',
      }),
    ).rejects.toEqual(
      expect.objectContaining({
        status: 404,
        code: 'CATALOG_NOT_FOUND',
        details: { catalogId: 'missing' },
      }),
    );

    await expect(
      httpRequest({ method: 'GET', url: '/api/v1/malformed', authMode: 'NONE' }),
    ).rejects.toMatchObject({ code: 'API_RESPONSE_INVALID' });

    expect(consoleError).not.toHaveBeenCalled();
    expect(consoleLog).not.toHaveBeenCalled();
    expect(consoleWarn).not.toHaveBeenCalled();
    expect(consoleInfo).not.toHaveBeenCalled();
    expect(consoleDebug).not.toHaveBeenCalled();
    expect(consoleTrace).not.toHaveBeenCalled();
  });
});

describe('idempotency keys', () => {
  function maximumRandomOperationIdentity(): string {
    const uniqueSuffixes: string[] = [];
    for (let codePoint = 0x100; uniqueSuffixes.length < 10_000; codePoint += 1) {
      const suffix = String.fromCharCode(codePoint);
      if (suffix.trim() === suffix) {
        uniqueSuffixes.push(suffix);
      }
    }

    const rounds = Array.from({ length: 10_000 }, (_, index) => {
      let prefix = '\u0001'.repeat(79);
      if (index < 5_778) {
        prefix = `a${prefix.slice(1)}`;
      } else if (index === 5_778) {
        prefix = `${prefix[0]}\n${prefix.slice(2)}`;
      }
      return `${prefix}${uniqueSuffixes[index]}`;
    });
    const request = normalizePrintableRequest({
      type: 'RANDOM',
      examSlug: 'exam-a',
      subjectIds: Array.from({ length: 10_000 }, (_, index) => index + 1),
      years: Array.from({ length: 8_100 }, (_, index) => index + 1_900),
      rounds,
      questionCount: 200,
      answerMode: 'QUESTIONS_ONLY',
      options: {
        showSource: true,
        showPageNumber: true,
        shuffleChoices: false,
        showWorkingSpace: false,
        showUserAnswer: true,
      },
    });

    return printableOperationName(request);
  }

  function derivedMaximumRandomOperationIdentity(): string {
    const escapedNonWhitespaceCharacters = [
      0, 1, 2, 3, 4, 5, 6, 7, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
      24, 25, 26, 27,
    ].map((codePoint) => String.fromCharCode(codePoint));
    const rounds = Array.from({ length: 10_000 }, (_, index) =>
      `${'\u0001'.repeat(77)}` +
      `${escapedNonWhitespaceCharacters[Math.floor(index / (22 * 22))]}` +
      `${escapedNonWhitespaceCharacters[Math.floor(index / 22) % 22]}` +
      `${escapedNonWhitespaceCharacters[index % 22]}`,
    );
    const request = normalizePrintableRequest({
      type: 'RANDOM',
      examSlug: 'a'.repeat(120),
      subjectIds: Array.from(
        { length: 10_000 },
        (_, index) => Number.MAX_SAFE_INTEGER - index,
      ),
      years: Array.from({ length: 8_100 }, (_, index) => index + 1_900),
      rounds,
      questionCount: 200,
      answerMode: 'ANSWER_AND_EXPLANATION',
      options: {
        showSource: false,
        showPageNumber: false,
        shuffleChoices: false,
        showWorkingSpace: false,
        showUserAnswer: false,
      },
    });

    return printableOperationName(request);
  }

  it('prepares the contract-valid 4,840,762-character RANDOM identity without storing it raw', async () => {
    const operation = maximumRandomOperationIdentity();

    expect(operation).toHaveLength(4_840_762);
    await expect(prepareIdempotencyOperation(operation)).resolves.toMatchObject({
      logicalOperationKey: operation,
      storageIdentity: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
    });
  });

  it('uses the Web Crypto SHA-256 known vector for its compact storage identity', async () => {
    await expect(prepareIdempotencyOperation('abc')).resolves.toEqual({
      logicalOperationKey: 'abc',
      storageIdentity:
        'sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    });
  });

  it('documents the derived RANDOM domain maximum including the persisted 120-character exam slug', async () => {
    const operation = derivedMaximumRandomOperationIdentity();

    expect(operation).toHaveLength(
      DERIVED_MAX_RANDOM_IDEMPOTENCY_OPERATION_KEY_LENGTH,
    );
    await expect(prepareIdempotencyOperation(operation)).resolves.toMatchObject({
      logicalOperationKey: operation,
      storageIdentity: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
    });
  });

  it('does not turn the derived domain size into a parser constraint while OpenAPI has no slug maxLength', async () => {
    const operation = 'x'.repeat(
      DERIVED_MAX_RANDOM_IDEMPOTENCY_OPERATION_KEY_LENGTH + 1,
    );

    await expect(prepareIdempotencyOperation(operation)).resolves.toMatchObject({
      logicalOperationKey: operation,
      storageIdentity: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
    });
    expect(window.sessionStorage).toHaveLength(0);
  });

  it('rejects an empty compact operation before hashing or storage', async () => {
    const digest = vi.spyOn(window.crypto.subtle, 'digest');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    await expect(prepareIdempotencyOperation('   ')).rejects.toThrow(
      'Idempotency operation key is invalid',
    );

    expect(digest).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('reuses a prepared UUID and compare-clears only the exact prepared UUID', async () => {
    const firstUuid = '11111111-1111-4111-8111-111111111111';
    const secondUuid = '22222222-2222-4222-8222-222222222222';
    vi.spyOn(window.crypto, 'randomUUID')
      .mockReturnValueOnce(firstUuid)
      .mockReturnValueOnce(secondUuid);
    const prepared = await prepareIdempotencyOperation(
      'printable:create:{"request":"logical-only"}',
    );

    expect(getOrCreatePreparedIdempotencyKey(prepared)).toBe(firstUuid);
    expect(getOrCreatePreparedIdempotencyKey(prepared)).toBe(firstUuid);
    expect(
      clearPreparedIdempotencyKeyIfMatches(
        prepared,
        '33333333-3333-4333-8333-333333333333',
      ),
    ).toBe(false);
    expect(getOrCreatePreparedIdempotencyKey(prepared)).toBe(firstUuid);
    expect(clearPreparedIdempotencyKeyIfMatches(prepared, firstUuid)).toBe(true);
    expect(getOrCreatePreparedIdempotencyKey(prepared)).toBe(secondUuid);
  });

  it('accepts only the immutable object produced by prepare, not a structurally forged copy', async () => {
    const prepared = await prepareIdempotencyOperation(
      'printable:create:{"request":"owned"}',
    );
    const forged = { ...prepared };

    expect(Reflect.set(prepared, 'logicalOperationKey', 'changed')).toBe(false);
    expect(Reflect.set(prepared, 'storageIdentity', 'sha256:changed')).toBe(false);
    expect(() => getOrCreatePreparedIdempotencyKey(forged)).toThrow(
      'Prepared idempotency operation is invalid',
    );
    expect(() =>
      clearPreparedIdempotencyKeyIfMatches(
        forged,
        '11111111-1111-4111-8111-111111111111',
      ),
    ).toThrow('Prepared idempotency operation is invalid');
    expect(window.sessionStorage).toHaveLength(0);
  });

  it('keeps maximum logical identity storage quota-bounded and stores neither body nor token text', async () => {
    const operation = maximumRandomOperationIdentity();
    const prepared = await prepareIdempotencyOperation(operation);
    const tokenText = 'opaque-printable-token-must-not-persist';
    const preparedWithTokenText = await prepareIdempotencyOperation(
      `printable:create:{"guestToken":"${tokenText}"}`,
    );

    expect(() => getOrCreatePreparedIdempotencyKey(prepared)).not.toThrow();
    expect(() =>
      getOrCreatePreparedIdempotencyKey(preparedWithTokenText),
    ).not.toThrow();
    expect(window.sessionStorage).toHaveLength(1);
    const storedKey = window.sessionStorage.key(0);
    const storedValue =
      storedKey === null ? null : window.sessionStorage.getItem(storedKey);
    expect(storedValue?.length).toBeLessThan(256);
    expect(storedValue).toContain(prepared.storageIdentity);
    expect(storedValue).toContain(preparedWithTokenText.storageIdentity);
    expect(storedValue).not.toContain('printable:create:');
    expect(storedValue).not.toContain('exam-a');
    expect(storedValue).not.toContain('guestToken');
    expect(storedValue).not.toContain(tokenText);
    expect(storedValue).not.toContain(operation.slice(-80));
  });

  it('reuses one UUID per operation until it is explicitly cleared', () => {
    const first = getOrCreateIdempotencyKey('attempt:create:catalog-1');
    const second = getOrCreateIdempotencyKey('attempt:create:catalog-1');

    expect(second).toBe(first);
    expect(first).toMatch(/^[0-9a-f-]{36}$/i);

    clearIdempotencyKey('attempt:create:catalog-1');

    expect(getOrCreateIdempotencyKey('attempt:create:catalog-1')).not.toBe(first);
  });

  it('stores a bounded canonical printable identity and clears only its exact UUID', () => {
    const firstUuid = '11111111-1111-4111-8111-111111111111';
    const secondUuid = '22222222-2222-4222-8222-222222222222';
    vi.spyOn(window.crypto, 'randomUUID')
      .mockReturnValueOnce(firstUuid)
      .mockReturnValueOnce(secondUuid);
    const operation = `printable:create:${'x'.repeat(4_096)}`;

    expect(getOrCreateIdempotencyKey(operation)).toBe(firstUuid);
    expect(
      clearIdempotencyKeyIfMatches(
        operation,
        '33333333-3333-4333-8333-333333333333',
      ),
    ).toBe(false);
    expect(getOrCreateIdempotencyKey(operation)).toBe(firstUuid);
    expect(clearIdempotencyKeyIfMatches(operation, firstUuid)).toBe(true);
    expect(getOrCreateIdempotencyKey(operation)).toBe(secondUuid);
  });

  it('rejects an operation identity beyond the bounded canonical request limit', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    expect(() =>
      getOrCreateIdempotencyKey(
        'x'.repeat(MAX_IDEMPOTENCY_OPERATION_KEY_LENGTH + 1),
      ),
    ).toThrow('Idempotency operation key is invalid');
    expect(setItem).not.toHaveBeenCalled();
  });
});
