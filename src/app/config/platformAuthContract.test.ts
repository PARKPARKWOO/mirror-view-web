import { describe, expect, it } from 'vitest';

import {
  platformAuthContract,
  projectWebRequestHeaders,
  webOperationHeaders,
} from './platformAuthContract';

describe('platformAuthContract', () => {
  it('freezes the exact browser origins and CSRF cookie/header names', () => {
    expect(platformAuthContract.csrfCookieName).toBe('XSRF-TOKEN');
    expect(platformAuthContract.csrfHeaderName).toBe('X-XSRF-TOKEN');
    expect(platformAuthContract.allowedWebOrigins).toEqual([
      'https://mirror-view.platformholder.site',
      'http://localhost:5173',
      'http://127.0.0.1:4173',
    ]);
  });

  it('projects the Web operation-header matrix without anonymous-mobile columns', () => {
    expect(webOperationHeaders).toEqual({
      publicCatalogRead: {
        methods: ['GET'],
        paths: [
          '/api/v1/cbt/exams',
          '/api/v1/cbt/exams/{examSlug}',
          '/api/v1/cbt/exams/{examSlug}/papers',
          '/api/v1/cbt/papers/{paperId}',
        ],
        required: [],
        optional: [],
        webRequired: [],
      },
      publicQuestionPreviewRead: {
        methods: ['GET'],
        paths: ['/api/v1/cbt/questions'],
        auth: 'NONE',
        client: 'WEB_ONLY',
        required: [],
        optional: [],
        webRequired: [],
      },
      publicAssetRead: {
        methods: ['GET'],
        paths: ['/api/v1/cbt/assets/{assetId}'],
        auth: 'NONE',
        required: [],
        optional: [],
        webRequired: [],
      },
      attemptCreate: {
        methods: ['POST'],
        paths: ['/api/v1/cbt/attempts'],
        auth: 'OPTIONAL',
        required: ['Idempotency-Key'],
        optional: [],
        webRequired: ['X-XSRF-TOKEN'],
      },
      guestAttemptRead: {
        methods: ['GET'],
        paths: ['/api/v1/cbt/attempts/{id}', '/api/v1/cbt/attempts/{id}/result'],
        auth: 'OPTIONAL',
        required: [],
        optional: [],
        requiredWhenGuest: ['X-CBT-Attempt-Token'],
        webRequired: [],
      },
      guestAttemptSaveCheckSubmit: {
        methods: ['PUT', 'POST'],
        paths: [
          '/api/v1/cbt/attempts/{id}/answers/{attemptQuestionId}',
          '/api/v1/cbt/attempts/{id}/answers/{attemptQuestionId}/check',
          '/api/v1/cbt/attempts/{id}/submit',
        ],
        auth: 'OPTIONAL',
        required: [],
        optional: [],
        requiredWhenGuest: ['X-CBT-Attempt-Token'],
        webRequired: ['X-XSRF-TOKEN'],
      },
      attemptClaim: {
        methods: ['POST'],
        paths: ['/api/v1/cbt/attempts/{id}/claim'],
        auth: 'REQUIRED',
        required: ['Idempotency-Key'],
        optional: ['X-CBT-Attempt-Token'],
        webRequired: ['X-XSRF-TOKEN'],
      },
      userRead: {
        methods: ['GET'],
        paths: ['/api/v1/cbt/me/attempts', '/api/v1/cbt/me/wrong-answers'],
        auth: 'REQUIRED',
        required: [],
        optional: [],
        webRequired: [],
      },
      wrongAnswerResolve: {
        methods: ['POST'],
        paths: ['/api/v1/cbt/me/wrong-answers/{questionId}/resolve'],
        auth: 'REQUIRED',
        required: [],
        optional: [],
        webRequired: ['X-XSRF-TOKEN'],
      },
      wrongAnswerRetry: {
        methods: ['POST'],
        paths: ['/api/v1/cbt/me/wrong-answers/retry-attempt'],
        auth: 'REQUIRED',
        required: ['Idempotency-Key'],
        optional: [],
        webRequired: ['X-XSRF-TOKEN'],
      },
      publicPrintableCreate: {
        methods: ['POST'],
        paths: ['/api/v1/cbt/printable-sets'],
        auth: 'OPTIONAL',
        client: 'WEB_ONLY',
        required: ['Idempotency-Key'],
        optional: [],
        webRequired: ['X-XSRF-TOKEN'],
      },
      wrongPrintableCreate: {
        methods: ['POST'],
        paths: ['/api/v1/cbt/me/wrong-answers/printable-set'],
        auth: 'REQUIRED',
        client: 'WEB_ONLY',
        required: ['Idempotency-Key'],
        optional: [],
        webRequired: ['X-XSRF-TOKEN'],
      },
      guestPrintableRead: {
        methods: ['GET'],
        paths: ['/api/v1/cbt/printable-sets/{id}', '/api/v1/cbt/printable-sets/{id}/preview'],
        auth: 'OPTIONAL',
        client: 'WEB_ONLY',
        required: [],
        optional: [],
        requiredWhenGuest: ['X-CBT-Printable-Token'],
        webRequired: [],
      },
    });
    expect(webOperationHeaders.attemptCreate).toMatchObject({
      methods: ['POST'],
      paths: ['/api/v1/cbt/attempts'],
      required: ['Idempotency-Key'],
      optional: [],
      webRequired: ['X-XSRF-TOKEN'],
    });
    expect(webOperationHeaders.attemptCreate).not.toHaveProperty('anonymousMobileRequired');
    expect(webOperationHeaders.attemptCreate.required).not.toContain('X-CBT-Attempt-Token');
    expect(webOperationHeaders.attemptClaim.optional).toContain('X-CBT-Attempt-Token');
  });

  it('requires the CSRF header for every unsafe Web operation', () => {
    const unsafeOperations = Object.values(webOperationHeaders).filter((operation) =>
      operation.methods.some((method) => method !== 'GET'),
    );

    expect(unsafeOperations).not.toHaveLength(0);
    for (const operation of unsafeOperations) {
      expect(operation.webRequired).toContain('X-XSRF-TOKEN');
    }
  });

  it('never emits an installation identifier from the Web request projection', () => {
    const candidateHeaders = {
      'X-XSRF-TOKEN': 'csrf-value',
      'X-CBT-Attempt-Token': 'attempt-token',
      'X-CBT-Installation-Id': 'must-not-be-forwarded',
    };
    const headers = projectWebRequestHeaders('guestAttemptSaveCheckSubmit', candidateHeaders);

    expect(headers).toEqual({
      'X-XSRF-TOKEN': 'csrf-value',
      'X-CBT-Attempt-Token': 'attempt-token',
    });
    expect(headers).not.toHaveProperty('X-CBT-Installation-Id');
  });
});
