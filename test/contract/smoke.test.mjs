// Placeholder do harness de testes de contrato (node:test + fetch do Node).
// Bate no Worker publicado e confere o contrato público mínimo: /api/health.
// Não usa token da Cloudflare nem toca no D1 — só lê o endpoint público.
// Os testes de contrato de verdade (sync, auth, etc.) entram aqui depois.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const WORKER_URL =
  process.env.WORKER_URL ?? 'https://central-do-casal-api.leoonardomudrek.workers.dev';

describe('smoke do harness de contrato', () => {
  it('GET /api/health responde {"ok":true}', async () => {
    const res = await fetch(`${WORKER_URL}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { ok: true });
  });
});
