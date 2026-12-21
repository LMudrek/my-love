// Contrato do endurecimento do MCP (REQ-HARD-01..32) contra o Worker:
// token MCP escopado/revogável/curto, proibições estruturais,
// confirmado/simular e conflito otimista. Probe pula sozinho contra
// Worker ainda sem o endurecimento (CI roda contra produção antes do
// deploy) e ativa depois. Centrais descartáveis reusadas no arquivo
// (orçamento de creates/joins do IP).
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';

const WORKER_URL =
  process.env.WORKER_URL ?? 'https://central-do-casal-api.leoonardomudrek.workers.dev';

let rpcSeq = 0;
async function rpc(method, params, { token, headers = {} } = {}) {
  const allHeaders = { 'Content-Type': 'application/json', ...headers };
  if (token) allHeaders.Authorization = `Bearer ${token}`;
  const res = await fetch(`${WORKER_URL}/mcp`, {
    method: 'POST',
    headers: allHeaders,
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcSeq, method, params }),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, json };
}

function callTool(name, args, options = {}) {
  return rpc('tools/call', { name, arguments: args }, options);
}

function structured(res) {
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.result.isError, false, JSON.stringify(res.json));
  return res.json.result.structuredContent;
}

function toolErrorText(res) {
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.result.isError, true, JSON.stringify(res.json));
  return res.json.result.content[0].text;
}

async function rest(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${WORKER_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, json };
}

async function createCentralRest(person = 'leonardo') {
  const created = await rest('/api/couple', { method: 'POST', body: { person } });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  return created.json;
}

async function issueToken(memberToken, body) {
  return rest('/api/mcp-tokens', { method: 'POST', token: memberToken, body });
}

// Probe: o schema publicado já conhece mcpToken/confirmado?
const probe = await rpc('tools/list', {});
const HAS_HARDENING =
  probe.status === 200 &&
  (probe.json?.result?.tools ?? []).some(
    (t) => t.name === 'item_remover' && 'confirmado' in t.inputSchema.properties,
  );
const SKIP = !HAS_HARDENING
  ? 'Worker sem endurecimento MCP — aguardando deploy da fase'
  : false;
console.log(
  `[probe] endurecimento MCP em ${WORKER_URL}: ${HAS_HARDENING ? 'presente' : 'ausente — testes pulados'}`,
);

describe('contrato endurecimento MCP', { skip: SKIP }, () => {
  let centralA;
  let centralB;
  let juliaMember;
  let leitura;
  let escrita;

  before(async () => {
    // Bootstrap MCP devolve mcpToken + memberToken legado (janela).
    centralA = structured(await callTool('central_criar', { person: 'leonardo' }));
    assert.match(centralA.mcpToken, /^mcp_[A-Za-z0-9_-]{43}$/);
    assert.equal(typeof centralA.memberToken, 'string');
    centralB = await createCentralRest('julia');
  });

  it('bootstrap mcpToken funciona no header; membro segue dual-accept', async () => {
    const viaMcp = structured(
      await callTool('central_resumo', {}, { token: centralA.mcpToken }),
    );
    assert.equal(viaMcp.person, 'leonardo');
    const viaMember = structured(
      await callTool('central_resumo', {}, { token: centralA.memberToken }),
    );
    assert.equal(viaMember.person, 'leonardo');
  });

  it('emitir leitura/escrita: 201 no-store, formato, validade fixa ~30d', async () => {
    const created = await issueToken(centralA.memberToken, {
      label: 'Agente leitura <b>teste</b>',
      scopes: ['leitura'],
    });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    assert.equal(created.headers.get('cache-control'), 'no-store');
    leitura = created.json;
    assert.match(leitura.token, /^mcp_[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(leitura.scopes, ['leitura']);
    assert.equal(leitura.person, 'leonardo');
    const days = (leitura.expiresAt - leitura.createdAt) / 86_400_000;
    assert.ok(Math.abs(days - 30) < 0.01, `validade ${days} dias`);

    const write = await issueToken(centralA.memberToken, {
      label: 'Agente escrita',
      scopes: ['escrita'],
      validityDays: 7,
    });
    assert.equal(write.status, 201);
    escrita = write.json;
  });

  it('listagem da central sem valor nem hash; outra central não vê', async () => {
    const list = await rest('/api/mcp-tokens', { token: centralA.memberToken });
    assert.equal(list.status, 200);
    const labels = list.json.tokens.map((t) => t.label);
    assert.ok(labels.includes('Agente leitura <b>teste</b>'));
    assert.ok(labels.includes('bootstrap-mcp'));
    const serialized = JSON.stringify(list.json);
    assert.ok(!serialized.includes(leitura.token), 'valor nunca na listagem');
    assert.ok(!serialized.includes('token_hash') && !serialized.includes('tokenHash'));
    for (const token of list.json.tokens) {
      assert.ok(!('token' in token));
      assert.ok(Array.isArray(token.scopes));
    }
    const listB = await rest('/api/mcp-tokens', { token: centralB.memberToken });
    assert.equal(listB.status, 200);
    assert.ok(!listB.json.tokens.some((t) => t.id === leitura.id));
  });

  it('escopo cobrado por tool: leitura não escreve; escrita não gera código', async () => {
    const read = structured(await callTool('central_resumo', {}, { token: leitura.token }));
    assert.equal(read.person, 'leonardo');
    const denied = await callTool(
      'item_adicionar',
      { collection: 'market', campos: { title: 'Café', status: 'para-comprar' } },
      { token: leitura.token },
    );
    assert.match(toolErrorText(denied), /escopo insuficiente.*"escrita"/);
    const codeDenied = await callTool(
      'central_codigo_novo',
      { confirmado: true },
      { token: escrita.token },
    );
    assert.match(toolErrorText(codeDenied), /não está disponível para token MCP/);
    // Escrita implica leitura.
    const list = structured(
      await callTool('colecao_listar', { collection: 'market' }, { token: escrita.token }),
    );
    assert.equal(list.total, 0, 'nada foi escrito pela negação');
  });

  it('emissão com token MCP, código ou sem credencial é 401 sem criar', async () => {
    const beforeList = await rest('/api/mcp-tokens', { token: centralA.memberToken });
    const countBefore = beforeList.json.tokens.length;
    for (const token of [leitura.token, escrita.token, centralA.code, undefined]) {
      const res = await issueToken(token, { label: 'Escalada', scopes: ['escrita'] });
      assert.equal(res.status, 401, `token ${String(token).slice(0, 12)}`);
    }
    const afterList = await rest('/api/mcp-tokens', { token: centralA.memberToken });
    assert.equal(afterList.json.tokens.length, countBefore);
  });

  it('corpo com person/coupleId forjado emite para si, nunca para outra central', async () => {
    const res = await issueToken(centralA.memberToken, {
      label: 'Forjado',
      scopes: ['leitura'],
      person: 'julia',
      coupleId: centralB.coupleId,
    });
    assert.equal(res.status, 201);
    assert.equal(res.json.person, 'leonardo');
    const listB = await rest('/api/mcp-tokens', { token: centralB.memberToken });
    assert.ok(!listB.json.tokens.some((t) => t.id === res.json.id));
    // Limpa para não poluir o teto dos próximos testes.
    const revoked = await rest(`/api/mcp-tokens/${res.json.id}`, {
      method: 'DELETE',
      token: centralA.memberToken,
    });
    assert.equal(revoked.status, 204);
  });

  it('validação da emissão é 400 nomeando o campo, sem criar', async () => {
    for (const [body, field] of [
      [{ scopes: ['leitura'] }, 'label'],
      [{ label: 'x'.repeat(61), scopes: ['leitura'] }, 'label'],
      [{ label: 'A', scopes: [] }, 'scopes'],
      [{ label: 'A', scopes: ['admin'] }, 'scopes'],
      [{ label: 'A', scopes: ['leitura'], validityDays: 91 }, 'validityDays'],
      [{ label: 'A', scopes: ['leitura'], validityDays: 0 }, 'validityDays'],
    ]) {
      const res = await issueToken(centralA.memberToken, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.match(res.json.error, new RegExp(`"${field}"`));
    }
  });

  it('token MCP nas rotas REST é 401 genérico; query string não autentica', async () => {
    for (const [path, method] of [
      ['/api/sync', 'GET'],
      ['/api/couple/regenerate-code', 'POST'],
      ['/api/telemetry', 'POST'],
      ['/api/mcp-tokens', 'GET'],
    ]) {
      const res = await rest(path, { method, token: escrita.token, body: method === 'POST' ? {} : undefined });
      assert.equal(res.status, 401, `${method} ${path}`);
    }
    const viaQuery = await fetch(
      `${WORKER_URL}/api/sync?token=${encodeURIComponent(centralA.memberToken)}`,
    );
    assert.equal(viaQuery.status, 401);
  });

  it('confirmado/simular/conflito com token de escrita', async () => {
    const added = structured(
      await callTool(
        'item_adicionar',
        {
          collection: 'vendors',
          campos: { name: 'Foto', status: 'fechado', totalBRL: 16000, paidBRL: 4800 },
        },
        { token: escrita.token },
      ),
    );
    const id = added.item.id;
    assert.equal(typeof added.atualizadoEm, 'number');

    const denied = await callTool(
      'item_editar',
      { collection: 'vendors', id, campos: { paidBRL: 5000 } },
      { token: escrita.token },
    );
    assert.match(toolErrorText(denied), /confirmação necessária/);
    assert.match(toolErrorText(denied), /Foto/);

    const simulated = structured(
      await callTool(
        'item_editar',
        { collection: 'vendors', id, campos: { paidBRL: 5000 }, simular: true },
        { token: escrita.token },
      ),
    );
    assert.equal(simulated.simulacao, true);
    assert.equal(simulated.changed, false);

    const listAfterSim = structured(
      await callTool('colecao_listar', { collection: 'vendors' }, { token: leitura.token }),
    );
    assert.equal(listAfterSim.items[0].paidBRL, 4800, 'preview/simulação não escreveu');

    const conflict = await callTool(
      'item_editar',
      {
        collection: 'vendors',
        id,
        campos: { name: 'Outro' },
        esperadoAtualizadoEm: added.atualizadoEm - 1,
      },
      { token: escrita.token },
    );
    assert.match(toolErrorText(conflict), /conflito/);
    assert.match(toolErrorText(conflict), /Foto/);

    const edited = structured(
      await callTool(
        'item_editar',
        { collection: 'vendors', id, campos: { paidBRL: 5000 }, confirmado: true },
        { token: escrita.token },
      ),
    );
    assert.equal(edited.item.paidBRL, 5000);
    assert.ok(edited.atualizadoEm >= added.atualizadoEm);

    const removeDenied = await callTool(
      'item_remover',
      { collection: 'vendors', id },
      { token: escrita.token },
    );
    assert.match(toolErrorText(removeDenied), /confirmação necessária/);
    const removed = structured(
      await callTool(
        'item_remover',
        { collection: 'vendors', id, confirmado: true },
        { token: escrita.token },
      ),
    );
    assert.equal(removed.removed, true);
  });

  it('pessoa vinculada: token da Júlia vota só como Júlia', async () => {
    const joined = await rest('/api/couple/join', {
      method: 'POST',
      body: { code: centralA.code, person: 'julia' },
    });
    assert.equal(joined.status, 200, JSON.stringify(joined.json));
    juliaMember = joined.json.memberToken;
    const issued = await issueToken(juliaMember, {
      label: 'Agente da Júlia',
      scopes: ['escrita'],
    });
    assert.equal(issued.status, 201);
    assert.equal(issued.json.person, 'julia');
    const added = structured(
      await callTool(
        'item_adicionar',
        {
          collection: 'titles',
          campos: { title: 'Duna 2', status: 'assistido' },
          marcadoPorMim: true,
          minhaNota: 5,
        },
        { token: issued.json.token },
      ),
    );
    assert.deepEqual(added.item.wantedBy, ['julia']);
    assert.equal(added.item.ratingJulia, 5);
    assert.ok(!('ratingLeonardo' in added.item));
  });

  it('bootstrap entrar apresentando token MCP não ganha memberToken', async () => {
    const renewed = structured(
      await callTool(
        'central_codigo_novo',
        { confirmado: true },
        { token: centralA.memberToken },
      ),
    );
    const joined = structured(
      await callTool(
        'central_entrar',
        { code: renewed.code, person: 'julia' },
        { token: leitura.token },
      ),
    );
    assert.match(joined.mcpToken, /^mcp_/);
    assert.ok(!('memberToken' in joined));
  });

  it('revogação imediata e idempotente; 401 igual ao de token inventado', async () => {
    const invented = await callTool(
      'central_resumo',
      {},
      { token: `mcp_${'Z'.repeat(43)}` },
    );
    assert.equal(invented.status, 401);

    const revoked = await rest(`/api/mcp-tokens/${leitura.id}`, {
      method: 'DELETE',
      token: juliaMember,
    });
    assert.equal(revoked.status, 204, 'outra pessoa da central revoga (emergência)');
    const after = await callTool('central_resumo', {}, { token: leitura.token });
    assert.equal(after.status, 401);
    assert.deepEqual(after.json.error, invented.json.error);
    assert.equal(
      after.headers.get('www-authenticate'),
      invented.headers.get('www-authenticate'),
    );

    const again = await rest(`/api/mcp-tokens/${leitura.id}`, {
      method: 'DELETE',
      token: centralA.memberToken,
    });
    assert.equal(again.status, 204, 'revogar de novo é idempotente');

    const list = await rest('/api/mcp-tokens', { token: centralA.memberToken });
    const entry = list.json.tokens.find((t) => t.id === leitura.id);
    assert.ok(entry.revokedAt !== null, 'revogado aparece marcado na listagem');
  });

  it('revogar id de outra central ou inexistente é o mesmo 404', async () => {
    const foreign = await rest(`/api/mcp-tokens/${escrita.id}`, {
      method: 'DELETE',
      token: centralB.memberToken,
    });
    assert.equal(foreign.status, 404);
    const missing = await rest('/api/mcp-tokens/nao-existe', {
      method: 'DELETE',
      token: centralA.memberToken,
    });
    assert.equal(missing.status, 404);
    assert.deepEqual(foreign.json, missing.json);
    // O token segue válido: 404 não revogou nada.
    const still = structured(await callTool('central_resumo', {}, { token: escrita.token }));
    assert.equal(still.person, 'leonardo');
  });

  it('preflight CORS autoriza DELETE para a origem do front (revogação no browser)', async () => {
    const preflight = await fetch(`${WORKER_URL}/api/mcp-tokens/qualquer`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://my-love-4kk.pages.dev',
        'Access-Control-Request-Method': 'DELETE',
      },
    });
    assert.equal(preflight.status, 204);
    const methods = (preflight.headers.get('Access-Control-Allow-Methods') ?? '')
      .split(',')
      .map((m) => m.trim());
    assert.ok(methods.includes('DELETE'), methods.join(','));
  });

  it('upsert wedding financeiro sem confirmado não escreve; com confirmado escreve', async () => {
    const created = structured(
      await callTool(
        'item_adicionar',
        { collection: 'wedding', campos: { date: '2028-08-19', estimatedTotalBRL: 100000 } },
        { token: escrita.token },
      ),
    );
    assert.equal(created.created, true, 'criação nova sem confirmação');
    const denied = await callTool(
      'item_adicionar',
      { collection: 'wedding', campos: { estimatedTotalBRL: 246655 } },
      { token: escrita.token },
    );
    assert.match(toolErrorText(denied), /confirmação necessária/);
    const listed = structured(
      await callTool('colecao_listar', { collection: 'wedding' }, { token: escrita.token }),
    );
    assert.equal(listed.items[0].estimatedTotalBRL, 100000, 'nada foi escrito sem confirmado');
    const ok = structured(
      await callTool(
        'item_adicionar',
        {
          collection: 'wedding',
          campos: { estimatedTotalBRL: 246655 },
          confirmado: true,
        },
        { token: escrita.token },
      ),
    );
    assert.equal(ok.created, false);
    assert.equal(ok.item.estimatedTotalBRL, 246655);
  });

  it('revogar id inexistente conta no rate limit (31ª tentativa na hora é 429)', async () => {
    const central = await createCentralRest('leonardo');
    for (let i = 0; i < 30; i++) {
      const res = await rest(`/api/mcp-tokens/inexistente-${i}`, {
        method: 'DELETE',
        token: central.memberToken,
      });
      assert.equal(res.status, 404, `tentativa ${i + 1}`);
    }
    const limited = await rest('/api/mcp-tokens/inexistente-31', {
      method: 'DELETE',
      token: central.memberToken,
    });
    assert.equal(limited.status, 429);
  });

  it('teto de 10 ativos por pessoa (409) e rajada de emissão (429)', async () => {
    const central = await createCentralRest('leonardo');
    const issued = [];
    for (let i = 0; i < 10; i++) {
      const res = await issueToken(central.memberToken, {
        label: `Agente ${i + 1}`,
        scopes: ['leitura'],
      });
      assert.equal(res.status, 201, `emissão ${i + 1}`);
      issued.push(res.json);
    }
    const eleventh = await issueToken(central.memberToken, {
      label: 'Um a mais',
      scopes: ['leitura'],
    });
    assert.equal(eleventh.status, 409);
    assert.match(eleventh.json.error, /10/);
    // Revoga um: o teto abre, mas a rajada de emissão na hora bate 429.
    const revoked = await rest(`/api/mcp-tokens/${issued[0].id}`, {
      method: 'DELETE',
      token: central.memberToken,
    });
    assert.equal(revoked.status, 204);
    const burst = await issueToken(central.memberToken, {
      label: 'Rajada',
      scopes: ['leitura'],
    });
    assert.equal(burst.status, 429);
  });
});
