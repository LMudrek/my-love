// Passos dos cenários MCP (test/bdd/features/mcp.feature): o agente
// fala com os handlers reais das tools, com estado em memória e
// sanitizadores reais. O protocolo e o Worker inteiro são provados em
// unit (mcp-protocol) e no contrato local (worker-mcp).
import assert from 'node:assert/strict';
import { dispatchTool, emptySyncState } from '../../../worker/src/mcp-tools.ts';
import { TOOLS } from '../../../worker/src/mcp-catalog.ts';
import { SANITIZERS } from '../../../worker/src/validation.ts';

function world(ctx) {
  if (!ctx.mcp) {
    const state = emptySyncState();
    const members = new Map();
    let seq = 0;
    const deps = {
      createCouple: async (person) => {
        members.set('tok-leo', { coupleId: 'central', person });
        return {
          status: 201,
          kind: 'ok',
          data: {
            coupleId: 'central',
            code: 'ABCD2345',
            codeExpiresAt: 999,
            memberToken: 'tok-leo',
            mcpToken: `mcp_${'B'.repeat(43)}`,
          },
        };
      },
      joinCouple: async (code, person) => {
        if (code !== 'ABCD2345') return { status: 404, kind: 'not_found' };
        members.set('tok-ju', { coupleId: 'central', person });
        return {
          status: 200,
          kind: 'ok',
          data: { coupleId: 'central', memberToken: 'tok-ju', mcpToken: `mcp_${'C'.repeat(43)}` },
        };
      },
      regenerateCode: async () => ({
        status: 200,
        kind: 'ok',
        data: { code: 'EFGH2345', codeExpiresAt: 999 },
      }),
      authMember: async (token) => members.get(token) ?? null,
      authMcpToken: async (token) =>
        token === `mcp_${'L'.repeat(43)}`
          ? {
              coupleId: 'central',
              person: 'leonardo',
              scopes: new Set(['leitura']),
              tokenId: 'tok-leitura',
            }
          : null,
      readState: async () => JSON.parse(JSON.stringify(state)),
      mergeStates: (local) => JSON.parse(JSON.stringify(local)),
      writeStateDiff: async (_coupleId, _before, after) => {
        Object.assign(state, JSON.parse(JSON.stringify(after)));
      },
      sanitize: (collection, item) => SANITIZERS[collection](item),
      checkRateLimit: async () => true,
      now: () => 1_000_000 + seq,
      newId: () => `item-${++seq}`,
      today: () => '2026-12-21',
    };
    ctx.mcp = {
      state,
      deps,
      call: (name, args = {}, token = null) =>
        dispatchTool(deps, name, args, {
          authorization: token ? `Bearer ${token}` : null,
          ip: '203.0.113.7',
        }),
      last: null,
      titleId: null,
    };
  }
  return ctx.mcp;
}

async function seedTitle(w) {
  await w.call('central_criar', { person: 'leonardo' });
  const added = await w.call(
    'item_adicionar',
    { collection: 'titles', campos: { title: 'Duna 2' }, marcadoPorMim: true },
    'tok-leo',
  );
  w.titleId = added.structured.item.id;
}

export const steps = [
  {
    match: /^que um agente sem credencial lista as tools do servidor MCP$/,
    fn: async (ctx) => {
      world(ctx);
      assert.equal(TOOLS.length, 9);
    },
  },
  {
    match: /^ele cria uma central para Leonardo$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call('central_criar', { person: 'leonardo' });
    },
  },
  {
    match: /^ele recebe código de convite e token de membro com aviso de guarda$/,
    fn: async (ctx) => {
      const w = world(ctx);
      assert.equal(w.last.kind, 'ok');
      assert.equal(w.last.structured.code, 'ABCD2345');
      assert.match(w.last.structured.aviso, /Authorization/);
    },
  },
  {
    match: /^ele adiciona o título "Duna 2" marcado por Leonardo$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call(
        'item_adicionar',
        { collection: 'titles', campos: { title: 'Duna 2' }, marcadoPorMim: true },
        'tok-leo',
      );
      w.titleId = w.last.structured.item.id;
    },
  },
  {
    match: /^a listagem de títulos mostra "Duna 2" marcado por Leonardo$/,
    fn: async (ctx) => {
      const w = world(ctx);
      const list = await w.call('colecao_listar', { collection: 'titles' }, 'tok-leo');
      assert.equal(list.structured.items[0].title, 'Duna 2');
      assert.deepEqual(list.structured.items[0].wantedBy, ['leonardo']);
    },
  },
  {
    match: /^que existe uma central com o título "Duna 2" marcado por Leonardo$/,
    fn: async (ctx) => {
      await seedTitle(world(ctx));
    },
  },
  {
    match: /^o agente da Júlia entra com o código de convite$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call('central_entrar', { code: 'ABCD2345', person: 'julia' });
      assert.equal(w.last.kind, 'ok');
    },
  },
  {
    match: /^ela marca "Duna 2" pela tool de edição$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call(
        'item_editar',
        { collection: 'titles', id: w.titleId, campos: {}, marcadoPorMim: true },
        'tok-ju',
      );
    },
  },
  {
    match: /^o título fica marcado pelos dois$/,
    fn: async (ctx) => {
      const w = world(ctx);
      assert.deepEqual(w.last.structured.item.wantedBy.sort(), ['julia', 'leonardo']);
    },
  },
  {
    match: /^Leonardo desmarca "Duna 2" pela tool de edição$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call(
        'item_editar',
        { collection: 'titles', id: w.titleId, campos: {}, marcadoPorMim: false },
        'tok-leo',
      );
    },
  },
  {
    match: /^o título continua marcado só pela Júlia$/,
    fn: async (ctx) => {
      const w = world(ctx);
      assert.deepEqual(w.last.structured.item.wantedBy, ['julia']);
    },
  },
  {
    match: /^que existe uma central com dados$/,
    fn: async (ctx) => {
      await seedTitle(world(ctx));
    },
  },
  {
    match: /^um agente sem token pede o resumo da central$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call('central_resumo');
    },
  },
  {
    match: /^o servidor responde não autorizado sem revelar dado nenhum$/,
    fn: async (ctx) => {
      const w = world(ctx);
      assert.equal(w.last.kind, 'unauthorized');
      assert.equal(w.last.structured, undefined);
    },
  },
  {
    match: /^um agente com token inventado tenta adicionar um item$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call(
        'item_adicionar',
        { collection: 'market', campos: { title: 'Café', status: 'para-comprar' } },
        'token-inventado',
      );
    },
  },
  {
    match: /^o servidor responde não autorizado e nada é escrito$/,
    fn: async (ctx) => {
      const w = world(ctx);
      assert.equal(w.last.kind, 'unauthorized');
      assert.equal(w.state.market.length, 0);
    },
  },
  {
    match: /^um agente tenta entrar com um código que não existe$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call('central_entrar', { code: 'ZZZZ2345', person: 'julia' });
    },
  },
  {
    match: /^ele vê "central não encontrada ou código expirado"$/,
    fn: async (ctx) => {
      const w = world(ctx);
      assert.equal(w.last.kind, 'tool_error');
      assert.equal(w.last.message, 'central não encontrada ou código expirado');
    },
  },
  {
    match: /^que o agente de Leonardo está autenticado na central$/,
    fn: async (ctx) => {
      const w = world(ctx);
      if (!w.titleId) await seedTitle(w);
    },
  },
  {
    match: /^ele adiciona um gasto com valor negativo$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call(
        'item_adicionar',
        {
          collection: 'expenses',
          campos: { title: 'Mercado', amountBRL: -10, date: '2026-12-21', who: 'casal' },
        },
        'tok-leo',
      );
    },
  },
  {
    match: /^a tool recusa nomeando o campo do valor$/,
    fn: async (ctx) => {
      const w = world(ctx);
      assert.equal(w.last.kind, 'tool_error');
      assert.match(w.last.message, /"amountBRL"/);
    },
  },
  {
    match: /^nenhum gasto é gravado$/,
    fn: async (ctx) => {
      assert.equal(world(ctx).state.expenses.length, 0);
    },
  },
  {
    match: /^nenhuma tool apaga a central inteira$/,
    fn: async () => {
      assert.ok(!TOOLS.some((t) => /apagar|excluir_tudo|clear/.test(t.name)));
      assert.equal(TOOLS.length, 9);
    },
  },
  {
    match: /^ele tenta remover a configuração do casamento$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call(
        'item_remover',
        { collection: 'wedding', id: 'casamento-data' },
        'tok-leo',
      );
    },
  },
  {
    match: /^a tool recusa e orienta a limpar a data pela edição$/,
    fn: async (ctx) => {
      const w = world(ctx);
      assert.equal(w.last.kind, 'tool_error');
      assert.match(w.last.message, /item_editar/);
    },
  },
  {
    match: /^um token MCP só de leitura do Leonardo$/,
    fn: async (ctx) => {
      world(ctx).leituraToken = `mcp_${'L'.repeat(43)}`;
    },
  },
  {
    match: /^o agente de leitura lista os títulos$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call('colecao_listar', { collection: 'titles' }, w.leituraToken);
    },
  },
  {
    match: /^ele vê "Duna 2"$/,
    fn: async (ctx) => {
      const w = world(ctx);
      assert.equal(w.last.kind, 'ok');
      assert.equal(w.last.structured.items[0].title, 'Duna 2');
    },
  },
  {
    match: /^ele tenta adicionar um título$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call(
        'item_adicionar',
        { collection: 'titles', campos: { title: 'Outro filme' } },
        w.leituraToken,
      );
    },
  },
  {
    match: /^ele tenta gerar um código novo$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call('central_codigo_novo', { confirmado: true }, w.leituraToken);
    },
  },
  {
    match: /^a tool recusa por escopo insuficiente e nada é escrito$/,
    fn: async (ctx) => {
      const w = world(ctx);
      assert.equal(w.last.kind, 'scope_denied');
      assert.equal(w.state.titles.length, 1);
    },
  },
  {
    match: /^Leonardo pede para remover "Duna 2" sem confirmar$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call(
        'item_remover',
        { collection: 'titles', id: w.titleId },
        'tok-leo',
      );
    },
  },
  {
    match: /^a tool devolve o preview e o título continua lá$/,
    fn: async (ctx) => {
      const w = world(ctx);
      assert.equal(w.last.kind, 'tool_error');
      assert.match(w.last.message, /Preview/);
      assert.match(w.last.message, /Duna 2/);
      assert.equal(w.state.titles.length, 1);
    },
  },
  {
    match: /^ele confirma a remoção$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.last = await w.call(
        'item_remover',
        { collection: 'titles', id: w.titleId, confirmado: true },
        'tok-leo',
      );
      assert.equal(w.last.kind, 'ok');
    },
  },
  {
    match: /^o título some da listagem$/,
    fn: async (ctx) => {
      const w = world(ctx);
      const list = await w.call('colecao_listar', { collection: 'titles' }, 'tok-leo');
      assert.equal(list.structured.total, 0);
    },
  },
];
