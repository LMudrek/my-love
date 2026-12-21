// E2E MCP — CRUD parametrizado das 10 coleções (fase Test as Code).
//
// Uma linha por coleção: adicionar → listar → editar → remover, com
// campos válidos do catálogo (worker/src/mcp-catalog.ts). Prova que
// toda coleção que o agente enxerga no schema realmente grava, lê,
// edita e apaga no Worker inteiro — não só as representativas do
// ciclo de vida (mcp-lifecycle.test.ts). Wedding é a exceção
// desenhada: configuração única, upsert e não removível.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { McpClient, expectStructured, expectToolError } from '../support/mcp-client.ts';
import { startLocalWorker, type LocalWorker } from '../support/local-worker.ts';

interface ItemResult {
  item: Record<string, unknown> & { id: string };
  created?: boolean;
  changed?: boolean;
}

interface ListResult {
  total: number;
  items: Array<Record<string, unknown> & { id: string }>;
}

interface CollectionCase {
  collection: string;
  campos: Record<string, unknown>;
  /** Patch não-financeiro (não pede confirmado). */
  patch: Record<string, unknown>;
  patchField: string;
  extra?: Record<string, unknown>;
}

const CASES: CollectionCase[] = [
  {
    collection: 'titles',
    campos: { title: 'Interestelar', status: 'assistido', kind: 'filme' },
    patch: { whereToWatch: 'cinema' },
    patchField: 'whereToWatch',
    extra: { marcadoPorMim: true, minhaNota: 4 },
  },
  {
    collection: 'roles',
    campos: { title: 'Jantar no centro', type: 'jantar', status: 'ideia' },
    patch: { place: 'Centro' },
    patchField: 'place',
    extra: { marcadoPorMim: true },
  },
  {
    collection: 'agenda',
    campos: { title: 'Aniversário', date: '2027-05-10', type: 'aniversario' },
    patch: { time: '19:30' },
    patchField: 'time',
  },
  {
    collection: 'vendors',
    campos: { name: 'Buffet (teste)', status: 'cotando', estimatedBRL: 15600 },
    patch: { service: 'Buffet completo' },
    patchField: 'service',
  },
  {
    collection: 'trips',
    campos: { destination: 'Salvador', status: 'desejada' },
    patch: { country: 'Brasil' },
    patchField: 'country',
  },
  {
    collection: 'incomes',
    campos: { month: '2026-12', incomeLeonardoBRL: 10000, incomeJuliaBRL: 8000 },
    patch: { savedTogetherBRL: 2000 },
    patchField: 'savedTogetherBRL',
  },
  {
    collection: 'expenses',
    campos: { title: 'Mercado', amountBRL: 350.5, date: '2026-12-21', who: 'casal' },
    patch: { title: 'Mercado da semana' },
    patchField: 'title',
  },
  {
    collection: 'wishes',
    campos: { title: 'Air fryer', who: 'casal', status: 'quero', priceBRL: 499 },
    patch: { link: 'https://example.com/air-fryer' },
    patchField: 'link',
  },
  {
    collection: 'market',
    campos: { title: 'Arroz', status: 'para-comprar' },
    patch: { quantity: '5 kg' },
    patchField: 'quantity',
  },
];

let worker: LocalWorker;
let client: McpClient;
let token: string;

before(async () => {
  worker = await startLocalWorker();
  client = new McpClient(worker.url, { ip: '203.0.113.20' });
  const central = expectStructured<{ mcpToken: string }>(
    await client.callTool('central_criar', { person: 'leonardo' }),
  );
  token = central.mcpToken;
});

after(async () => {
  await worker.close();
});

describe('CRUD das coleções via MCP', () => {
  for (const c of CASES) {
    it(`${c.collection}: adicionar → listar → editar → remover`, async () => {
      const added = expectStructured<ItemResult>(
        await client.callTool(
          'item_adicionar',
          { collection: c.collection, campos: c.campos, ...c.extra },
          { token },
        ),
      );
      const id = added.item.id;
      assert.ok(id);
      assert.ok(!('fieldAt' in added.item), 'fieldAt é do servidor, não vaza');

      const list = expectStructured<ListResult>(
        await client.callTool('colecao_listar', { collection: c.collection }, { token }),
      );
      assert.ok(list.items.some((i) => i.id === id), `${c.collection} lista o item criado`);

      // incomes.savedTogetherBRL é financeiro: patch pede confirmado.
      const needsConfirm = c.collection === 'incomes';
      const edited = expectStructured<ItemResult>(
        await client.callTool(
          'item_editar',
          {
            collection: c.collection,
            id,
            campos: c.patch,
            ...(needsConfirm ? { confirmado: true } : {}),
          },
          { token },
        ),
      );
      assert.equal(edited.changed, true);
      assert.deepEqual(edited.item[c.patchField], c.patch[c.patchField]);

      const removed = expectStructured<{ removed: boolean }>(
        await client.callTool(
          'item_remover',
          { collection: c.collection, id, confirmado: true },
          { token },
        ),
      );
      assert.equal(removed.removed, true);
      const afterRemove = expectStructured<ListResult>(
        await client.callTool('colecao_listar', { collection: c.collection }, { token }),
      );
      assert.ok(!afterRemove.items.some((i) => i.id === id));
    });
  }

  it('wedding: upsert único, financeiro pede confirmado, não é removível', async () => {
    const created = expectStructured<ItemResult>(
      await client.callTool(
        'item_adicionar',
        { collection: 'wedding', campos: { date: '2028-08-19', estimatedTotalBRL: 100000 } },
        { token },
      ),
    );
    assert.equal(created.created, true);

    const denied = await client.callTool(
      'item_adicionar',
      { collection: 'wedding', campos: { estimatedTotalBRL: 246655 } },
      { token },
    );
    assert.match(expectToolError(denied), /confirmação necessária/);

    const upsert = expectStructured<ItemResult>(
      await client.callTool(
        'item_adicionar',
        { collection: 'wedding', campos: { estimatedTotalBRL: 246655 }, confirmado: true },
        { token },
      ),
    );
    assert.equal(upsert.created, false);
    assert.equal(upsert.item['estimatedTotalBRL'], 246655);
    assert.equal(upsert.item['date'], '2028-08-19', 'upsert preserva o resto');

    const remove = await client.callTool(
      'item_remover',
      { collection: 'wedding', id: upsert.item.id, confirmado: true },
      { token },
    );
    assert.match(expectToolError(remove), /não.*remov|limpe a data/i);
  });

  it('campo inválido nomeia o campo e não escreve nada', async () => {
    const bad = await client.callTool(
      'item_adicionar',
      {
        collection: 'expenses',
        campos: { title: 'Mercado', amountBRL: -1, date: '2026-12-21', who: 'casal' },
      },
      { token },
    );
    assert.match(expectToolError(bad), /"amountBRL"/);
    const list = expectStructured<ListResult>(
      await client.callTool('colecao_listar', { collection: 'expenses' }, { token }),
    );
    assert.equal(list.total, 0);
  });
});
