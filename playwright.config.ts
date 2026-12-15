import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: 'http://localhost:4173/',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    ...devices['iPhone 13'],
    browserName: 'chromium',
    // Browsers come from PLAYWRIGHT_BROWSERS_PATH (CI: npx playwright install chromium)
  },
  webServer: { command: 'npm run preview', port: 4173, reuseExistingServer: !process.env.CI },
});
