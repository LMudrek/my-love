// Origin/CORS do /mcp (T5, REQ-MCP-30/31) e log sem segredo
// (REQ-MCP-34/35). A rota em si é provada no contrato local.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { corsHeaders, isMcpOriginAllowed, mcpCorsHeaders } from '../../worker/src/cors.ts';
import {
  buildLogEvent,
  buildMetricDataPoint,
  classifyOutcome,
  mcpMethodLabel,
  mcpToolLabel,
  newRequestContext,
  routeLabel,
} from '../../worker/src/observability.ts';

function reqWithOrigin(origin) {
  return new Request('http://worker.test/mcp', {
    method: 'POST',
    headers: origin ? { Origin: origin } : {},
  });
}

describe('Origin do /mcp', () => {
  it('allowlist atual e localhost em qualquer porta são permitidos', () => {
    assert.equal(isMcpOriginAllowed('https://my-love-4kk.pages.dev'), true);
    assert.equal(isMcpOriginAllowed('http://localhost:4200'), true);
    assert.equal(isMcpOriginAllowed('http://localhost:6274'), true);
    assert.equal(isMcpOriginAllowed('http://127.0.0.1:6274'), true);
    assert.equal(isMcpOriginAllowed('http://localhost'), true);
  });

  it('origem estranha, subdomínio forjado e https localhost são recusados', () => {
    assert.equal(isMcpOriginAllowed('https://site-malicioso.example'), false);
    assert.equal(isMcpOriginAllowed('https://my-love-4kk.pages.dev.evil.example'), false);
    assert.equal(isMcpOriginAllowed('http://localhost.evil.example'), false);
    assert.equal(isMcpOriginAllowed('https://localhost:6274'), false);
    assert.equal(isMcpOriginAllowed('null'), false);
  });

  it('CORS do /mcp espelha só origem permitida, nunca *', () => {
    const allowed = mcpCorsHeaders(reqWithOrigin('http://localhost:6274'));
    assert.equal(allowed['Access-Control-Allow-Origin'], 'http://localhost:6274');
    for (const header of [
      'Authorization',
      'Content-Type',
      'MCP-Protocol-Version',
      'Mcp-Method',
      'Mcp-Name',
      'Mcp-Session-Id',
      'X-Correlation-Id',
    ]) {
      assert.ok(allowed['Access-Control-Allow-Headers'].includes(header), header);
    }
    assert.equal(allowed['Access-Control-Expose-Headers'], 'X-Correlation-Id');
    assert.deepEqual(mcpCorsHeaders(reqWithOrigin('https://evil.example')), {});
    assert.deepEqual(mcpCorsHeaders(reqWithOrigin(null)), {});
  });

  it('preflight das /api/* autoriza DELETE (revogação de token MCP pelo browser)', () => {
    const headers = corsHeaders(reqWithOrigin('https://my-love-4kk.pages.dev'));
    const methods = headers['Access-Control-Allow-Methods'].split(',').map((m) => m.trim());
    assert.ok(methods.includes('DELETE'), headers['Access-Control-Allow-Methods']);
    assert.deepEqual(corsHeaders(reqWithOrigin('https://evil.example')), {});
  });

  it('CORS das /api/* não muda: localhost genérico continua fora', () => {
    assert.deepEqual(corsHeaders(reqWithOrigin('http://localhost:6274')), {});
    assert.equal(
      corsHeaders(reqWithOrigin('https://my-love-4kk.pages.dev'))['Access-Control-Allow-Origin'],
      'https://my-love-4kk.pages.dev',
    );
  });
});

describe('observabilidade do /mcp', () => {
  it('rota vira mcp e rótulos são de listas fechadas', () => {
    assert.equal(routeLabel('/mcp'), 'mcp');
    assert.equal(mcpMethodLabel('tools/call'), 'tools/call');
    assert.equal(mcpMethodLabel('metodo-inventado'), 'other');
    assert.equal(mcpToolLabel('item_remover'), 'item_remover');
    assert.equal(mcpToolLabel('tool-inventada'), 'other');
  });

  it('log só ganha mcpMethod/mcpTool; argumento/token/código não entram', () => {
    const ctx = newRequestContext('123e4567-e89b-12d3-a456-426614174000', 'mcp', 'POST', 1000);
    ctx.mcpMethod = 'tools/call';
    ctx.mcpTool = 'item_adicionar';
    ctx.mcpOutcome = 'ok';
    const event = buildLogEvent(ctx, 200, 1100);
    assert.equal(event.route, 'mcp');
    assert.equal(event.mcpMethod, 'tools/call');
    assert.equal(event.mcpTool, 'item_adicionar');
    assert.equal(event.outcome, 'mcp_ok');
    const serialized = JSON.stringify(event);
    for (const forbidden of ['memberToken', 'arguments', 'clientInfo', 'code', 'token']) {
      assert.ok(!serialized.includes(`"${forbidden}"`), forbidden);
    }
    // Rótulo fora da lista é saneado mesmo se o chamador errar.
    ctx.mcpTool = 'segredo-do-casal';
    assert.equal(buildLogEvent(ctx, 200, 1100).mcpTool, 'other');
  });

  it('outcome distingue sucesso, erro de tool, protocolo, auth e limite', () => {
    assert.equal(classifyOutcome('mcp', 'POST', 200, 'ok'), 'mcp_ok');
    assert.equal(classifyOutcome('mcp', 'POST', 200, 'tool_error'), 'mcp_tool_error');
    assert.equal(classifyOutcome('mcp', 'POST', 400, 'protocol_error'), 'mcp_protocol_error');
    assert.equal(classifyOutcome('mcp', 'POST', 401, 'unauthorized'), 'unauthorized');
    assert.equal(classifyOutcome('mcp', 'POST', 429, 'rate_limited'), 'rate_limited');
    assert.equal(classifyOutcome('mcp', 'POST', 403), 'mcp_protocol_error');
    assert.equal(classifyOutcome('mcp', 'GET', 405), 'mcp_protocol_error');
  });

  it('métrica mantém o schema posicional com route=mcp', () => {
    const ctx = newRequestContext('123e4567-e89b-12d3-a456-426614174000', 'mcp', 'POST', 1000);
    ctx.mcpOutcome = 'tool_error';
    const point = buildMetricDataPoint(ctx, 200, 1100);
    assert.deepEqual(point.blobs, ['mcp', 'POST', '2xx', 'mcp_tool_error', 'none']);
    assert.equal(point.doubles.length, 6);
    assert.deepEqual(point.indexes, ['mcp']);
  });
});
