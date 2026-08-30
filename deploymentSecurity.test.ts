// @vitest-environment node

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type VercelHeader = { key: string; value: string };
type VercelConfig = {
  rewrites?: Array<{ source: string; destination: string }>;
  headers?: Array<{ source: string; headers: VercelHeader[] }>;
};

type PlaywrightConfigShape = {
  testDir?: string;
  fullyParallel?: boolean;
  retries?: number;
  workers?: number;
  outputDir?: string;
  reporter?: unknown;
  use?: { baseURL?: string; screenshot?: string; trace?: string };
  projects?: Array<{ name?: string; use?: { defaultBrowserType?: string } }>;
  webServer?:
    | {
        command?: string;
        url?: string;
        reuseExistingServer?: boolean;
      }
    | Array<unknown>;
};

const ROOT = process.cwd();
const PLAYWRIGHT_CONFIG_PATH = resolve(ROOT, 'playwright.config.ts');
const VERCEL_CONFIG_PATH = resolve(ROOT, 'vercel.json');
const GITIGNORE_PATH = resolve(ROOT, '.gitignore');

const EXPECTED_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:; connect-src 'self' https://mirror-view.platformholder.site https://auth.platformholder.site; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self' https://auth.platformholder.site; frame-ancestors 'none'";

const EXPECTED_HEADERS = new Map([
  ['content-security-policy', EXPECTED_CSP],
  ['referrer-policy', 'strict-origin-when-cross-origin'],
  ['x-content-type-options', 'nosniff'],
  ['permissions-policy', 'camera=(), microphone=(), geolocation=()'],
]);

function readVercelConfig(): VercelConfig {
  return JSON.parse(readFileSync(VERCEL_CONFIG_PATH, 'utf8')) as VercelConfig;
}

function validateDeploymentConfig(config: VercelConfig): string[] {
  const errors: string[] = [];
  if (
    JSON.stringify(config.rewrites) !==
    JSON.stringify([{ source: '/(.*)', destination: '/index.html' }])
  ) {
    errors.push('SPA rewrite must remain exact');
  }

  if (config.headers?.length !== 1 || config.headers[0]?.source !== '/(.*)') {
    errors.push('one global production header rule is required');
    return errors;
  }

  const normalized = new Map<string, string>();
  for (const header of config.headers[0].headers) {
    const key = header.key.toLowerCase();
    if (normalized.has(key)) errors.push(`duplicate header: ${key}`);
    normalized.set(key, header.value);
  }
  if (normalized.size !== EXPECTED_HEADERS.size) errors.push('exactly four headers are required');
  for (const [key, value] of EXPECTED_HEADERS) {
    if (normalized.get(key) !== value) errors.push(`header is missing or relaxed: ${key}`);
  }

  const csp = normalized.get('content-security-policy') ?? '';
  if (csp.includes("'unsafe-inline'") || csp.includes("'unsafe-eval'")) {
    errors.push('unsafe CSP execution source');
  }
  for (const directive of [
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://auth.platformholder.site",
    "frame-ancestors 'none'",
  ]) {
    if (!csp.split(';').map((part) => part.trim()).includes(directive)) {
      errors.push(`required CSP directive is missing: ${directive}`);
    }
  }
  return errors;
}

function cloneConfig(config: VercelConfig): VercelConfig {
  return structuredClone(config);
}

function secureDeploymentFixture(): VercelConfig {
  return {
    rewrites: [{ source: '/(.*)', destination: '/index.html' }],
    headers: [
      {
        source: '/(.*)',
        headers: Array.from(EXPECTED_HEADERS, ([key, value]) => ({ key, value })),
      },
    ],
  };
}

describe('production deployment security contract', () => {
  it('keeps the SPA rewrite and exact fail-closed production headers', () => {
    expect(validateDeploymentConfig(readVercelConfig())).toEqual([]);
  });

  it.each([
    [
      'a duplicate header',
      (config: VercelConfig) => {
        config.headers![0]!.headers.push({
          key: 'content-security-policy',
          value: EXPECTED_CSP,
        });
      },
    ],
    [
      'a missing header',
      (config: VercelConfig) => {
        config.headers![0]!.headers = config.headers![0]!.headers.filter(
          (header) => header.key.toLowerCase() !== 'referrer-policy',
        );
      },
    ],
    [
      'a relaxed script policy',
      (config: VercelConfig) => {
        const csp = config.headers![0]!.headers.find(
          (header) => header.key.toLowerCase() === 'content-security-policy',
        )!;
        csp.value = csp.value.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
      },
    ],
    [
      'a removed frame ancestor boundary',
      (config: VercelConfig) => {
        const csp = config.headers![0]!.headers.find(
          (header) => header.key.toLowerCase() === 'content-security-policy',
        )!;
        csp.value = csp.value.replace("; frame-ancestors 'none'", '');
      },
    ],
    [
      'a broken SPA rewrite',
      (config: VercelConfig) => {
        config.rewrites = [];
      },
    ],
  ])('rejects %s rather than accepting a deployment relaxation', (_name, mutate) => {
    const config = cloneConfig(secureDeploymentFixture());
    mutate(config);
    expect(validateDeploymentConfig(config)).not.toEqual([]);
  });
});

describe('Playwright harness contract', () => {
  it('exists before E2E discovery can scan Vitest files', () => {
    expect(existsSync(PLAYWRIGHT_CONFIG_PATH)).toBe(true);
  });

  it('uses a deterministic Chromium-only same-origin Vite harness', async () => {
    expect(existsSync(PLAYWRIGHT_CONFIG_PATH)).toBe(true);
    if (!existsSync(PLAYWRIGHT_CONFIG_PATH)) return;

    const configModulePath = './playwright.config.ts';
    const module = (await import(/* @vite-ignore */ configModulePath)) as {
      createPlaywrightConfig: (ci: boolean) => PlaywrightConfigShape;
    };
    const local = module.createPlaywrightConfig(false);
    const ci = module.createPlaywrightConfig(true);

    expect(local.testDir).toBe('./tests/e2e');
    expect(local.fullyParallel).toBe(false);
    expect(local.retries).toBe(0);
    expect(local.workers).toBe(1);
    expect(ci.retries).toBe(2);
    expect(ci.workers).toBe(1);
    expect(local.outputDir).toBe('test-results');
    expect(local.reporter).toEqual([
      ['list'],
      ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ]);
    expect(ci.reporter).toEqual([
      ['blob', { outputDir: 'blob-report' }],
      ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ]);
    expect(local.use).toMatchObject({
      baseURL: 'http://127.0.0.1:4173',
      screenshot: 'only-on-failure',
      trace: 'on-first-retry',
    });
    expect(local.projects).toHaveLength(1);
    expect(local.projects?.[0]).toMatchObject({
      name: 'chromium',
      use: { defaultBrowserType: 'chromium' },
    });

    expect(Array.isArray(local.webServer)).toBe(false);
    const localServer = local.webServer as Exclude<PlaywrightConfigShape['webServer'], unknown[]>;
    const ciServer = ci.webServer as Exclude<PlaywrightConfigShape['webServer'], unknown[]>;
    expect(localServer).toEqual({
      command:
        'VITE_API_BASE_URL=http://127.0.0.1:4173 VITE_AUTH_BASE_URL=http://127.0.0.1:4173 npm run dev -- --host 127.0.0.1 --port 4173',
      url: 'http://127.0.0.1:4173/cbt',
      reuseExistingServer: true,
    });
    expect(ciServer?.reuseExistingServer).toBe(false);
  });

  it('keeps browser artifacts out of Git and treats Vite dev as a harness, not header proof', () => {
    const ignored = readFileSync(GITIGNORE_PATH, 'utf8').split(/\r?\n/);
    expect(ignored).toEqual(
      expect.arrayContaining(['test-results/', 'playwright-report/', 'blob-report/']),
    );

    const playwrightSource = existsSync(PLAYWRIGHT_CONFIG_PATH)
      ? readFileSync(PLAYWRIGHT_CONFIG_PATH, 'utf8')
      : '';
    expect(playwrightSource).toContain('npm run dev');
    expect(playwrightSource).not.toContain('Content-Security-Policy');
    expect(validateDeploymentConfig(readVercelConfig())).toEqual([]);
  });
});
