import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:4173';

export function createPlaywrightConfig(ci: boolean): PlaywrightTestConfig {
  return defineConfig({
    testDir: './tests/e2e',
    fullyParallel: false,
    retries: ci ? 2 : 0,
    workers: 1,
    outputDir: 'test-results',
    reporter: ci
      ? [
          ['blob', { outputDir: 'blob-report' }],
          ['html', { outputFolder: 'playwright-report', open: 'never' }],
        ]
      : [
          ['list'],
          ['html', { outputFolder: 'playwright-report', open: 'never' }],
        ],
    use: {
      baseURL: BASE_URL,
      screenshot: 'only-on-failure',
      trace: 'on-first-retry',
    },
    projects: [
      {
        name: 'chromium',
        use: { ...devices['Desktop Chrome'] },
      },
    ],
    webServer: {
      command:
        'VITE_API_BASE_URL=http://127.0.0.1:4173 VITE_AUTH_BASE_URL=http://127.0.0.1:4173 npm run dev -- --host 127.0.0.1 --port 4173',
      url: `${BASE_URL}/cbt`,
      reuseExistingServer: !ci,
    },
  });
}

export default createPlaywrightConfig(Boolean(process.env.CI));
