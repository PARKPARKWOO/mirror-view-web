import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CbtRouteIdError } from '../api/cbtId';
import { guestSecretStore } from './guestSecretStore';
import { pendingClaimStore } from './pendingClaimStore';

const ATTEMPT_KEY = 'mirror-view.cbt.attempt-secrets.v1';
const PRINTABLE_KEY = 'mirror-view.cbt.printable-secrets.v1';

beforeEach(() => {
  window.sessionStorage.clear();
});

describe('guestSecretStore', () => {
  it('stores separate opaque secrets per attempt without decoding HMAC output', () => {
    guestSecretStore.putAttempt(41, 'v1.X_-opaque==', '2026-08-02T00:00:00Z');
    guestSecretStore.putAttempt(42, 'other/token+value=', '2026-08-02T00:00:00Z');

    expect(guestSecretStore.getAttempt(41)?.token).toBe('v1.X_-opaque==');
    expect(guestSecretStore.getAttempt(42)?.token).toBe('other/token+value=');
  });

  it('keeps attempt and printable secrets in different maps', () => {
    guestSecretStore.putAttempt(41, 'attempt-secret', '2026-08-02T00:00:00Z');
    guestSecretStore.putPrintable(41, 'print-secret', '2026-08-02T00:00:00Z');

    expect(guestSecretStore.getAttempt(41)?.token).toBe('attempt-secret');
    expect(guestSecretStore.getPrintable(41)?.token).toBe('print-secret');
    expect(window.sessionStorage.getItem(ATTEMPT_KEY)).not.toContain('print-secret');
    expect(window.sessionStorage.getItem(PRINTABLE_KEY)).not.toContain('attempt-secret');
  });

  it('compare-removes only the exact printable secret snapshot', () => {
    const first = {
      token: 'first-print-secret',
      expiresAt: '2026-08-02T00:00:00Z',
    };
    const newer = {
      token: 'newer-print-secret',
      expiresAt: '2026-08-03T00:00:00Z',
    };
    guestSecretStore.putPrintable(41, first.token, first.expiresAt);
    guestSecretStore.putPrintable(41, newer.token, newer.expiresAt);

    expect(guestSecretStore.removePrintableIfMatches(41, first)).toBe(false);
    expect(guestSecretStore.getPrintable(41)).toEqual(newer);
    expect(guestSecretStore.removePrintableIfMatches(41, newer)).toBe(true);
    expect(guestSecretStore.getPrintable(41)).toBeNull();
  });

  it.each([
    '2026-08-12T00:00:00Z',
    '2024-02-29T23:59:59.1Z',
    '2000-02-29T23:59:59.123456789Z',
  ])('accepts the canonical UTC instant %s without changing it', (expiresAt) => {
    guestSecretStore.putAttempt(41, 'attempt-secret', expiresAt);

    expect(guestSecretStore.getAttempt(41)?.expiresAt).toBe(expiresAt);
  });

  it.each([
    '0',
    '2026-00-01T00:00:00Z',
    '2026-13-01T00:00:00Z',
    '2026-01-00T00:00:00Z',
    '2026-04-31T00:00:00Z',
    '2026-02-29T00:00:00Z',
    '1900-02-29T00:00:00Z',
    '2026-01-01T24:00:00Z',
    '2026-01-01T00:60:00Z',
    '2026-01-01T00:00:60Z',
    '2026-01-01T00:00:00.Z',
    '2026-01-01T00:00:00.1234567890Z',
    '2026-01-01T00:00:00+00:00',
  ])('rejects the non-canonical or impossible expiry %s before storage', (expiresAt) => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    expect(() => guestSecretStore.putAttempt(41, 'attempt-secret', expiresAt)).toThrow(
      'Guest secret is invalid',
    );
    expect(setItem).not.toHaveBeenCalled();
  });

  it('removes one resource secret without touching another resource', () => {
    guestSecretStore.putAttempt(41, 'first', '2026-08-02T00:00:00Z');
    guestSecretStore.putAttempt(42, 'second', '2026-08-02T00:00:00Z');

    guestSecretStore.removeAttempt(41);

    expect(guestSecretStore.getAttempt(41)).toBeNull();
    expect(guestSecretStore.getAttempt(42)?.token).toBe('second');
  });

  it('prunes expired and corrupt entries without logging their values', () => {
    const secretLog = vi.spyOn(console, 'log');
    const secretWarn = vi.spyOn(console, 'warn');
    const secretError = vi.spyOn(console, 'error');
    window.sessionStorage.setItem(
      ATTEMPT_KEY,
      JSON.stringify({
        41: { token: 'expired-secret', expiresAt: '2026-08-01T00:00:00Z' },
        42: { token: 'live-secret', expiresAt: '2026-08-03T00:00:00Z' },
        43: { token: 'corrupt-secret', expiresAt: 'not-a-date' },
      }),
    );
    window.sessionStorage.setItem(PRINTABLE_KEY, '{bad-json');

    guestSecretStore.pruneExpired(new Date('2026-08-02T00:00:00Z'));

    expect(guestSecretStore.getAttempt(41)).toBeNull();
    expect(guestSecretStore.getAttempt(42)?.token).toBe('live-secret');
    expect(guestSecretStore.getAttempt(43)).toBeNull();
    expect(window.sessionStorage.getItem(PRINTABLE_KEY)).toBeNull();
    expect(secretLog).not.toHaveBeenCalled();
    expect(secretWarn).not.toHaveBeenCalled();
    expect(secretError).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    'rejects an unsafe resource ID %s before storage access',
    (id) => {
      const getItem = vi.spyOn(Storage.prototype, 'getItem');

      expect(() => guestSecretStore.getAttempt(id)).toThrow(CbtRouteIdError);
      expect(getItem).not.toHaveBeenCalled();
    },
  );
});

describe('pendingClaimStore', () => {
  it('stores only a numeric attempt ID and an internal return route', () => {
    pendingClaimStore.set({ attemptId: 41, returnTo: '/cbt/attempts/41/result?claim=1' });

    expect(pendingClaimStore.get()).toEqual({
      attemptId: 41,
      returnTo: '/cbt/attempts/41/result?claim=1',
    });
    expect(window.sessionStorage.getItem('mirror-view.cbt.pending-claim.v1')).not.toContain(
      'token',
    );
  });

  it('removes a corrupt pending claim without logging its contents', () => {
    const consoleError = vi.spyOn(console, 'error');
    window.sessionStorage.setItem(
      'mirror-view.cbt.pending-claim.v1',
      JSON.stringify({ attemptId: '41', returnTo: 'https://evil.example', token: 'secret' }),
    );

    expect(pendingClaimStore.get()).toBeNull();
    expect(window.sessionStorage.getItem('mirror-view.cbt.pending-claim.v1')).toBeNull();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('rejects an unsafe attempt ID before writing pending state', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    expect(() => pendingClaimStore.set({ attemptId: 0, returnTo: '/cbt' })).toThrow(
      CbtRouteIdError,
    );
    expect(setItem).not.toHaveBeenCalled();
  });

  it.each([
    'https://evil.example/steal',
    '//evil.example/steal',
    '/\\evil.example/steal',
    '/cbt/attempts/41/result\u0000',
    '/login/callback',
    '/cbt/login',
    '/cbt/history',
    '/cbt-evil/steal',
    '/cbt/%2e%2e//evil.example/steal',
    '/cbt/attempts/42/result',
    '/cbt/attempts/41',
    '/cbt/attempts/41/result/extra',
  ])('rejects a non-CBT pending return route %s', (returnTo) => {
    expect(() => pendingClaimStore.set({ attemptId: 41, returnTo })).toThrow(
      'Pending claim return path is invalid',
    );
  });

  it('compare-and-removes only the exact pending claim snapshot', () => {
    const first = { attemptId: 41, returnTo: '/cbt/attempts/41/result?source=first' };
    const newer = { attemptId: 41, returnTo: '/cbt/attempts/41/result?source=newer' };
    pendingClaimStore.set(first);
    pendingClaimStore.set(newer);

    expect(pendingClaimStore.removeIfMatches(first)).toBe(false);
    expect(pendingClaimStore.get()).toEqual(newer);
    expect(pendingClaimStore.removeIfMatches(newer)).toBe(true);
    expect(pendingClaimStore.get()).toBeNull();
  });
});
