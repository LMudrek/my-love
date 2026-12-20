import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/e2e',
  // Serial (AD-012): evita estourar o rate limit da TVMaze e disputar o
  // Worker live entre testes.
  workers: 1,
  // A suíte fala com o Worker live: propagação entre contextos às
  // vezes passa dos 5 s padrão (falhas flaky diferentes a cada run).
  expect: { timeout: 15_000 },
  use: {
    headless: true,
    // localhost:4200 é a origem de dev já liberada na allowlist CORS do
    // Worker (worker/src/cors.ts) — 127.0.0.1:4173 era bloqueado e a
    // central falhava com "Sem conexão" no 1º run real do CI.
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
