export function remainingMilliseconds(
  deadlineAt: string,
  now: Date = new Date(),
): number {
  const deadlineMillis = Date.parse(deadlineAt);
  const nowMillis = now.getTime();

  if (!Number.isFinite(deadlineMillis) || !Number.isFinite(nowMillis)) {
    return 0;
  }

  return Math.max(0, deadlineMillis - nowMillis);
}

export function formatRemainingTime(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1_000));
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;

  return [hours, minutes, seconds]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}
