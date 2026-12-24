import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.PORT ?? 4740);

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.mjs',
  outputDir: 'test-results',
  fullyParallel: true,
  timeout: 90_000,
  reporter: 'line',
  use: { baseURL: `http://127.0.0.1:${port}/align-agent/` },
  projects: ['Desktop Chrome', 'Desktop Firefox', 'Desktop Safari'].map((name) => ({
    name: { 'Desktop Chrome': 'chromium', 'Desktop Firefox': 'firefox', 'Desktop Safari': 'webkit' }[name],
    use: devices[name],
  })),
  webServer: {
    command: 'python3 build.py && node serve.mjs',
    env: { PORT: String(port) },
    url: `http://127.0.0.1:${port}/align-agent/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
