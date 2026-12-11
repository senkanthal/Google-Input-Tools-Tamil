import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  use: { baseURL: 'http://127.0.0.1:3799', browserName: 'chromium' },
  webServer: {
    command: 'bun run start --port 3799',
    url: 'http://127.0.0.1:3799',
    reuseExistingServer: !process.env.CI,
    env: { NEXT_TELEMETRY_DISABLED: '1' },
  },
});
