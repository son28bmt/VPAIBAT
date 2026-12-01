import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: /.*\.e2e\.ts/,
  timeout: 30_000,
  use: { baseURL: 'http://127.0.0.1:3001', headless: true, launchOptions: { channel: 'msedge' } },
  webServer: {
    command: 'npm run build && npm run start',
    url: 'http://127.0.0.1:3001/api/health',
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'e2e-private-pass',
      AUTH_SECRET: 'e2e-secret',
      DATA_FILE: 'data/e2e-state.json',
      NODE_ENV: 'production',
    },
  },
});
