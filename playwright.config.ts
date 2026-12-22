import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  // One shared Kodi instance → strictly sequential.
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  globalSetup: './tests/e2e/global-setup.ts',
  globalTeardown: './tests/e2e/global-teardown.ts',
  use: {
    baseURL: 'http://localhost:4173',
    locale: 'de-DE',
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
  },
  projects: [
    // Smallest supported phone width (375 px).
    {
      name: 'iphone',
      testIgnore: ['desktop.spec.ts'],
      use: { ...devices['iPhone SE'], locale: 'de-DE' },
    },
    {
      name: 'ipad',
      // Only the specs that check layout, because the other flows do not depend on screen size.
      testMatch: ['browse.spec.ts', 'playback.spec.ts'],
      use: { ...devices['iPad (gen 7)'], locale: 'de-DE' },
    },
    {
      name: 'desktop',
      testMatch: ['desktop.spec.ts'],
      use: {
        ...devices['Desktop Safari'],
        viewport: { width: 1440, height: 900 },
        locale: 'de-DE',
      },
    },
  ],
  webServer: {
    // Serves the dist/ that the test:e2e scripts build first.
    // npm, because the Playwright container of scripts/e2e-docker.sh has no pnpm.
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
