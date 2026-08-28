export const LOGIN_RETURN_STORAGE_KEY = 'mirror-view.auth.return-to.v1';
const DEFAULT_RETURN_PATH = '/cbt';
const RETURN_PATH_BASE = 'https://mirror-view.invalid';

function isSafeInternalPath(value: string): boolean {
  return (
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\') &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

export function sanitizeInternalReturnPath(value: unknown): string {
  if (typeof value !== 'string' || !isSafeInternalPath(value)) {
    return DEFAULT_RETURN_PATH;
  }

  try {
    const parsed = new URL(value, RETURN_PATH_BASE);
    const normalizedPath = `${parsed.pathname}${parsed.search}${parsed.hash}`;

    if (parsed.origin !== RETURN_PATH_BASE || !isSafeInternalPath(normalizedPath)) {
      return DEFAULT_RETURN_PATH;
    }

    return normalizedPath;
  } catch {
    return DEFAULT_RETURN_PATH;
  }
}

function loadReturnPath(): string {
  try {
    return sanitizeInternalReturnPath(window.sessionStorage.getItem(LOGIN_RETURN_STORAGE_KEY));
  } catch {
    return DEFAULT_RETURN_PATH;
  }
}

export const loginReturnStore = {
  save(returnTo: unknown): void {
    window.sessionStorage.setItem(
      LOGIN_RETURN_STORAGE_KEY,
      sanitizeInternalReturnPath(returnTo),
    );
  },
  load(): string {
    return loadReturnPath();
  },
  consume(): string {
    const returnTo = loadReturnPath();
    window.sessionStorage.removeItem(LOGIN_RETURN_STORAGE_KEY);
    return returnTo;
  },
};
