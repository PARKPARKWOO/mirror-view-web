const DEFAULT_API_BASE_URL = 'http://localhost:10000';
const DEFAULT_AUTH_BASE_URL = 'http://localhost:8081';

function normalizeBaseUrl(value: string | undefined, fallback: string): string {
  const candidate = value?.trim() || fallback;

  try {
    const url = new URL(candidate);

    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.username !== '' ||
      url.password !== '' ||
      url.pathname !== '/' ||
      url.search !== '' ||
      url.hash !== ''
    ) {
      return fallback;
    }

    return url.origin;
  } catch {
    return fallback;
  }
}

function normalizeGatewayBaseUrl(value: string | undefined): string {
  const normalized = normalizeBaseUrl(value, DEFAULT_API_BASE_URL);

  return new URL(normalized).port === '8080' ? DEFAULT_API_BASE_URL : normalized;
}

export const env = Object.freeze({
  apiBaseUrl: normalizeGatewayBaseUrl(import.meta.env.VITE_API_BASE_URL),
  authBaseUrl: normalizeBaseUrl(import.meta.env.VITE_AUTH_BASE_URL, DEFAULT_AUTH_BASE_URL),
  careerEnabled: import.meta.env.VITE_CAREER_ENABLED === 'true',
});
