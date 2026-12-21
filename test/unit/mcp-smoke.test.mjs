// Smoke MCP de produção (test/synthetic/check-mcp.mjs) provado sem
// rede externa: contra o Worker local real ele passa inteiro; contra
// alvo morto ele reprova com problema nomeado (o alerta do sintético
// não pode ser verde silencioso). Em produção quem roda é o
// synthetic.yml, pós-deploy e a cada 6 h.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runMcpSmoke } from '../synthetic/check-mcp.mjs';
import { startLocalWorker } from '../support/local-worker.ts';

let worker;

before(async () => {
  worker = await startLocalWorker();
});

after(async () => {
  await worker.close();
});

describe('smoke MCP', () => {
  it('passa inteiro contra o Worker local (central descartável)', async () => {
    const problems = await runMcpSmoke({ baseUrl: worker.url, attempts: 1, intervalMs: 0 });
    assert.deepEqual(problems, []);
  });

  it('alvo sem as 9 tools reprova nomeando o problema', async () => {
    const problems = await runMcpSmoke({
      baseUrl: 'http://127.0.0.1:1',
      attempts: 1,
      intervalMs: 0,
    });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /tools\/list/);
  });
});
