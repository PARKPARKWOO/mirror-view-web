import { describe, expect, it } from 'vitest';

import { formatRemainingTime, remainingMilliseconds } from './deadline';

describe('server deadline math', () => {
  it('uses the server deadline minus the supplied current time', () => {
    expect(
      remainingMilliseconds(
        '2026-08-01T00:01:00Z',
        new Date('2026-08-01T00:00:30Z'),
      ),
    ).toBe(30_000);
  });

  it('clamps elapsed and invalid deadlines at zero', () => {
    expect(
      remainingMilliseconds(
        '2026-08-01T00:00:00Z',
        new Date('2026-08-01T00:00:01Z'),
      ),
    ).toBe(0);
    expect(remainingMilliseconds('not-a-deadline', new Date())).toBe(0);
    expect(remainingMilliseconds('2026-08-01T00:00:00Z', new Date('invalid'))).toBe(0);
  });

  it('formats a stable hours, minutes and seconds timer label', () => {
    expect(formatRemainingTime(3_661_999)).toBe('01:01:01');
    expect(formatRemainingTime(0)).toBe('00:00:00');
  });
});
