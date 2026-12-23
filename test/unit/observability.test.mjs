// Observability (REQ-OBS-01..08): log sem segredo, correlation id,
// métrica, telemetria sanitizada, alerta do sintético em falha
// simulada e cálculo de SLI. Módulos TS puros importados direto
// (type stripping do Node 24) — sem compilar o Worker inteiro.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLogEvent,
  buildMetricDataPoint,
  classifyOutcome,
  correlationIdFrom,
  newRequestContext,
  routeLabel,
  sanitizeClientEvent,
} from '../../worker/src/observability.ts';
import {
  appendToBuffer,
  makeClientEvent,
  parseBuffer,
  sanitizeClientMessage,
} from '../../src/app/infrastructure/observability/telemetry-logic.ts';
import { formatApiFailure, runApiCheck } from '../synthetic/check-api.mjs';
import { computeSli, formatReport } from '../../scripts/observability/sli-report.mjs';

const UUID = '123e4567-e89b-12d3-a456-426614174000';

describe('log estruturado do Worker', () => {
  it('só tem chaves da allowlist — nunca token/código/conteúdo/IP', () => {
    const ctx = newRequestContext(UUID, 'sync', 'PUT', 1000);
    ctx.counts = { titles: 2, roles: 1, deleted: 0, payloadBytes: 500 };
    ctx.stagesMs = { auth: 3, d1_read: 10, merge: 1, d1_write: 20 };
    const event = buildLogEvent(ctx, 200, 1100);
    assert.deepEqual(Object.keys(event).sort(), [
      'correlationId',
      'counts',
      'durationMs',
      'event',
      'level',
      'method',
      'outcome',
      'route',
      'stagesMs',
      'status',
      'ts',
    ]);
    const serialized = JSON.stringify(event);
    for (const forbidden of ['token', 'code', 'memberToken', 'title', 'ip', 'person']) {
      assert.ok(!serialized.toLowerCase().includes(`"${forbidden}"`), `vazou ${forbidden}`);
    }
    assert.equal(event.outcome, 'push');
    assert.equal(event.level, 'info');
    assert.equal(event.durationMs, 100);
  });

  it('nível por status: 5xx error, 4xx warn', () => {
    const ctx = newRequestContext(UUID, 'sync', 'GET', 0);
    assert.equal(buildLogEvent(ctx, 500, 10).level, 'error');
    assert.equal(buildLogEvent(ctx, 429, 10).level, 'warn');
    assert.equal(buildLogEvent(ctx, 429, 10).outcome, 'rate_limited');
  });

  it('rota é allowlist — path cru vira other', () => {
    assert.equal(routeLabel('/api/sync'), 'sync');
    assert.equal(routeLabel('/api/segredo-do-casal'), 'other');
  });

  it('outcome de negócio por rota/status', () => {
    assert.equal(classifyOutcome('couple_join', 'POST', 404), 'join_refused');
    assert.equal(classifyOutcome('couple_join', 'POST', 200), 'joined');
    assert.equal(classifyOutcome('couple_create', 'POST', 201), 'created');
    assert.equal(classifyOutcome('sync', 'GET', 401), 'unauthorized');
    assert.equal(classifyOutcome('sync', 'PUT', 413), 'too_large');
    assert.equal(classifyOutcome('health', 'GET', 503), 'health_degraded');
  });
});

describe('correlation id', () => {
  it('UUID do cliente é propagado', () => {
    assert.equal(correlationIdFrom(UUID, () => 'novo'), UUID);
  });
  it('valor inválido é descartado (sem log injection)', () => {
    assert.equal(correlationIdFrom('x"\n{"level":"error"}', () => 'gerado'), 'gerado');
    assert.equal(correlationIdFrom(null, () => 'gerado'), 'gerado');
  });
});

describe('métrica (Analytics Engine)', () => {
  it('data point no schema posicional documentado', () => {
    const ctx = newRequestContext(UUID, 'sync', 'PUT', 1000);
    ctx.counts = { titles: 2, roles: 1, deleted: 3, payloadBytes: 500 };
    const point = buildMetricDataPoint(ctx, 200, 1250);
    assert.deepEqual(point.blobs, ['sync', 'PUT', '2xx', 'push', 'none']);
    assert.deepEqual(point.doubles, [250, 500, 2, 1, 3, 200]);
    assert.deepEqual(point.indexes, ['sync']);
  });
});

describe('telemetria do cliente', () => {
  it('Worker sanitiza evento: tipo allowlist, mensagem truncada 1 linha', () => {
    const event = sanitizeClientEvent({
      type: 'sync_failed',
      message: `falhou\n${'x'.repeat(300)}`,
      correlationId: UUID,
      at: 123,
      token: 'nao-deve-ir',
    });
    assert.equal(event.type, 'sync_failed');
    assert.ok(!event.message.includes('\n'));
    assert.ok(event.message.length <= 200);
    assert.equal(event.correlationId, UUID);
    assert.ok(!('token' in event));
    assert.equal(sanitizeClientEvent({ type: 'inventado', message: 'x' }), null);
  });

  it('front redige Bearer e sequência longa da mensagem', () => {
    const msg = sanitizeClientMessage('erro Bearer abcdefghijklmnopqrstuvwxyz0123456789 fim');
    assert.ok(!msg.includes('abcdefghijklmnopqrstuvwxyz'));
    assert.ok(msg.includes('[redigido]'));
  });

  it('buffer limitado a 50 e parse defensivo', () => {
    let buffer = [];
    for (let i = 0; i < 60; i++) {
      buffer = appendToBuffer(buffer, makeClientEvent('client_error', `e${i}`, i));
    }
    assert.equal(buffer.length, 50);
    assert.equal(buffer[0].message, 'e10');
    assert.deepEqual(parseBuffer('lixo'), []);
    assert.deepEqual(parseBuffer(null), []);
  });
});

describe('sintético de API (alerta em falha simulada)', () => {
  function fakeResponse(status, json, correlationId, extraHeaders = {}) {
    return {
      status,
      headers: {
        get: (name) =>
          name === 'x-correlation-id'
            ? correlationId
            : name === 'etag'
              ? '"v1"'
              : (extraHeaders[name] ?? null),
      },
      json: async () => json,
    };
  }

  it('fluxo feliz não gera problema', async () => {
    const fetchFn = async (url, opts) => {
      const corr = opts.headers['X-Correlation-Id'];
      if (url.endsWith('/api/health')) return fakeResponse(200, { ok: true, d1: 'ok' }, corr);
      if (url.endsWith('/api/couple')) return fakeResponse(201, { code: 'ABCD2345', memberToken: 't1' }, corr);
      if (url.endsWith('/api/couple/join')) return fakeResponse(200, { memberToken: 't2' }, corr);
      if (url.endsWith('/api/mcp-tokens') && opts.method === 'POST') {
        return fakeResponse(201, { id: 'mt1', token: `mcp_${'A'.repeat(43)}` }, corr);
      }
      if (url.includes('/api/mcp-tokens/') && opts.method === 'DELETE') {
        return fakeResponse(204, {}, corr);
      }
      if (opts.method === 'OPTIONS') {
        // Preflight: só a origem do app recebe ACAO ecoado.
        const origin = opts.headers.Origin;
        return fakeResponse(204, {}, corr, {
          'access-control-allow-origin':
            origin === 'https://my-love-4kk.pages.dev' ? origin : null,
        });
      }
      if (url.endsWith('/mcp')) {
        if (opts.headers.Origin) return fakeResponse(403, {}, corr);
        const name = JSON.parse(opts.body).params.name;
        const auth = opts.headers.Authorization ?? '';
        if (!auth.includes('mcp_')) return fakeResponse(401, {}, corr);
        return fakeResponse(
          200,
          { result: { isError: name === 'item_adicionar' } },
          corr,
        );
      }
      if (opts.method === 'PUT') return fakeResponse(200, { titles: [] }, corr);
      return fakeResponse(200, { titles: [{ id: JSON.parse(opts.body ?? '{}').id ?? undefined }] }, corr);
    };
    // O pull precisa devolver o id do push: captura via closure simples.
    let pushedId = null;
    let mcpRevoked = false;
    const fetchFn2 = async (url, opts) => {
      if (url.includes('/api/mcp-tokens/') && opts.method === 'DELETE') mcpRevoked = true;
      if (url.endsWith('/mcp') && mcpRevoked) {
        return fakeResponse(401, {}, opts.headers['X-Correlation-Id']);
      }
      if (opts.method === 'PUT') pushedId = JSON.parse(opts.body).titles[0].id;
      const res = await fetchFn(url, opts);
      if (url.endsWith('/api/sync') && opts.method === 'GET') {
        // Pull condicional: com If-None-Match, 304 sem estado.
        if (opts.headers['If-None-Match']) {
          return fakeResponse(304, {}, opts.headers['X-Correlation-Id']);
        }
        return fakeResponse(200, { titles: [{ id: pushedId }] }, opts.headers['X-Correlation-Id']);
      }
      return res;
    };
    const problems = await runApiCheck({ baseUrl: 'http://worker.test', fetchFn: fetchFn2 });
    assert.deepEqual(problems, []);
  });

  it('health degradado gera problema e alerta com runbook', async () => {
    const fetchFn = async (url, opts) =>
      fakeResponse(503, { ok: false, d1: 'error' }, opts.headers['X-Correlation-Id']);
    const problems = await runApiCheck({ baseUrl: 'http://worker.test', fetchFn });
    assert.equal(problems.length, 1);
    assert.ok(problems[0].includes('health degradado'));
    const alert = formatApiFailure(problems);
    assert.ok(alert.includes('::error::'));
    assert.ok(alert.includes('Runbook'));
  });

  it('correlation id não ecoado é problema', async () => {
    const fetchFn = async () => fakeResponse(200, { ok: true, d1: 'ok' }, 'outro-id');
    const problems = await runApiCheck({ baseUrl: 'http://worker.test', fetchFn });
    assert.ok(problems.some((p) => p.includes('correlation id')));
  });
});

describe('SLI semanal', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const run = (daysAgo, conclusion) => ({
    status: 'completed',
    conclusion,
    created_at: new Date(now - daysAgo * 24 * 3600 * 1000).toISOString(),
  });

  it('100% dentro do budget', () => {
    const result = computeSli([run(1, 'success'), run(2, 'success')], now);
    assert.equal(result.sli, 1);
    assert.equal(result.withinBudget, true);
    assert.ok(formatReport(result).includes('100.00%'));
  });

  it('falha estoura o SLO de 99% em janela pequena', () => {
    const runs = Array.from({ length: 27 }, () => run(1, 'success'));
    runs.push(run(1, 'failure'));
    const result = computeSli(runs, now);
    assert.equal(result.withinBudget, false);
    assert.ok(formatReport(result).includes('FORA do error budget'));
  });

  it('sem runs na janela não é sucesso', () => {
    const result = computeSli([run(30, 'success')], now);
    assert.equal(result.sli, null);
    assert.equal(result.withinBudget, false);
  });
});

describe('rota /mcp na observabilidade (REQ-MCP-34/35)', () => {
  it('routeLabel reconhece /mcp e o log ganha só os rótulos fechados', () => {
    assert.equal(routeLabel('/mcp'), 'mcp');
    const ctx = newRequestContext(UUID, 'mcp', 'POST', 1000);
    ctx.mcpMethod = 'tools/call';
    ctx.mcpTool = 'central_resumo';
    ctx.mcpOutcome = 'ok';
    const event = buildLogEvent(ctx, 200, 1050);
    assert.equal(event.outcome, 'mcp_ok');
    assert.equal(event.mcpMethod, 'tools/call');
    assert.equal(event.mcpTool, 'central_resumo');
    assert.equal(classifyOutcome('mcp', 'POST', 200, 'tool_error'), 'mcp_tool_error');
    assert.equal(classifyOutcome('mcp', 'POST', 401, 'unauthorized'), 'unauthorized');
  });

  it('authKind e scope_denied entram no log/métrica sem segredo (REQ-HARD-30/31)', () => {
    assert.equal(routeLabel('/api/mcp-tokens'), 'mcp_tokens');
    assert.equal(routeLabel('/api/mcp-tokens/algum-id'), 'mcp_tokens');
    assert.equal(classifyOutcome('mcp', 'POST', 200, 'scope_denied'), 'mcp_scope_denied');
    const ctx = newRequestContext(UUID, 'mcp', 'POST', 1000);
    ctx.mcpMethod = 'tools/call';
    ctx.mcpTool = 'item_remover';
    ctx.mcpOutcome = 'scope_denied';
    ctx.authKind = 'mcp';
    const event = buildLogEvent(ctx, 200, 1050);
    assert.equal(event.outcome, 'mcp_scope_denied');
    assert.equal(event.authKind, 'mcp');
    const point = buildMetricDataPoint(ctx, 200, 1050);
    assert.deepEqual(point.blobs, ['mcp', 'POST', '2xx', 'mcp_scope_denied', 'mcp']);
    // authKind fora da lista fechada vira none, nunca ecoa entrada.
    ctx.authKind = 'mcp_segredo';
    assert.equal(buildLogEvent(ctx, 200, 1050).authKind, 'none');
    assert.equal(buildMetricDataPoint(ctx, 200, 1050).blobs[4], 'none');
  });
});
