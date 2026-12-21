// Contrato MCP contra o Worker (T6): probe que pula sozinho contra
// Worker sem /mcp (antes do deploy) e ativa depois. Centrais
// descartáveis reusadas entre os testes do arquivo (orçamento de
// creates/joins do IP). Rate limits de escrita/leitura são provados em
// unit, não estourando limite aqui.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';

const WORKER_URL =
  process.env.WORKER_URL ?? 'https://central-do-casal-api.leoonardomudrek.workers.dev';

let rpcSeq = 0;
async function rpc(method, params, { token, headers = {}, modern = false, name } = {}) {
  const body = { jsonrpc: '2.0', id: ++rpcSeq, method, params };
  const allHeaders = { 'Content-Type': 'application/json', ...headers };
  if (token) allHeaders.Authorization = `Bearer ${token}`;
  if (modern) {
    body.params = {
      ...params,
      _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' },
    };
    allHeaders['MCP-Protocol-Version'] = '2026-07-28';
    allHeaders['Mcp-Method'] = method;
    if (name) allHeaders['Mcp-Name'] = name;
  }
  const res = await fetch(`${WORKER_URL}/mcp`, {
    method: 'POST',
    headers: allHeaders,
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, json };
}

async function callTool(name, args, options = {}) {
  return rpc('tools/call', { name, arguments: args }, { ...options, name });
}

function structured(res) {
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.result.isError, false, JSON.stringify(res.json));
  return res.json.result.structuredContent;
}

// Probe barato e só leitura: Worker sem /mcp responde 401 (funil de
// auth das /api/*) ou 404; com /mcp, tools/list aberto devolve as 9.
const probe = await rpc('tools/list', {});
const HAS_MCP =
  probe.status === 200 && probe.json?.result?.tools?.length === 9;
const SKIP = !HAS_MCP ? 'Worker sem /mcp — aguardando deploy da camada MCP' : false;
// Endurecimento (token MCP/confirmado) pode ainda não estar no Worker
// alvo (CI roda contra produção antes do deploy): confirmado só é
// enviado quando o schema publicado já o conhece; depois do deploy o
// mesmo teste prova o comportamento novo.
const HAS_HARDENING =
  HAS_MCP &&
  probe.json.result.tools.some(
    (t) => t.name === 'item_remover' && 'confirmado' in t.inputSchema.properties,
  );
const CONF = HAS_HARDENING ? { confirmado: true } : {};
console.log(
  `[probe] endurecimento MCP: ${HAS_HARDENING ? 'presente' : 'ausente — confirmado não enviado'}`,
);
console.log(
  `[probe] /mcp em ${WORKER_URL}: ${HAS_MCP ? 'presente (9 tools)' : `ausente (status ${probe.status}) — testes MCP pulados`}`,
);

describe('contrato MCP', { skip: SKIP }, () => {
  let centralA;
  let centralB;
  let juliaToken;
  let titleId;

  before(async () => {
    centralA = structured(
      await callTool('central_criar', { person: 'leonardo' }),
    );
    centralB = structured(
      await callTool('central_criar', { person: 'julia' }),
    );
    assert.match(centralA.code, /^[A-Z2-9]{8}$/);
    assert.equal(typeof centralA.memberToken, 'string');
    assert.ok(centralA.codeExpiresAt > Date.now());
  });

  it('descobrir e listar sem credencial, nas duas eras, sem session id', async () => {
    const discover = await rpc('server/discover', {}, { modern: true });
    assert.equal(discover.status, 200);
    assert.ok(discover.json.result.supportedVersions.includes('2026-07-28'));
    assert.equal(discover.headers.get('Mcp-Session-Id'), null);
    const init = await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'contrato', version: '1' },
    });
    assert.equal(init.json.result.protocolVersion, '2025-06-18');
    assert.equal(init.headers.get('Mcp-Session-Id'), null);
    const list = await rpc('tools/list', {}, { modern: true });
    assert.equal(list.json.result.tools.length, 9);
    assert.equal(list.json.result.resultType, 'complete');
  });

  it('criar → adicionar → listar → editar → resumo → casamento', async () => {
    const added = structured(
      await callTool(
        'item_adicionar',
        {
          collection: 'titles',
          campos: { title: 'Duna 2', status: 'assistido' },
          marcadoPorMim: true,
          minhaNota: 5,
        },
        { token: centralA.memberToken },
      ),
    );
    titleId = added.item.id;
    assert.deepEqual(added.item.wantedBy, ['leonardo']);
    assert.equal(added.item.ratingLeonardo, 5);

    const vendor = structured(
      await callTool(
        'item_adicionar',
        {
          collection: 'vendors',
          campos: {
            name: 'Foto',
            status: 'fechado',
            totalBRL: 16000,
            paidBRL: 4800,
            paidByLeonardoBRL: 2400,
            paidByJuliaBRL: 2400,
            estimatedBRL: 15000,
            dueDate: '2020-01-01',
          },
        },
        { token: centralA.memberToken },
      ),
    );
    assert.ok(!('fieldAt' in vendor.item));

    structured(
      await callTool(
        'item_adicionar',
        { collection: 'wedding', campos: { date: '2028-08-19', estimatedTotalBRL: 246655 } },
        { token: centralA.memberToken },
      ),
    );

    const list = structured(
      await callTool('colecao_listar', { collection: 'titles' }, { token: centralA.memberToken }),
    );
    assert.equal(list.total, 1);
    assert.equal(list.items[0].title, 'Duna 2');

    const edited = structured(
      await callTool(
        'item_editar',
        { collection: 'titles', id: titleId, campos: { whereToWatch: 'cinema' } },
        { token: centralA.memberToken },
      ),
    );
    assert.equal(edited.changed, true);
    assert.equal(edited.item.whereToWatch, 'cinema');

    const summary = structured(
      await callTool('central_resumo', {}, { token: centralA.memberToken }),
    );
    assert.equal(summary.person, 'leonardo');
    assert.equal(summary.counts.titles, 1);
    assert.equal(summary.weddingDate, '2028-08-19');
    assert.ok(summary.weddingDaysRemaining > 0);

    const wedding = structured(
      await callTool('casamento_resumo', {}, { token: centralA.memberToken }),
    );
    assert.equal(wedding.totalBRL, 16000);
    assert.equal(wedding.paidBRL, 4800);
    assert.equal(wedding.remainingBRL, 11200);
    assert.equal(wedding.paidBy.leonardoBRL, 2400);
    assert.equal(wedding.deadlines.length, 1);
    assert.equal(wedding.deadlines[0].overdue, true);
  });

  it('entrar com código e trabalhar com o token devolvido; voto só da própria pessoa', async () => {
    const joined = structured(
      await callTool('central_entrar', { code: centralA.code, person: 'julia' }),
    );
    juliaToken = joined.memberToken;
    assert.equal(joined.coupleId, centralA.coupleId);
    const marked = structured(
      await callTool(
        'item_editar',
        { collection: 'titles', id: titleId, campos: {}, marcadoPorMim: true, minhaNota: 4 },
        { token: juliaToken },
      ),
    );
    assert.deepEqual(marked.item.wantedBy.sort(), ['julia', 'leonardo']);
    const unmarked = structured(
      await callTool(
        'item_editar',
        { collection: 'titles', id: titleId, campos: {}, marcadoPorMim: false, minhaNota: null },
        { token: centralA.memberToken },
      ),
    );
    assert.deepEqual(unmarked.item.wantedBy, ['julia']);
    assert.equal(unmarked.item.ratingJulia, 4);
    assert.ok(!('ratingLeonardo' in unmarked.item));
  });

  it('token no argumento funciona; divergência e ausência são 401 genérico', async () => {
    const byArg = await callTool('central_resumo', { memberToken: centralA.memberToken });
    assert.equal(byArg.status, 200);
    const divergent = await callTool(
      'central_resumo',
      { memberToken: juliaToken },
      { token: centralA.memberToken },
    );
    assert.equal(divergent.status, 401);
    assert.equal(divergent.json.error.message, 'não autorizado');
    const anon = await callTool('central_resumo', {});
    assert.equal(anon.status, 401);
    assert.deepEqual(anon.json.error, divergent.json.error);
    assert.equal(anon.headers.get('WWW-Authenticate'), 'Bearer realm="central-do-casal"');
  });

  it('código errado é erro de execução genérico; campo inválido nomeia o campo', async () => {
    const wrongCode = await callTool('central_entrar', { code: 'ZZZZ2345', person: 'julia' });
    assert.equal(wrongCode.status, 200);
    assert.equal(wrongCode.json.result.isError, true);
    assert.match(wrongCode.json.result.content[0].text, /central não encontrada ou código expirado/);
    const badField = await callTool(
      'item_adicionar',
      {
        collection: 'expenses',
        campos: { title: 'Mercado', amountBRL: -1, date: '2026-12-21', who: 'casal' },
      },
      { token: centralA.memberToken },
    );
    assert.equal(badField.json.result.isError, true);
    assert.match(badField.json.result.content[0].text, /"amountBRL"/);
    const unknownTool = await callTool('apagar_tudo', {}, { token: centralA.memberToken });
    assert.equal(unknownTool.json.error.code, -32602);
  });

  it('isolamento entre duas centrais nos dois sentidos', async () => {
    const listB = structured(
      await callTool('colecao_listar', { collection: 'titles' }, { token: centralB.memberToken }),
    );
    assert.equal(listB.total, 0);
    const editFromB = await callTool(
      'item_editar',
      { collection: 'titles', id: titleId, campos: { title: 'Invadido' } },
      { token: centralB.memberToken },
    );
    assert.equal(editFromB.json.result.isError, true);
    assert.match(editFromB.json.result.content[0].text, /não encontrado/);
    const removeFromB = await callTool(
      'item_remover',
      { collection: 'titles', id: titleId, ...CONF },
      { token: centralB.memberToken },
    );
    assert.equal(removeFromB.json.result.isError, true);
    const listA = structured(
      await callTool('colecao_listar', { collection: 'titles' }, { token: centralA.memberToken }),
    );
    assert.equal(listA.items[0].title, 'Duna 2');
  });

  it('item via MCP aparece no GET /api/sync e item do PUT aparece via MCP', async () => {
    const syncRes = await fetch(`${WORKER_URL}/api/sync`, {
      headers: { Authorization: `Bearer ${centralA.memberToken}` },
    });
    assert.equal(syncRes.status, 200);
    const state = await syncRes.json();
    assert.ok(state.titles.some((t) => t.id === titleId));
    const now = Date.now();
    state.market.push({
      id: 'mercado-do-put',
      title: 'Café',
      quantity: '1 pacote',
      note: '',
      status: 'para-comprar',
      createdAt: now,
      updatedAt: now,
      fieldAt: { title: now, quantity: now, note: now, status: now },
    });
    const put = await fetch(`${WORKER_URL}/api/sync`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${centralA.memberToken}`,
      },
      body: JSON.stringify(state),
    });
    assert.equal(put.status, 200);
    const list = structured(
      await callTool('colecao_listar', { collection: 'market' }, { token: centralA.memberToken }),
    );
    assert.ok(list.items.some((i) => i.id === 'mercado-do-put'));
  });

  it('remover grava tombstone e não ressuscita no sync', async () => {
    const removed = structured(
      await callTool(
        'item_remover',
        { collection: 'market', id: 'mercado-do-put', ...CONF },
        { token: centralA.memberToken },
      ),
    );
    assert.equal(removed.removed, true);
    const syncRes = await fetch(`${WORKER_URL}/api/sync`, {
      headers: { Authorization: `Bearer ${centralA.memberToken}` },
    });
    const state = await syncRes.json();
    assert.ok(!state.market.some((i) => i.id === 'mercado-do-put'));
    assert.ok(state.deleted.some((d) => d.id === 'mercado-do-put' && d.kind === 'market'));
    const again = await callTool(
      'item_remover',
      { collection: 'market', id: 'mercado-do-put', ...CONF },
      { token: centralA.memberToken },
    );
    assert.equal(again.json.result.isError, true);
  });

  it('código novo invalida o anterior e o novo entra', async () => {
    const renewed = structured(
      await callTool('central_codigo_novo', { ...CONF }, { token: centralA.memberToken }),
    );
    assert.match(renewed.code, /^[A-Z2-9]{8}$/);
    assert.notEqual(renewed.code, centralA.code);
    const oldCode = await callTool('central_entrar', { code: centralA.code, person: 'julia' });
    assert.equal(oldCode.json.result.isError, true);
    const newCode = await callTool('central_entrar', { code: renewed.code, person: 'julia' });
    assert.equal(newCode.json.result.isError, false);
  });

  it('Origin estranha é 403, ausente processa, localhost ganha CORS; GET é 405', async () => {
    const evil = await rpc('tools/list', {}, { headers: { Origin: 'https://evil.example' } });
    assert.equal(evil.status, 403);
    assert.equal(evil.headers.get('Access-Control-Allow-Origin'), null);
    const local = await rpc('tools/list', {}, { headers: { Origin: 'http://localhost:6274' } });
    assert.equal(local.status, 200);
    assert.equal(local.headers.get('Access-Control-Allow-Origin'), 'http://localhost:6274');
    const preflight = await fetch(`${WORKER_URL}/mcp`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:6274',
        'Access-Control-Request-Method': 'POST',
      },
    });
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get('Access-Control-Allow-Headers') ?? '', /Mcp-Method/);
    const preflightEvil = await fetch(`${WORKER_URL}/mcp`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
    });
    assert.equal(preflightEvil.status, 403);
    const get = await fetch(`${WORKER_URL}/mcp`);
    assert.equal(get.status, 405);
  });

  it('era moderna ponta a ponta e header divergente recusado', async () => {
    const ok = await callTool('central_resumo', {}, { token: centralA.memberToken, modern: true });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.result.resultType, 'complete');
    const divergent = await rpc(
      'tools/call',
      { name: 'central_resumo', arguments: {} },
      {
        token: centralA.memberToken,
        modern: true,
        name: 'colecao_listar',
      },
    );
    assert.equal(divergent.status, 400);
    assert.equal(divergent.json.error.code, -32020);
  });

  it('lote corretivo: no-store, erro sem eco e paidBy absurdo recusado', async () => {
    const list = await rpc('tools/list', {});
    assert.equal(list.headers.get('Cache-Control'), 'no-store');
    const unknownTool = await callTool('tool_maligna_xyz', {}, { token: centralA.memberToken });
    assert.equal(unknownTool.json.error.code, -32602);
    assert.ok(!JSON.stringify(unknownTool.json).includes('tool_maligna_xyz'));
    const unknownArg = await callTool(
      'central_resumo',
      { chaveMaligna: 1 },
      { token: centralA.memberToken },
    );
    assert.equal(unknownArg.json.error.code, -32602);
    assert.ok(!JSON.stringify(unknownArg.json).includes('chaveMaligna'));
    const absurd = await callTool(
      'item_adicionar',
      {
        collection: 'vendors',
        campos: {
          name: 'Absurdo',
          status: 'fechado',
          totalBRL: 16000,
          paidBRL: 100,
          paidByLeonardoBRL: 10000,
          paidByJuliaBRL: null,
        },
      },
      { token: centralA.memberToken },
    );
    assert.equal(absurd.json.result.isError, true);
  });

  it('lote corretivo: >1000 tombstones não trava PUT/GET (auto-cura poda os antigos)', async () => {
    const base = Date.now() - 2000;
    const deleted = Array.from({ length: 1001 }, (_, i) => ({
      id: `tomb-lote-${i}`,
      kind: 'market',
      deletedAt: base + i,
    }));
    const put = await fetch(`${WORKER_URL}/api/sync`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${centralB.memberToken}`,
      },
      body: JSON.stringify({ deleted }),
    });
    assert.equal(put.status, 200, 'PUT com 1001 tombstones não pode dar 413');
    const putState = await put.json();
    assert.equal(putState.deleted.length, 1000);
    assert.ok(!putState.deleted.some((d) => d.id === 'tomb-lote-0'), 'mais antigo podado');
    assert.ok(putState.deleted.some((d) => d.id === 'tomb-lote-1000'), 'mais recente fica');
    const get = await fetch(`${WORKER_URL}/api/sync`, {
      headers: { Authorization: `Bearer ${centralB.memberToken}` },
    });
    assert.equal(get.status, 200);
    const getState = await get.json();
    assert.equal(getState.deleted.length, 1000);
    // PUT de novo (o cliente devolve o estado lido) continua ok.
    const putAgain = await fetch(`${WORKER_URL}/api/sync`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${centralB.memberToken}`,
      },
      body: JSON.stringify(getState),
    });
    assert.equal(putAgain.status, 200);
  });

  it('lote corretivo: carimbo futuro é clampado e não envenena o merge', async () => {
    const future = Date.UTC(9999, 0, 1);
    const vendor = (name, stamp) => ({
      id: 'vendor-clamp',
      createdAt: stamp,
      updatedAt: stamp,
      fieldAt: { name: stamp },
      name,
      service: '',
      contact: '',
      totalBRL: 100,
      paidBRL: null,
      paidByLeonardoBRL: null,
      paidByJuliaBRL: null,
      estimatedBRL: null,
      dueDate: null,
      notes: '',
      status: 'fechado',
    });
    const putPoison = await fetch(`${WORKER_URL}/api/sync`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${centralB.memberToken}`,
      },
      body: JSON.stringify({ vendors: [vendor('Envenenado', future)] }),
    });
    assert.equal(putPoison.status, 200);
    const poisonState = await putPoison.json();
    const stored = poisonState.vendors.find((v) => v.id === 'vendor-clamp');
    const ceiling = Date.now() + 15 * 60 * 1000;
    assert.ok(stored.updatedAt <= ceiling, `updatedAt clampado: ${stored.updatedAt}`);
    assert.ok(stored.createdAt <= ceiling);
    assert.ok(stored.fieldAt.name <= ceiling);
    // Edição legítima posterior ganha o merge (sem clamp, o carimbo do
    // ano 9999 venceria para sempre). O carimbo da edição também passa
    // pelo clamp, mas o teto anda com o relógio: fica acima do veneno
    // clampado instantes antes.
    const legitStamp = Date.now() + 6 * 60 * 1000;
    const putLegit = await fetch(`${WORKER_URL}/api/sync`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${centralB.memberToken}`,
      },
      body: JSON.stringify({ vendors: [vendor('Corrigido', legitStamp)] }),
    });
    assert.equal(putLegit.status, 200);
    const legitState = await putLegit.json();
    assert.equal(
      legitState.vendors.find((v) => v.id === 'vendor-clamp').name,
      'Corrigido',
    );
  });

  it('lote corretivo: regenerate-code REST tem limite de 10/hora compartilhado com o MCP', async () => {
    const created = await fetch(`${WORKER_URL}/api/couple`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ person: 'leonardo' }),
    });
    assert.equal(created.status, 201);
    const { memberToken } = await created.json();
    for (let i = 0; i < 10; i++) {
      const res = await fetch(`${WORKER_URL}/api/couple/regenerate-code`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      assert.equal(res.status, 200, `regenerate ${i + 1} de 10`);
    }
    const eleventh = await fetch(`${WORKER_URL}/api/couple/regenerate-code`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    assert.equal(eleventh.status, 429, '11º regenerate REST na hora é 429');
    // Mesmo contador: o MCP também está no teto para esta central.
    const viaMcp = await callTool('central_codigo_novo', { ...CONF }, { token: memberToken });
    assert.equal(viaMcp.status, 429, 'central_codigo_novo compartilha o contador');
  });
});
