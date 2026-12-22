// E2E MCP — ciclo de vida do agente (fase Test as Code).
//
// Ponta a ponta de verdade, sem rede externa: cliente MCP tipado
// (test/support/mcp-client.ts) falando HTTP/JSON-RPC com o Worker
// REAL servido localmente (test/support/local-worker.ts, D1 falso
// sobre SQLite com as migrações reais). Determinístico, sem quota,
// roda no gate de PR (npm test) e localmente em segundos.
//
// O que esta suíte prova que as outras não provam: o código do PR
// inteiro (protocolo + auth + escopo + SQL + merge) no fluxo que um
// agente real faz. O que ela NÃO prova: borda Cloudflare e o Worker
// publicado — isso é o contrato live (test/contract/) e o smoke
// pós-deploy (test/synthetic/check-mcp.mjs). Ver TESTING.md.
//
// Centrais são descartáveis por construção (banco em memória novo a
// cada run); a sessão real do casal nunca é tocada.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { McpClient, expectStructured, expectToolError } from '../support/mcp-client.ts';
import { startLocalWorker, type LocalWorker } from '../support/local-worker.ts';

interface Bootstrap {
  coupleId: string;
  code: string;
  codeExpiresAt: number;
  mcpToken: string;
  memberToken?: string;
  aviso?: string;
}

interface Joined {
  coupleId: string;
  mcpToken: string;
  memberToken?: string;
}

interface ItemResult {
  item: Record<string, unknown> & { id: string };
  created?: boolean;
  changed?: boolean;
  atualizadoEm: number;
}

interface ListResult {
  collection: string;
  total: number;
  items: Array<Record<string, unknown> & { id: string }>;
}

let worker: LocalWorker;
let client: McpClient;

before(async () => {
  worker = await startLocalWorker();
  client = new McpClient(worker.url, { ip: '203.0.113.10' });
});

after(async () => {
  await worker.close();
});

describe('descoberta e bootstrap', () => {
  it('server/discover + initialize + tools/list nas duas eras, sem session id', async () => {
    const discover = await client.discover();
    assert.equal(discover.status, 200);
    const versions = discover.json?.result?.['supportedVersions'] as string[];
    assert.ok(versions.includes('2026-07-28'), JSON.stringify(versions));
    assert.equal(discover.headers.get('Mcp-Session-Id'), null);
    assert.equal(discover.headers.get('Cache-Control'), 'no-store');

    const init = await client.initialize('2025-06-18');
    assert.equal(init.json?.result?.['protocolVersion'], '2025-06-18');
    assert.equal(init.headers.get('Mcp-Session-Id'), null);

    const list = await client.listTools({ modern: true });
    const tools = list.json?.result?.['tools'] as Array<{
      name: string;
      inputSchema: { properties: Record<string, unknown> };
    }>;
    assert.deepEqual(
      tools.map((t) => t.name).sort(),
      [
        'casamento_resumo',
        'central_codigo_novo',
        'central_criar',
        'central_entrar',
        'central_resumo',
        'colecao_listar',
        'item_adicionar',
        'item_editar',
        'item_remover',
      ],
    );
    const remover = tools.find((t) => t.name === 'item_remover');
    assert.ok(remover && 'confirmado' in remover.inputSchema.properties);
    assert.equal(list.json?.result?.['resultType'], 'complete');
  });

  it('sem token e com token inventado: mesmo 401 genérico, sem vazar dado', async () => {
    const anon = await client.callTool('central_resumo', {});
    const invented = await client.callTool(
      'central_resumo',
      {},
      { token: `mcp_${'Z'.repeat(43)}` },
    );
    assert.equal(anon.status, 401);
    assert.equal(invented.status, 401);
    assert.deepEqual(anon.json?.error, invented.json?.error);
    assert.equal(anon.json?.error?.message, 'não autorizado');
  });

  it('formatos de conector genérico autenticam; conflito e inventado recusam', async () => {
    // Regressão 21/12/2026: conector personalizado pode entregar o
    // token puro no Authorization, com Bearer repetido ou em header
    // de API key. Mesmo token, mesma validação — só o invólucro muda.
    const central = expectStructured<Bootstrap>(
      await client.callTool('central_criar', { person: 'julia' }),
    );
    const token = central.mcpToken;
    const variants: Array<Record<string, string>> = [
      { Authorization: token },
      { Authorization: `Bearer Bearer ${token}` },
      { 'x-api-key': token },
      { 'api-key': `Bearer ${token}` },
      { Authorization: `Bearer ${token}`, 'x-api-key': token },
    ];
    for (const headers of variants) {
      const res = await client.callTool('central_resumo', {}, { headers });
      assert.equal(res.status, 200, JSON.stringify(Object.keys(headers)));
    }
    const conflict = await client.callTool(
      'central_resumo',
      {},
      { headers: { Authorization: `Bearer ${token}`, 'x-api-key': `mcp_${'Z'.repeat(43)}` } },
    );
    assert.equal(conflict.status, 401, 'headers divergentes recusam, nunca escolhem');
    const invented = await client.callTool(
      'central_resumo',
      {},
      { headers: { 'x-api-key': `mcp_${'Z'.repeat(43)}` } },
    );
    assert.equal(invented.status, 401);
    assert.equal(invented.json?.error?.message, 'não autorizado');
  });

  it('código errado é erro genérico (não distingue inexistente de expirado)', async () => {
    const wrong = await client.callTool('central_entrar', {
      code: 'ZZZZ2345',
      person: 'julia',
    });
    assert.match(expectToolError(wrong), /central não encontrada ou código expirado/);
  });
});

describe('ciclo de vida do agente numa central', () => {
  let central: Bootstrap;
  let julia: Joined;
  let titleId: string;
  let leitura: { id: string; token: string; scopes: string[] };
  let escrita: { id: string; token: string; scopes: string[] };

  it('criar central via MCP devolve código + mcpToken que já trabalha', async () => {
    central = expectStructured<Bootstrap>(
      await client.callTool('central_criar', { person: 'leonardo' }),
    );
    assert.match(central.code, /^[A-Z2-9]{8}$/);
    assert.match(central.mcpToken, /^mcp_[A-Za-z0-9_-]{43}$/);
    assert.ok(central.codeExpiresAt > Date.now());
    assert.equal(typeof central.memberToken, 'string', 'dual-accept legado presente');

    const resumo = expectStructured<{ person: string; counts: Record<string, number> }>(
      await client.callTool('central_resumo', {}, { token: central.mcpToken }),
    );
    assert.equal(resumo.person, 'leonardo');
    assert.equal(resumo.counts['titles'], 0);

    // Bootstrap é leitura+escrita: adiciona título com voto e nota.
    const added = expectStructured<ItemResult>(
      await client.callTool(
        'item_adicionar',
        {
          collection: 'titles',
          campos: { title: 'Duna 2', status: 'assistido' },
          marcadoPorMim: true,
          minhaNota: 5,
        },
        { token: central.mcpToken },
      ),
    );
    titleId = added.item.id;
    assert.deepEqual(added.item['wantedBy'], ['leonardo']);
    assert.equal(added.item['ratingLeonardo'], 5);
  });

  it('entrar com código como Júlia: token dela vota/nota só por ela', async () => {
    julia = expectStructured<Joined>(
      await client.callTool('central_entrar', { code: central.code, person: 'julia' }),
    );
    assert.equal(julia.coupleId, central.coupleId);
    assert.match(julia.mcpToken, /^mcp_/);

    const marked = expectStructured<ItemResult>(
      await client.callTool(
        'item_editar',
        { collection: 'titles', id: titleId, campos: {}, marcadoPorMim: true, minhaNota: 4 },
        { token: julia.mcpToken },
      ),
    );
    assert.deepEqual([...(marked.item['wantedBy'] as string[])].sort(), ['julia', 'leonardo']);
    assert.equal(marked.item['ratingJulia'], 4);
    assert.equal(marked.item['ratingLeonardo'], 5, 'nota do Leo intacta');

    const unmarked = expectStructured<ItemResult>(
      await client.callTool(
        'item_editar',
        { collection: 'titles', id: titleId, campos: {}, marcadoPorMim: false, minhaNota: null },
        { token: central.mcpToken },
      ),
    );
    assert.deepEqual(unmarked.item['wantedBy'], ['julia']);
    assert.ok(!('ratingLeonardo' in unmarked.item));
    assert.equal(unmarked.item['ratingJulia'], 4);
  });

  it('humano emite token leitura e escrita; listagem nunca mostra o valor', async () => {
    const issue = async (label: string, scopes: string[]) => {
      const res = await client.rest('/api/mcp-tokens', {
        method: 'POST',
        token: central.memberToken,
        body: { label, scopes, validityDays: 30 },
      });
      assert.equal(res.status, 201, JSON.stringify(res.json));
      assert.equal(res.headers.get('cache-control'), 'no-store');
      return res.json as unknown as { id: string; token: string; scopes: string[] };
    };
    leitura = await issue('Agente leitura (teste)', ['leitura']);
    escrita = await issue('Agente escrita (teste)', ['escrita']);
    assert.match(leitura.token, /^mcp_[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(leitura.scopes, ['leitura']);

    const list = await client.rest('/api/mcp-tokens', { token: central.memberToken });
    assert.equal(list.status, 200);
    const serialized = JSON.stringify(list.json);
    assert.ok(!serialized.includes(leitura.token), 'valor nunca na listagem');
    assert.ok(!serialized.includes('token_hash') && !serialized.includes('tokenHash'));
  });

  it('leitura lê e não escreve; escrita escreve, lê e não gera código', async () => {
    const list = expectStructured<ListResult>(
      await client.callTool('colecao_listar', { collection: 'titles' }, { token: leitura.token }),
    );
    assert.equal(list.total, 1);

    const denied = await client.callTool(
      'item_adicionar',
      { collection: 'market', campos: { title: 'Café', status: 'para-comprar' } },
      { token: leitura.token },
    );
    assert.match(expectToolError(denied), /escopo insuficiente.*"escrita"/);

    const codeDenied = await client.callTool(
      'central_codigo_novo',
      { confirmado: true },
      { token: escrita.token },
    );
    assert.match(expectToolError(codeDenied), /member-only/);

    const added = expectStructured<ItemResult>(
      await client.callTool(
        'item_adicionar',
        { collection: 'market', campos: { title: 'Café', status: 'para-comprar' } },
        { token: escrita.token },
      ),
    );
    assert.equal(added.item['title'], 'Café');
    const market = expectStructured<ListResult>(
      await client.callTool('colecao_listar', { collection: 'market' }, { token: escrita.token }),
    );
    assert.equal(market.total, 1, 'escrita implica leitura; negação não escreveu');
  });

  it('fornecedor com quem-pagou/estimativa + casamento_resumo fecha as contas', async () => {
    expectStructured<ItemResult>(
      await client.callTool(
        'item_adicionar',
        {
          collection: 'vendors',
          campos: {
            name: 'Foto (teste)',
            status: 'fechado',
            totalBRL: 16000,
            paidBRL: 4800,
            paidByLeonardoBRL: 2400,
            paidByJuliaBRL: 2400,
            estimatedBRL: 15000,
            dueDate: '2020-01-01',
          },
        },
        { token: escrita.token },
      ),
    );
    expectStructured<ItemResult>(
      await client.callTool(
        'item_adicionar',
        { collection: 'wedding', campos: { date: '2028-08-19', estimatedTotalBRL: 246655 } },
        { token: escrita.token },
      ),
    );

    const wedding = expectStructured<{
      totalBRL: number;
      paidBRL: number;
      remainingBRL: number;
      paidBy: { leonardoBRL: number; juliaBRL: number };
      deadlines: Array<{ overdue: boolean }>;
    }>(await client.callTool('casamento_resumo', {}, { token: leitura.token }));
    assert.equal(wedding.totalBRL, 16000);
    assert.equal(wedding.paidBRL, 4800);
    assert.equal(wedding.remainingBRL, 11200);
    assert.equal(wedding.paidBy.leonardoBRL, 2400);
    assert.equal(wedding.paidBy.juliaBRL, 2400);
    assert.equal(wedding.deadlines.length, 1);
    assert.equal(wedding.deadlines[0]?.overdue, true);

    const resumo = expectStructured<{ weddingDate: string; weddingDaysRemaining: number }>(
      await client.callTool('central_resumo', {}, { token: leitura.token }),
    );
    assert.equal(resumo.weddingDate, '2028-08-19');
    assert.ok(resumo.weddingDaysRemaining > 0);
  });

  it('confirmado/preview: financeiro e remoção sem confirmar não escrevem', async () => {
    const vendors = expectStructured<ListResult>(
      await client.callTool('colecao_listar', { collection: 'vendors' }, { token: escrita.token }),
    );
    const vendorId = vendors.items[0]?.id as string;

    const denied = await client.callTool(
      'item_editar',
      { collection: 'vendors', id: vendorId, campos: { paidBRL: 5000 } },
      { token: escrita.token },
    );
    const preview = expectToolError(denied);
    assert.match(preview, /confirmação necessária/);
    assert.match(preview, /Foto \(teste\)/);

    const simulated = expectStructured<{ simulacao: boolean; changed: boolean }>(
      await client.callTool(
        'item_editar',
        { collection: 'vendors', id: vendorId, campos: { paidBRL: 5000 }, simular: true },
        { token: escrita.token },
      ),
    );
    assert.equal(simulated.simulacao, true);
    assert.equal(simulated.changed, false);

    const afterPreview = expectStructured<ListResult>(
      await client.callTool('colecao_listar', { collection: 'vendors' }, { token: leitura.token }),
    );
    assert.equal(afterPreview.items[0]?.['paidBRL'], 4800, 'preview/simulação não escreveu');

    const edited = expectStructured<ItemResult>(
      await client.callTool(
        'item_editar',
        { collection: 'vendors', id: vendorId, campos: { paidBRL: 5000 }, confirmado: true },
        { token: escrita.token },
      ),
    );
    assert.equal(edited.item['paidBRL'], 5000);

    const removeDenied = await client.callTool(
      'item_remover',
      { collection: 'vendors', id: vendorId },
      { token: escrita.token },
    );
    assert.match(expectToolError(removeDenied), /confirmação necessária/);
    const removed = expectStructured<{ removed: boolean }>(
      await client.callTool(
        'item_remover',
        { collection: 'vendors', id: vendorId, confirmado: true },
        { token: escrita.token },
      ),
    );
    assert.equal(removed.removed, true);
  });

  it('revogar vale na chamada seguinte: 401 igual ao de token inventado', async () => {
    const invented = await client.callTool(
      'central_resumo',
      {},
      { token: `mcp_${'Z'.repeat(43)}` },
    );
    const revoked = await client.rest(`/api/mcp-tokens/${leitura.id}`, {
      method: 'DELETE',
      token: central.memberToken,
    });
    assert.equal(revoked.status, 204);
    const after = await client.callTool('central_resumo', {}, { token: leitura.token });
    assert.equal(after.status, 401);
    assert.deepEqual(after.json?.error, invented.json?.error);
    // O de escrita segue vivo: revogação é por token, não por central.
    const alive = expectStructured<{ person: string }>(
      await client.callTool('central_resumo', {}, { token: escrita.token }),
    );
    assert.equal(alive.person, 'leonardo');
  });

  it('interop MCP ↔ /api/sync nos dois sentidos, tombstone não ressuscita', async () => {
    // MCP → sync: título criado pelo agente aparece no GET do aparelho.
    const sync = await client.rest('/api/sync', { token: central.memberToken });
    assert.equal(sync.status, 200);
    const titles = sync.json['titles'] as Array<{ id: string }>;
    assert.ok(titles.some((t) => t.id === titleId));

    // Sync → MCP: item do PUT do aparelho aparece na listagem da tool.
    const now = Date.now();
    const state = sync.json as Record<string, unknown>;
    (state['market'] as Array<Record<string, unknown>>).push({
      id: 'mercado-do-aparelho',
      title: 'Leite',
      quantity: '1 caixa',
      note: '',
      status: 'para-comprar',
      createdAt: now,
      updatedAt: now,
      fieldAt: { title: now, quantity: now, note: now, status: now },
    });
    const put = await client.rest('/api/sync', {
      method: 'PUT',
      token: central.memberToken,
      body: state,
    });
    assert.equal(put.status, 200);
    const market = expectStructured<ListResult>(
      await client.callTool('colecao_listar', { collection: 'market' }, { token: escrita.token }),
    );
    assert.ok(market.items.some((i) => i.id === 'mercado-do-aparelho'));

    // Remover via MCP grava tombstone: some do sync e não volta.
    expectStructured(
      await client.callTool(
        'item_remover',
        { collection: 'market', id: 'mercado-do-aparelho', confirmado: true },
        { token: escrita.token },
      ),
    );
    const syncAfter = await client.rest('/api/sync', { token: central.memberToken });
    const marketAfter = syncAfter.json['market'] as Array<{ id: string }>;
    const deleted = syncAfter.json['deleted'] as Array<{ id: string; kind: string }>;
    assert.ok(!marketAfter.some((i) => i.id === 'mercado-do-aparelho'));
    assert.ok(deleted.some((d) => d.id === 'mercado-do-aparelho' && d.kind === 'market'));
  });
});

describe('isolamento entre duas centrais', () => {
  it('central B não vê, não edita e não remove item da central A', async () => {
    const a = expectStructured<Bootstrap>(
      await client.callTool('central_criar', { person: 'leonardo' }),
    );
    const added = expectStructured<ItemResult>(
      await client.callTool(
        'item_adicionar',
        { collection: 'titles', campos: { title: 'Só da A' } },
        { token: a.mcpToken },
      ),
    );
    const bClient = new McpClient(worker.url, { ip: '203.0.113.11' });
    const b = expectStructured<Bootstrap>(
      await bClient.callTool('central_criar', { person: 'julia' }),
    );

    const listB = expectStructured<ListResult>(
      await bClient.callTool('colecao_listar', { collection: 'titles' }, { token: b.mcpToken }),
    );
    assert.equal(listB.total, 0);

    const editFromB = await bClient.callTool(
      'item_editar',
      { collection: 'titles', id: added.item.id, campos: { title: 'Invadido' } },
      { token: b.mcpToken },
    );
    assert.match(expectToolError(editFromB), /não encontrado/);

    const removeFromB = await bClient.callTool(
      'item_remover',
      { collection: 'titles', id: added.item.id, confirmado: true },
      { token: b.mcpToken },
    );
    assert.match(expectToolError(removeFromB), /não encontrado/);

    const listA = expectStructured<ListResult>(
      await client.callTool('colecao_listar', { collection: 'titles' }, { token: a.mcpToken }),
    );
    assert.equal(listA.items[0]?.['title'], 'Só da A', 'item da A intacto');
  });
});

describe('versão de sync e pull condicional (performance/quota)', () => {
  it('escrita MCP sobe a versão: pull com ETag velho vem completo, com novo é 304', async () => {
    const boot = expectStructured<Bootstrap>(
      await client.callTool('central_criar', { person: 'leonardo' }),
    );
    assert.ok(boot.memberToken);
    const pull = await client.rest('/api/sync', { token: boot.memberToken });
    assert.equal(pull.status, 200);
    const etagBefore = pull.headers.get('etag');
    assert.match(etagBefore ?? '', /^"v\d+"$/);

    const unchanged = await client.rest('/api/sync', {
      token: boot.memberToken,
      headers: { 'If-None-Match': etagBefore as string },
    });
    assert.equal(unchanged.status, 304);

    expectStructured(
      await client.callTool(
        'item_adicionar',
        { collection: 'titles', campos: { title: 'Via agente' } },
        { token: boot.mcpToken },
      ),
    );

    // O aparelho com a versão velha recebe o estado completo (a
    // escrita do agente não fica escondida atrás de um 304).
    const stale = await client.rest('/api/sync', {
      token: boot.memberToken,
      headers: { 'If-None-Match': etagBefore as string },
    });
    assert.equal(stale.status, 200);
    const titles = stale.json['titles'] as Array<{ title: string }>;
    assert.ok(titles.some((t) => t.title === 'Via agente'));
    const etagAfter = stale.headers.get('etag');
    assert.notEqual(etagAfter, etagBefore);

    const fresh = await client.rest('/api/sync', {
      token: boot.memberToken,
      headers: { 'If-None-Match': etagAfter as string },
    });
    assert.equal(fresh.status, 304);
  });
});
