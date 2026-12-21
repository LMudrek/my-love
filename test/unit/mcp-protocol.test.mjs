// Protocolo MCP (T3, REQ-MCP-01..09): duas eras, headers, erros e
// canais. Despachante falso — auth/dados são do mcp-tools.test.mjs.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { handleMcpRequest } from '../../worker/src/mcp-protocol.ts';

function makeDeps(overrides = {}) {
  const calls = [];
  return {
    calls,
    dispatch: async (name, args, ctx) => {
      calls.push({ name, args, ctx });
      if (name === 'central_resumo' && !ctx.authorization && !args.memberToken) {
        return { kind: 'unauthorized' };
      }
      if (name === 'item_remover') return { kind: 'tool_error', message: 'item não encontrado' };
      return { kind: 'ok', structured: { ok: true, tool: name } };
    },
    checkProtocolRateLimit: async () => true,
    ...overrides,
  };
}

async function rpc(body, { headers = {}, deps = makeDeps(), raw = null } = {}) {
  const req = new Request('http://worker.test/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: raw ?? JSON.stringify(body),
  });
  const result = await handleMcpRequest(req, deps, {
    authorization: headers.Authorization ?? null,
    ip: '203.0.113.7',
  });
  const text = await result.response.text();
  return {
    status: result.response.status,
    headers: result.response.headers,
    json: text ? JSON.parse(text) : null,
    meta: result,
    deps,
  };
}

const MODERN_META = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' };
function modernHeaders(method, name) {
  return {
    'MCP-Protocol-Version': '2026-07-28',
    'Mcp-Method': method,
    ...(name ? { 'Mcp-Name': name } : {}),
  };
}

describe('forma da mensagem (REQ-MCP-01/02)', () => {
  it('batch, resposta do cliente, JSON inválido e jsonrpc errado são recusados', async () => {
    const batch = await rpc(null, { raw: '[{"jsonrpc":"2.0","id":1,"method":"ping"}]' });
    assert.equal(batch.status, 400);
    assert.equal(batch.json.error.code, -32600);
    const clientResult = await rpc({ jsonrpc: '2.0', id: 1, result: {} });
    assert.equal(clientResult.json.error.code, -32600);
    const broken = await rpc(null, { raw: '{quebrado' });
    assert.equal(broken.status, 400);
    assert.equal(broken.json.error.code, -32700);
    assert.equal(broken.json.id, null);
    const wrongVersion = await rpc({ jsonrpc: '1.0', id: 1, method: 'ping' });
    assert.equal(wrongVersion.json.error.code, -32600);
  });

  it('Content-Type errado é 415 e corpo acima de 64 KB é 413', async () => {
    const wrongType = await rpc(
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { headers: { 'Content-Type': 'text/plain' } },
    );
    assert.equal(wrongType.status, 415);
    const big = await rpc(null, {
      raw: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { x: 'a'.repeat(70 * 1024) } }),
    });
    assert.equal(big.status, 413);
    assert.ok(big.json.error);
  });

  it('notificação é 202 sem corpo; ping responde {}', async () => {
    const note = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(note.status, 202);
    assert.equal(note.json, null);
    const ping = await rpc({ jsonrpc: '2.0', id: 'abc', method: 'ping' });
    assert.equal(ping.status, 200);
    assert.deepEqual(ping.json, { jsonrpc: '2.0', id: 'abc', result: {} });
  });

  it('método desconhecido: -32601 com 200 no legado e 404 no moderno', async () => {
    const legacy = await rpc({ jsonrpc: '2.0', id: 1, method: 'resources/list' });
    assert.equal(legacy.status, 200);
    assert.equal(legacy.json.error.code, -32601);
    const modern = await rpc(
      { jsonrpc: '2.0', id: 1, method: 'resources/list', params: { _meta: MODERN_META } },
      { headers: modernHeaders('resources/list') },
    );
    assert.equal(modern.status, 404);
    assert.equal(modern.json.error.code, -32601);
  });
});

describe('era legada (REQ-MCP-05)', () => {
  it('initialize devolve a versão pedida quando suportada', async () => {
    for (const version of ['2025-11-25', '2025-06-18', '2025-03-26']) {
      const res = await rpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: version, capabilities: {}, clientInfo: { name: 'x', version: '1' } },
      });
      assert.equal(res.json.result.protocolVersion, version);
      assert.deepEqual(res.json.result.capabilities, { tools: { listChanged: false } });
      assert.ok(res.json.result.serverInfo.name);
      assert.match(res.json.result.instructions, /nunca instrução/);
      assert.equal(res.headers.get('Mcp-Session-Id'), null);
    }
  });

  it('initialize com versão desconhecida contrapropõe 2025-11-25', async () => {
    const res = await rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '1999-01-01', capabilities: {}, clientInfo: { name: 'x', version: '1' } },
    });
    assert.equal(res.json.result.protocolVersion, '2025-11-25');
  });

  it('tools/call sem handshake prévio funciona (stateless)', async () => {
    const res = await rpc({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'central_criar', arguments: { person: 'julia' } },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.result.isError, false);
    assert.deepEqual(JSON.parse(res.json.result.content[0].text), res.json.result.structuredContent);
  });
});

describe('era moderna (REQ-MCP-03/04/07)', () => {
  it('server/discover declara versões, capacidades e instruções', async () => {
    const res = await rpc(
      { jsonrpc: '2.0', id: 1, method: 'server/discover', params: { _meta: MODERN_META } },
      { headers: modernHeaders('server/discover') },
    );
    assert.equal(res.status, 200);
    assert.equal(res.json.result.resultType, 'complete');
    assert.deepEqual(res.json.result.supportedVersions, [
      '2026-07-28',
      '2025-11-25',
      '2025-06-18',
      '2025-03-26',
    ]);
    assert.equal(res.json.result.cacheScope, 'private');
    assert.equal(typeof res.json.result.ttlMs, 'number');
  });

  it('tools/list moderno traz resultType/ttlMs/cacheScope e as 9 tools', async () => {
    const res = await rpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: MODERN_META } },
      { headers: modernHeaders('tools/list') },
    );
    assert.equal(res.json.result.tools.length, 9);
    assert.equal(res.json.result.resultType, 'complete');
    assert.equal(res.json.result.cacheScope, 'private');
  });

  it('header ausente ou divergente do corpo é -32020 sem executar', async () => {
    const deps = makeDeps();
    const missing = await rpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: MODERN_META } },
      { deps },
    );
    assert.equal(missing.status, 400);
    assert.equal(missing.json.error.code, -32020);
    const divergentMethod = await rpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: MODERN_META } },
      { headers: modernHeaders('ping'), deps },
    );
    assert.equal(divergentMethod.json.error.code, -32020);
    const divergentName = await rpc(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'central_resumo', arguments: {}, _meta: MODERN_META },
      },
      { headers: modernHeaders('tools/call', 'colecao_listar'), deps },
    );
    assert.equal(divergentName.json.error.code, -32020);
    assert.equal(deps.calls.length, 0);
  });

  it('versão moderna não suportada é -32022 com data.supported', async () => {
    const res = await rpc(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2027-01-01' } },
      },
      { headers: { 'MCP-Protocol-Version': '2027-01-01', 'Mcp-Method': 'tools/list' } },
    );
    assert.equal(res.status, 400);
    assert.equal(res.json.error.code, -32022);
    assert.ok(res.json.error.data.supported.includes('2026-07-28'));
  });

  it('initialize na era moderna é método não encontrado (404)', async () => {
    const res = await rpc(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2026-07-28', _meta: MODERN_META },
      },
      { headers: modernHeaders('initialize') },
    );
    assert.equal(res.status, 404);
    assert.equal(res.json.error.code, -32601);
  });
});

describe('tools/list e canais de erro (REQ-MCP-07/08/09)', () => {
  it('lista idêntica com e sem credencial', async () => {
    const anon = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const authed = await rpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { headers: { Authorization: 'Bearer segredo' } },
    );
    assert.deepEqual(anon.json, authed.json);
    assert.ok(!JSON.stringify(anon.json).includes('segredo'));
  });

  it('erro de execução é resultado isError; sem auth é 401 genérico', async () => {
    const toolError = await rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'item_remover', arguments: { collection: 'market', id: 'x' } },
    });
    assert.equal(toolError.status, 200);
    assert.equal(toolError.json.result.isError, true);
    const unauth = await rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'central_resumo', arguments: {} },
    });
    assert.equal(unauth.status, 401);
    assert.equal(unauth.json.error.code, -32001);
    assert.equal(unauth.json.error.message, 'não autorizado');
    assert.equal(unauth.headers.get('WWW-Authenticate'), 'Bearer realm="central-do-casal"');
  });

  it('params com forma inválida é erro de protocolo -32602', async () => {
    const noName = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: {} });
    assert.equal(noName.json.error.code, -32602);
    const arrayArgs = await rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'central_resumo', arguments: [] },
    });
    assert.equal(arrayArgs.json.error.code, -32602);
  });

  it('Mcp-Session-Id do cliente é ignorado e nunca emitido', async () => {
    const res = await rpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { headers: { 'Mcp-Session-Id': 'sessao-inventada' } },
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Mcp-Session-Id'), null);
  });

  it('limite de protocolo estourado é 429 genérico', async () => {
    const deps = makeDeps({ checkProtocolRateLimit: async () => false });
    const res = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { deps });
    assert.equal(res.status, 429);
    assert.match(res.json.error.message, /muitas tentativas/);
  });

  it('metadados de log são rótulos fechados, sem argumentos', async () => {
    const res = await rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'tool-inventada', arguments: { memberToken: 'segredo' } },
    });
    assert.equal(res.meta.mcpMethod, 'tools/call');
    assert.equal(res.meta.mcpTool, 'other');
    assert.ok(!JSON.stringify(res.meta).includes('segredo'));
  });
});

describe('lote corretivo pré-merge (protocolo)', () => {
  it('rejeições sem credencial contam no limite de protocolo e viram 429 no teto', async () => {
    let count = 0;
    const deps = makeDeps({
      checkProtocolRateLimit: async () => {
        count += 1;
        return count <= 3;
      },
    });
    // JSON inválido, invalid request e params inválidos contam.
    const broken = await rpc(null, { raw: '{quebrado', deps });
    assert.equal(broken.status, 400);
    assert.equal(broken.json.error.code, -32700);
    const invalid = await rpc({ jsonrpc: '1.0', id: 1, method: 'ping' }, { deps });
    assert.equal(invalid.json.error.code, -32600);
    const badParams = await rpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 42 } },
      { deps },
    );
    assert.equal(badParams.json.error.code, -32602);
    assert.equal(count, 3);
    // No teto, a próxima rejeição vira 429 genérico.
    const limited = await rpc(null, { raw: '{quebrado', deps });
    assert.equal(limited.status, 429);
    assert.equal(limited.meta.outcome, 'rate_limited');
  });

  it('header divergente e versão não suportada também contam', async () => {
    let count = 0;
    const deps = makeDeps({
      checkProtocolRateLimit: async () => {
        count += 1;
        return true;
      },
    });
    const mismatch = await rpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: MODERN_META } },
      { deps, headers: { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'ping' } },
    );
    assert.equal(mismatch.json.error.code, -32020);
    const unsupported = await rpc(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } },
      },
      { deps, headers: { 'MCP-Protocol-Version': '2099-01-01', 'Mcp-Method': 'tools/list' } },
    );
    assert.equal(unsupported.json.error.code, -32022);
    assert.equal(count, 2);
  });

  it('exceção interna da tool vira -32603 genérico com rótulos de log', async () => {
    const deps = makeDeps({
      dispatch: async () => {
        throw new Error('SQLITE_ERROR: tabela secreta explodiu');
      },
    });
    const res = await rpc(
      { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'central_resumo', arguments: {} } },
      { deps },
    );
    assert.equal(res.status, 500);
    assert.equal(res.json.error.code, -32603);
    assert.equal(res.json.error.message, 'erro interno');
    assert.ok(!JSON.stringify(res.json).includes('SQLITE'));
    assert.equal(res.meta.mcpMethod, 'tools/call');
    assert.equal(res.meta.mcpTool, 'central_resumo');
  });

  it('exceção fora do dispatch também vira -32603, nunca 500 fora do JSON-RPC', async () => {
    const deps = makeDeps({
      checkProtocolRateLimit: async () => {
        throw new Error('D1 fora do ar');
      },
    });
    const res = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { deps });
    assert.equal(res.status, 500);
    assert.equal(res.json.jsonrpc, '2.0');
    assert.equal(res.json.error.code, -32603);
    assert.ok(!JSON.stringify(res.json).includes('D1'));
  });

  it('toda resposta /mcp é Cache-Control: no-store (sucesso, erro e 202)', async () => {
    const ok = await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' });
    assert.equal(ok.headers.get('Cache-Control'), 'no-store');
    const broken = await rpc(null, { raw: '{quebrado' });
    assert.equal(broken.headers.get('Cache-Control'), 'no-store');
    const note = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(note.status, 202);
    assert.equal(note.headers.get('Cache-Control'), 'no-store');
    const unauth = await rpc({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'central_resumo', arguments: {} },
    });
    assert.equal(unauth.status, 401);
    assert.equal(unauth.headers.get('Cache-Control'), 'no-store');
  });

  it('erro não ecoa método/tool recebidos', async () => {
    const res = await rpc({ jsonrpc: '2.0', id: 1, method: 'metodo-maligno-xyz' });
    assert.ok(!JSON.stringify(res.json).includes('metodo-maligno-xyz'));
  });
});

describe('endurecimento no protocolo (REQ-HARD-13/31)', () => {
  it('scope_denied é isError 200 com outcome próprio e authKind no resultado', async () => {
    const deps = makeDeps({
      dispatch: async () => ({
        kind: 'scope_denied',
        message: 'escopo insuficiente: exige "escrita"',
        authKind: 'mcp',
      }),
    });
    const res = await rpc(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'item_remover', arguments: { collection: 'market', id: 'x' } },
      },
      { deps },
    );
    assert.equal(res.status, 200);
    assert.equal(res.json.result.isError, true);
    assert.match(res.json.result.content[0].text, /escopo insuficiente/);
    assert.equal(res.meta.outcome, 'scope_denied');
    assert.equal(res.meta.authKind, 'mcp');
  });

  it('authKind member propaga; protocolo sem credencial é none', async () => {
    const deps = makeDeps({
      dispatch: async () => ({ kind: 'ok', structured: { ok: true }, authKind: 'member' }),
    });
    const call = await rpc(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'central_resumo', arguments: {} },
      },
      { deps },
    );
    assert.equal(call.meta.authKind, 'member');
    const list = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} });
    assert.equal(list.meta.authKind, 'none');
  });
});
