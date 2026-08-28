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
    const headers = projectWebRequestHeaders('guestAttemptSaveCheckSubmit', {
      'X-XSRF-TOKEN': 'csrf-value',
      'X-CBT-Attempt-Token': 'attempt-token',
    });

    expect(headers).toEqual({
      'X-XSRF-TOKEN': 'csrf-value',
      'X-CBT-Attempt-Token': 'attempt-token',
    });
    expect(headers).not.toHaveProperty('X-CBT-Installation-Id');
  });
});
