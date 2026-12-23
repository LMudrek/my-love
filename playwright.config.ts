import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/e2e',
  // Serial (AD-012): estado compartilhado do Worker local entre
  // testes e rate limit por IP do harness pedem um worker só.
  workers: 1,
  // Worker local responde na hora, mas o polling de sync (15 s com
  // backoff) ainda governa um cenário entre contextos: expect de
  // 15 s segue, sem custo de quota.
  expect: { timeout: 15_000 },
  use: {
    headless: true,
    // localhost:4200: front servido pelo serve.mjs com proxy
    // same-origin para o Worker local (build:e2e aponta workerUrl
    // para cá) e origem liberada na allowlist CORS do Worker.
    baseURL: 'http://localhost:4200',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node test/e2e/serve.mjs',
    url: 'http://localhost:4200',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
