// Passos do ciclo E2E do agente MCP (test/bdd/features/mcp-e2e.feature):
// cliente MCP real (test/support/mcp-client.ts) contra o Worker real
// local (test/support/local-worker.ts). Um Worker por processo do
// runner (banco em memória); cada cenário cria sua central descartável
// com IP de teste próprio para o rate limit não vazar entre cenários.
import assert from 'node:assert/strict';
import { McpClient, expectStructured, expectToolError } from '../../support/mcp-client.ts';
import { startLocalWorker } from '../../support/local-worker.ts';

let workerPromise = null;
let scenarioSeq = 0;

async function world(ctx) {
  if (!ctx.mcpE2e) {
    workerPromise ??= startLocalWorker();
    const worker = await workerPromise;
    scenarioSeq += 1;
    ctx.mcpE2e = {
      client: new McpClient(worker.url, { ip: `203.0.113.${100 + scenarioSeq}` }),
      central: null,
      leitura: null,
      titleId: null,
      other: null,
      lastError: null,
    };
  }
  return ctx.mcpE2e;
}

async function createCentralWithTitle(w) {
  w.central = expectStructured(
    await w.client.callTool('central_criar', { person: 'leonardo' }),
  );
  const added = expectStructured(
    await w.client.callTool(
      'item_adicionar',
      { collection: 'titles', campos: { title: 'Duna 2', status: 'assistido' } },
      { token: w.central.mcpToken },
    ),
  );
  w.titleId = added.item.id;
}

export const steps = [
  {
    match: /^que um agente descobre o servidor MCP e lista as 9 tools$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const discover = await w.client.discover();
      assert.equal(discover.status, 200);
      const list = await w.client.listTools({ modern: true });
      assert.equal(list.json.result.tools.length, 9);
    },
  },
  {
    match: /^ele cria uma central para Leonardo pelo MCP$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      w.central = expectStructured(
        await w.client.callTool('central_criar', { person: 'leonardo' }),
      );
    },
  },
  {
    match: /^ele recebe código de convite e token MCP de escrita$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      assert.match(w.central.code, /^[A-Z2-9]{8}$/);
      assert.match(w.central.mcpToken, /^mcp_/);
      const added = expectStructured(
        await w.client.callTool(
          'item_adicionar',
          { collection: 'market', campos: { title: 'Café', status: 'para-comprar' } },
          { token: w.central.mcpToken },
        ),
      );
      assert.equal(added.item.title, 'Café', 'bootstrap escreve');
    },
  },
  {
    match: /^o humano emite um token MCP só de leitura$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const res = await w.client.rest('/api/mcp-tokens', {
        method: 'POST',
        token: w.central.memberToken,
        body: { label: 'Agente leitura (BDD)', scopes: ['leitura'] },
      });
      assert.equal(res.status, 201);
      w.leitura = res.json;
    },
  },
  {
    match: /^o agente de leitura vê o resumo e não consegue escrever$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const resumo = expectStructured(
        await w.client.callTool('central_resumo', {}, { token: w.leitura.token }),
      );
      assert.equal(resumo.person, 'leonardo');
      const denied = await w.client.callTool(
        'item_adicionar',
        { collection: 'market', campos: { title: 'Leite', status: 'para-comprar' } },
        { token: w.leitura.token },
      );
      assert.match(expectToolError(denied), /escopo insuficiente/);
    },
  },
  {
    match: /^o humano revoga o token de leitura$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const res = await w.client.rest(`/api/mcp-tokens/${w.leitura.id}`, {
        method: 'DELETE',
        token: w.central.memberToken,
      });
      assert.equal(res.status, 204);
    },
  },
  {
    match: /^a chamada seguinte do agente de leitura é não autorizada$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const after = await w.client.callTool(
        'central_resumo',
        {},
        { token: w.leitura.token },
      );
      assert.equal(after.status, 401);
      assert.equal(after.json.error.message, 'não autorizado');
    },
  },
  {
    match: /^que existe uma central criada pelo agente com o título "Duna 2"$/,
    fn: async (ctx) => {
      await createCentralWithTitle(await world(ctx));
    },
  },
  {
    match: /^o agente pede para remover "Duna 2" sem confirmar$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const denied = await w.client.callTool(
        'item_remover',
        { collection: 'titles', id: w.titleId },
        { token: w.central.mcpToken },
      );
      w.lastError = expectToolError(denied);
    },
  },
  {
    match: /^ele recebe o preview e o título continua lá$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      assert.match(w.lastError, /confirmação necessária/);
      assert.match(w.lastError, /Duna 2/);
      const list = expectStructured(
        await w.client.callTool(
          'colecao_listar',
          { collection: 'titles' },
          { token: w.central.mcpToken },
        ),
      );
      assert.equal(list.total, 1);
    },
  },
  {
    match: /^o agente confirma a remoção ponta a ponta$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const removed = expectStructured(
        await w.client.callTool(
          'item_remover',
          { collection: 'titles', id: w.titleId, confirmado: true },
          { token: w.central.mcpToken },
        ),
      );
      assert.equal(removed.removed, true);
    },
  },
  {
    match: /^o título some da listagem e do sync do aparelho$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const list = expectStructured(
        await w.client.callTool(
          'colecao_listar',
          { collection: 'titles' },
          { token: w.central.mcpToken },
        ),
      );
      assert.equal(list.total, 0);
      const sync = await w.client.rest('/api/sync', { token: w.central.memberToken });
      assert.ok(!sync.json.titles.some((t) => t.id === w.titleId));
      assert.ok(sync.json.deleted.some((d) => d.id === w.titleId && d.kind === 'title'));
    },
  },
  {
    match: /^o aparelho do Leonardo vê "Duna 2" no sync$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const sync = await w.client.rest('/api/sync', { token: w.central.memberToken });
      assert.ok(sync.json.titles.some((t) => t.id === w.titleId && t.title === 'Duna 2'));
    },
  },
  {
    match: /^o aparelho adiciona "Café" no mercado pelo sync$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const sync = await w.client.rest('/api/sync', { token: w.central.memberToken });
      const now = Date.now();
      sync.json.market.push({
        id: 'cafe-do-aparelho',
        title: 'Café',
        quantity: '1 pacote',
        note: '',
        status: 'para-comprar',
        createdAt: now,
        updatedAt: now,
        fieldAt: { title: now, quantity: now, note: now, status: now },
      });
      const put = await w.client.rest('/api/sync', {
        method: 'PUT',
        token: w.central.memberToken,
        body: sync.json,
      });
      assert.equal(put.status, 200);
    },
  },
  {
    match: /^o agente lista "Café" no mercado pela tool$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const list = expectStructured(
        await w.client.callTool(
          'colecao_listar',
          { collection: 'market' },
          { token: w.central.mcpToken },
        ),
      );
      assert.ok(list.items.some((i) => i.title === 'Café'));
    },
  },
  {
    match: /^que existem duas centrais criadas por agentes diferentes$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      await createCentralWithTitle(w);
      w.other = expectStructured(
        await w.client.callTool('central_criar', { person: 'julia' }),
      );
    },
  },
  {
    match: /^o agente da segunda tenta editar um título da primeira$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const denied = await w.client.callTool(
        'item_editar',
        { collection: 'titles', id: w.titleId, campos: { title: 'Invadido' } },
        { token: w.other.mcpToken },
      );
      w.lastError = expectToolError(denied);
    },
  },
  {
    match: /^a tool responde que o item não foi encontrado$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      assert.match(w.lastError, /não encontrado/);
    },
  },
  {
    match: /^o título da primeira continua intacto$/,
    fn: async (ctx) => {
      const w = await world(ctx);
      const list = expectStructured(
        await w.client.callTool(
          'colecao_listar',
          { collection: 'titles' },
          { token: w.central.mcpToken },
        ),
      );
      assert.equal(list.items[0].title, 'Duna 2');
    },
  },
];
