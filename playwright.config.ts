import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/e2e',
  // Serial (AD-012): evita estourar o rate limit da TVMaze e disputar o
  // Worker live entre testes.
  workers: 1,
  use: {
    headless: true,
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node test/e2e/serve.mjs',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
