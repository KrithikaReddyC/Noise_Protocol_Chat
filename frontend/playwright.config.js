import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = process.env.NOISE_E2E_PORT || '5012';
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  expect: { timeout: 8000 },
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  outputDir: `../.local/e2e/results-${port}`,
  reporter: [['list'], ['html', { outputFolder: `../.local/e2e/report-${port}`, open: 'never' }]],
  use: {
    baseURL,
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
    },
  ],
  webServer: {
    command: `${process.env.NOISE_E2E_PYTHON || '../.venv/bin/python'} tests/e2e_server.py`,
    cwd: root,
    env: { NOISE_SKIP_GLOBAL_APP: '1', NOISE_E2E_PORT: port },
    url: baseURL + '/health',
    timeout: 120000,
    reuseExistingServer: false,
  },
});
