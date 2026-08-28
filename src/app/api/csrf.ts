import { platformAuthContract } from '../config/platformAuthContract';

export function readCsrfToken(): string | undefined {
  if (typeof document === 'undefined') {
    return undefined;
  }

  const cookiePrefix = `${platformAuthContract.csrfCookieName}=`;
  const encodedValue = document.cookie
    .split(';')
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(cookiePrefix))
    ?.slice(cookiePrefix.length);

  if (!encodedValue) {
    return undefined;
  }

  try {
    return decodeURIComponent(encodedValue);
  } catch {
    return undefined;
  }
}
