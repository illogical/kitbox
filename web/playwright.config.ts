import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  use: { baseURL: 'http://127.0.0.1:15173', trace: 'off' },
  projects: [ { name: 'chromium', use: { browserName: 'chromium' } }, { name: 'firefox', use: { browserName: 'firefox' } }, { name: 'webkit', use: { browserName: 'webkit' } } ],
  webServer: { command: 'pnpm dev', url: 'http://127.0.0.1:15173/api/chats', env: { KITBOX_WEB_PORT: '15407', KITBOX_CLIENT_PORT: '15173' }, reuseExistingServer: false },
  workers: 1,
});
