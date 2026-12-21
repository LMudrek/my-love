// Handlers das tools MCP (T4, REQ-MCP-10..29) com dependências falsas:
// estado em memória por central, sanitizadores reais, merge simplificado
// (o merge real é provado no contrato contra o Worker local).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dispatchTool, emptySyncState } from '../../worker/src/mcp-tools.ts';
import { SANITIZERS } from '../../worker/src/validation.ts';

function makeWorld() {
  const states = new Map();
  const members = new Map([
    ['tok-leo', { coupleId: 'central-a', person: 'leonardo' }],
    ['tok-ju', { coupleId: 'central-a', person: 'julia' }],
    ['tok-outra', { coupleId: 'central-b', person: 'julia' }],
  ]);
  const limits = new Map();
  const writes = [];
  // Tokens MCP falsos: valor -> linha (casal, pessoa, escopos, id).
  const mcpTokens = new Map();
  let mcpSeq = 0;
  const addMcpToken = ({ person = 'leonardo', scopes = ['leitura'], coupleId = 'central-a' } = {}) => {
    mcpSeq += 1;
    const token = `mcp_${String(mcpSeq).padStart(43, 'A')}`;
    mcpTokens.set(token, {
      coupleId,
      person,
      scopes: new Set(scopes),
      tokenId: `tok-mcp-${mcpSeq}`,
    });
    return token;
  };
  let seq = 0;
  let clock = 1_000_000;
  const deps = {
    createCouple: async (person) =>
      person === 'leonardo' || person === 'julia'
        ? {
            status: 201,
            kind: 'ok',
            data: {
              coupleId: 'central-nova',
              code: 'ABCD2345',
              codeExpiresAt: 999,
              memberToken: 'tok-novo',
              mcpToken: `mcp_${'B'.repeat(43)}`,
            },
          }
        : { status: 400, kind: 'invalid' },
    joinCouple: async (code, person) => {
      if (person !== 'leonardo' && person !== 'julia') return { status: 400, kind: 'invalid' };
      // Espelho do núcleo real: código malformado é 'invalid' (não
      // conta nos limites do join; conta no de protocolo).
      if (typeof code !== 'string' || !/^[A-Z2-9]{6,8}$/.test(code)) {
        return { status: 400, kind: 'invalid' };
      }
      if (code === 'ABCD2345') {
        return {
          status: 200,
          kind: 'ok',
          data: { coupleId: 'central-a', memberToken: 'tok-ju', mcpToken: `mcp_${'C'.repeat(43)}` },
        };
      }
      return { status: 404, kind: 'not_found' };
    },
    // Espelho do núcleo real: limite de 10/hora por central dentro do
    // regenerateCodeCore, compartilhado entre REST e MCP.
    regenerateCode: async (coupleId) => {
      const key = `mcp-code|${coupleId}`;
      const count = (limits.get(key) ?? 0) + 1;
      limits.set(key, count);
      if (count > 10) return { status: 429, kind: 'rate_limited' };
      return {
        status: 200,
        kind: 'ok',
        data: { code: 'EFGH2345', codeExpiresAt: 123 },
      };
    },
    authMember: async (token) => members.get(token) ?? null,
    authMcpToken: async (token) => mcpTokens.get(token) ?? null,
    readState: async (coupleId) => {
      if (!states.has(coupleId)) states.set(coupleId, emptySyncState());
      return JSON.parse(JSON.stringify(states.get(coupleId)));
    },
    mergeStates: (local) => {
      const merged = JSON.parse(JSON.stringify(local));
      const kept = new Set();
      for (const [key, list] of Object.entries(merged)) {
        if (key !== 'deleted') for (const item of list) kept.add(item.id);
      }
      merged.deleted = merged.deleted.filter((d) => !kept.has(d.id));
      return merged;
    },
    writeStateDiff: async (coupleId, before, after) => {
      writes.push({ coupleId, before, after });
      states.set(coupleId, JSON.parse(JSON.stringify(after)));
    },
    sanitize: (collection, item) => SANITIZERS[collection](item),
    checkRateLimit: async (key, max) => {
      const count = (limits.get(key) ?? 0) + 1;
      limits.set(key, count);
      return count <= max;
    },
    now: () => clock,
    newId: () => `item-${++seq}`,
    today: () => '2026-12-21',
  };
  return {
    deps,
    states,
    limits,
    writes,
    mcpTokens,
    addMcpToken,
    advance: (ms) => {
      clock += ms;
    },
    call: (name, args = {}, token = 'tok-leo') =>
      dispatchTool(deps, name, args, {
        authorization: token ? `Bearer ${token}` : null,
        ip: '203.0.113.7',
      }),
  };
}

describe('bootstrap e autenticação (REQ-MCP-11..15)', () => {
  it('criar/entrar sem credencial devolvem token com aviso', async () => {
    const world = makeWorld();
    const created = await world.call('central_criar', { person: 'leonardo' }, null);
    assert.equal(created.kind, 'ok');
    assert.equal(created.structured.code, 'ABCD2345');
    assert.match(created.structured.aviso, /Authorization/);
    const joined = await world.call('central_entrar', { code: 'ABCD2345', person: 'julia' }, null);
    assert.equal(joined.kind, 'ok');
    assert.equal(joined.structured.person, 'julia');
  });

  it('código errado e código malformado têm o mesmo erro genérico', async () => {
    const world = makeWorld();
    const wrong = await world.call('central_entrar', { code: 'ZZZZ2345', person: 'julia' }, null);
    const malformed = await world.call('central_entrar', { code: 'x', person: 'julia' }, null);
    assert.equal(wrong.kind, 'tool_error');
    assert.equal(wrong.message, 'central não encontrada ou código expirado');
    assert.equal(malformed.message, wrong.message);
  });

  it('tool de dados sem token, com token inválido ou divergente é 401 genérico', async () => {
    const world = makeWorld();
    for (const outcome of [
      await world.call('central_resumo', {}, null),
      await world.call('central_resumo', {}, 'token-inventado'),
      await dispatchTool(world.deps, 'central_resumo', { memberToken: 'tok-ju' }, {
        authorization: 'Bearer tok-leo',
        ip: '203.0.113.7',
      }),
      await world.call('colecao_listar', { collection: 'titles', coupleId: 'central-b' }, null),
    ]) {
      assert.equal(outcome.kind, 'unauthorized');
    }
    assert.equal(world.writes.length, 0);
  });

  it('memberToken em argumento funciona como fallback; coupleId é recusado', async () => {
    const world = makeWorld();
    const ok = await dispatchTool(world.deps, 'central_resumo', { memberToken: 'tok-ju' }, {
      authorization: null,
      ip: '203.0.113.7',
    });
    assert.equal(ok.kind, 'ok');
    assert.equal(ok.structured.person, 'julia');
    const withCoupleId = await world.call('central_resumo', { coupleId: 'central-b' });
    assert.equal(withCoupleId.kind, 'protocol_error');
    assert.equal(withCoupleId.code, -32602);
  });

  it('item de outra central é indistinguível de inexistente', async () => {
    const world = makeWorld();
    const added = await world.call('item_adicionar', {
      collection: 'market',
      campos: { title: 'Café', status: 'para-comprar' },
    });
    const id = added.structured.item.id;
    const other = await world.call(
      'item_editar',
      { collection: 'market', id, campos: { title: 'Chá' } },
      'tok-outra',
    );
    const missing = await world.call(
      'item_editar',
      { collection: 'market', id: 'nao-existe', campos: { title: 'Chá' } },
      'tok-outra',
    );
    assert.equal(other.kind, 'tool_error');
    assert.match(other.message, /não encontrado/);
    assert.match(missing.message, /não encontrado/);
    const listOther = await world.call('colecao_listar', { collection: 'market' }, 'tok-outra');
    assert.equal(listOther.structured.total, 0);
  });
});

describe('escrita validada (REQ-MCP-19..24)', () => {
  it('adicionar aplica padrões, id do servidor e aparece na listagem sem fieldAt', async () => {
    const world = makeWorld();
    const added = await world.call('item_adicionar', {
      collection: 'vendors',
      campos: { name: 'Foto', status: 'fechado', totalBRL: 16000 },
    });
    assert.equal(added.kind, 'ok');
    assert.equal(added.structured.created, true);
    assert.equal(added.structured.item.service, '');
    assert.equal(added.structured.item.paidBRL, null);
    assert.ok(!('fieldAt' in added.structured.item));
    const stored = world.states.get('central-a').vendors[0];
    assert.ok(stored.fieldAt.name > 0, 'módulo carimba fieldAt na criação');
    const list = await world.call('colecao_listar', { collection: 'vendors' });
    assert.equal(list.structured.total, 1);
    assert.ok(!('fieldAt' in list.structured.items[0]));
  });

  it('campo inválido não escreve nada e nomeia o campo', async () => {
    const world = makeWorld();
    const outcome = await world.call('item_adicionar', {
      collection: 'expenses',
      campos: { title: 'Mercado', amountBRL: -5, date: '2026-12-21', who: 'casal' },
    });
    assert.equal(outcome.kind, 'tool_error');
    assert.match(outcome.message, /"amountBRL"/);
    assert.equal(world.writes.length, 0);
  });

  it('patch parcial carimba fieldAt só do campo alterado; sem mudança não escreve', async () => {
    const world = makeWorld();
    const added = await world.call('item_adicionar', {
      collection: 'vendors',
      campos: { name: 'Foto', status: 'cotando', totalBRL: 100 },
    });
    const id = added.structured.item.id;
    const before = world.states.get('central-a').vendors[0];
    world.advance(5000);
    const edited = await world.call('item_editar', {
      collection: 'vendors',
      id,
      campos: { totalBRL: 200 },
      confirmado: true,
    });
    assert.equal(edited.structured.changed, true);
    const after = world.states.get('central-a').vendors[0];
    assert.ok(after.fieldAt.totalBRL > before.fieldAt.totalBRL);
    assert.equal(after.fieldAt.name, before.fieldAt.name);
    const writesBefore = world.writes.length;
    const noop = await world.call('item_editar', {
      collection: 'vendors',
      id,
      campos: { totalBRL: 200 },
      confirmado: true,
    });
    assert.equal(noop.structured.changed, false);
    assert.equal(world.writes.length, writesBefore);
  });

  it('limpar campo limpável propaga null/ausência conforme a coleção', async () => {
    const world = makeWorld();
    const vendor = await world.call('item_adicionar', {
      collection: 'vendors',
      campos: { name: 'Foto', status: 'fechado', dueDate: '2027-01-10', notes: 'oi' },
    });
    await world.call('item_editar', {
      collection: 'vendors',
      id: vendor.structured.item.id,
      campos: { dueDate: null, notes: '' },
      confirmado: true,
    });
    const storedVendor = world.states.get('central-a').vendors[0];
    assert.equal(storedVendor.dueDate, null);
    assert.equal(storedVendor.notes, '');
    const title = await world.call('item_adicionar', {
      collection: 'titles',
      campos: { title: 'Duna', posterUrl: 'https://exemplo.com/p.jpg' },
    });
    await world.call('item_editar', {
      collection: 'titles',
      id: title.structured.item.id,
      campos: { posterUrl: null },
      confirmado: true,
    });
    assert.ok(!('posterUrl' in world.states.get('central-a').titles[0]));
  });

  it('wedding e incomes fazem upsert; wedding não remove; editar cria config', async () => {
    const world = makeWorld();
    const first = await world.call('item_adicionar', {
      collection: 'wedding',
      campos: { date: '2028-08-19' },
    });
    assert.equal(first.structured.created, true);
    const second = await world.call('item_adicionar', {
      collection: 'wedding',
      campos: { estimatedTotalBRL: 246655 },
      confirmado: true,
    });
    assert.equal(second.structured.created, false);
    assert.equal(second.structured.item.date, '2028-08-19');
    assert.equal(world.states.get('central-a').wedding.length, 1);
    const remove = await world.call('item_remover', { collection: 'wedding', id: 'casamento-data' });
    assert.equal(remove.kind, 'tool_error');
    assert.match(remove.message, /não é removível/);

    await world.call('item_adicionar', {
      collection: 'incomes',
      campos: { month: '2026-12', incomeLeonardoBRL: 100 },
    });
    const income = await world.call('item_adicionar', {
      collection: 'incomes',
      campos: { month: '2026-12', incomeJuliaBRL: 200 },
      confirmado: true,
    });
    assert.equal(income.structured.created, false);
    assert.equal(income.structured.item.incomeLeonardoBRL, 100);
    assert.equal(world.states.get('central-a').incomes.length, 1);
    const monthChange = await world.call('item_editar', {
      collection: 'incomes',
      id: 'renda-2026-12',
      campos: { month: '2027-01' },
    });
    assert.equal(monthChange.kind, 'tool_error');
    assert.match(monthChange.message, /"month"/);
  });

  it('remover grava tombstone do kind certo e repetir é erro', async () => {
    const world = makeWorld();
    const added = await world.call('item_adicionar', {
      collection: 'vendors',
      campos: { name: 'Foto', status: 'cotando' },
    });
    const id = added.structured.item.id;
    const removed = await world.call('item_remover', {
      collection: 'vendors',
      id,
      confirmado: true,
    });
    assert.equal(removed.kind, 'ok');
    const state = world.states.get('central-a');
    assert.equal(state.vendors.length, 0);
    assert.deepEqual(state.deleted.map((d) => [d.id, d.kind]), [[id, 'vendor']]);
    const again = await world.call('item_remover', {
      collection: 'vendors',
      id,
      confirmado: true,
    });
    assert.equal(again.kind, 'tool_error');
  });

  it('coleção no teto recusa sem escrever', async () => {
    const world = makeWorld();
    const state = emptySyncState();
    state.wedding = [{ id: 'casamento-data', createdAt: 1, date: null, estimatedTotalBRL: null }];
    state.market = Array.from({ length: 300 }, (_, i) => ({
      id: `m-${i}`,
      createdAt: i,
      title: 'x',
      quantity: '',
      note: '',
      status: 'para-comprar',
    }));
    world.states.set('central-a', state);
    const outcome = await world.call('item_adicionar', {
      collection: 'market',
      campos: { title: 'Café', status: 'para-comprar' },
    });
    assert.equal(outcome.kind, 'tool_error');
    assert.match(outcome.message, /teto/);
    assert.equal(world.writes.length, 0);
  });

  it('divisão de quem pagou não passa do já pago', async () => {
    const world = makeWorld();
    const outcome = await world.call('item_adicionar', {
      collection: 'vendors',
      campos: {
        name: 'Foto',
        status: 'fechado',
        paidBRL: 100,
        paidByLeonardoBRL: 80,
        paidByJuliaBRL: 80,
      },
    });
    assert.equal(outcome.kind, 'tool_error');
    assert.match(outcome.message, /paidByLeonardoBRL/);
    assert.equal(world.writes.length, 0);
  });
});

describe('voto e nota só da pessoa do token (REQ-MCP-25)', () => {
  it('marcar/desmarcar preserva a outra pessoa e o carimbo dela', async () => {
    const world = makeWorld();
    const added = await world.call('item_adicionar', {
      collection: 'titles',
      campos: { title: 'Duna', status: 'assistido' },
      marcadoPorMim: true,
      minhaNota: 5,
    });
    const id = added.structured.item.id;
    assert.deepEqual(added.structured.item.wantedBy, ['leonardo']);
    assert.equal(added.structured.item.ratingLeonardo, 5);
    world.advance(1000);
    const juliaMarks = await world.call(
      'item_editar',
      { collection: 'titles', id, campos: {}, marcadoPorMim: true, minhaNota: 4 },
      'tok-ju',
    );
    assert.deepEqual(juliaMarks.structured.item.wantedBy.sort(), ['julia', 'leonardo']);
    assert.equal(juliaMarks.structured.item.ratingJulia, 4);
    world.advance(1000);
    const leoUnmarks = await world.call('item_editar', {
      collection: 'titles',
      id,
      campos: {},
      marcadoPorMim: false,
      minhaNota: null,
      confirmado: true,
    });
    assert.deepEqual(leoUnmarks.structured.item.wantedBy, ['julia']);
    assert.ok(!('ratingLeonardo' in leoUnmarks.structured.item));
    assert.equal(leoUnmarks.structured.item.ratingJulia, 4);
    assert.ok(leoUnmarks.structured.item.wantedAt.julia < leoUnmarks.structured.item.wantedAt.leonardo);
  });

  it('nota exige assistido; voto/nota fora da coleção certa é erro', async () => {
    const world = makeWorld();
    const notWatched = await world.call('item_adicionar', {
      collection: 'titles',
      campos: { title: 'Duna' },
      minhaNota: 5,
    });
    assert.equal(notWatched.kind, 'tool_error');
    assert.match(notWatched.message, /assistido/);
    const wrongCollection = await world.call('item_adicionar', {
      collection: 'market',
      campos: { title: 'Café', status: 'para-comprar' },
      marcadoPorMim: true,
    });
    assert.equal(wrongCollection.kind, 'tool_error');
    assert.match(wrongCollection.message, /marcadoPorMim/);
    const forged = await world.call('item_adicionar', {
      collection: 'titles',
      campos: { title: 'Duna', wantedBy: ['julia'] },
    });
    assert.equal(forged.kind, 'tool_error');
    // Erro não ecoa a chave recebida (lote corretivo): lista só os
    // campos aceitos, que são públicos no schema.
    assert.doesNotMatch(forged.message, /wantedBy/);
    assert.match(forged.message, /Campos aceitos:/);
  });
});

describe('leitura, resumos e limites (REQ-MCP-16/26/27/28)', () => {
  it('colecao_listar pagina com total e valida limite/deslocamento', async () => {
    const world = makeWorld();
    for (let i = 0; i < 3; i++) {
      await world.call('item_adicionar', {
        collection: 'market',
        campos: { title: `Item ${i}`, status: 'para-comprar' },
      });
    }
    const page = await world.call('colecao_listar', { collection: 'market', limite: 2, deslocamento: 2 });
    assert.equal(page.structured.total, 3);
    assert.equal(page.structured.items.length, 1);
    const bad = await world.call('colecao_listar', { collection: 'market', limite: 101 });
    assert.equal(bad.kind, 'tool_error');
    assert.match(bad.message, /"limite"/);
    const deleted = await world.call('colecao_listar', { collection: 'deleted' });
    assert.equal(deleted.kind, 'tool_error');
  });

  it('central_resumo conta sem conteúdo; sem config, data é null', async () => {
    const world = makeWorld();
    await world.call('item_adicionar', {
      collection: 'market',
      campos: { title: 'Segredo do casal', status: 'para-comprar' },
    });
    const summary = await world.call('central_resumo');
    assert.equal(summary.structured.person, 'leonardo');
    assert.equal(summary.structured.counts.market, 1);
    assert.equal(summary.structured.weddingDate, null);
    assert.equal(summary.structured.weddingDaysRemaining, null);
    assert.ok(!JSON.stringify(summary.structured).includes('Segredo'));
  });

  it('central_codigo_novo exige token e tem limite próprio de 10/hora', async () => {
    const world = makeWorld();
    const unauth = await world.call('central_codigo_novo', {}, null);
    assert.equal(unauth.kind, 'unauthorized');
    for (let i = 0; i < 10; i++) {
      const ok = await world.call('central_codigo_novo', { confirmado: true });
      assert.equal(ok.kind, 'ok', `chamada ${i + 1}`);
    }
    const limited = await world.call('central_codigo_novo', { confirmado: true });
    assert.equal(limited.kind, 'rate_limited');
  });

  it('limite de escrita por central estoura em 429 sem dizer qual limite', async () => {
    const world = makeWorld();
    world.limits.set('mcp-write|central-a', 300);
    const outcome = await world.call('item_adicionar', {
      collection: 'market',
      campos: { title: 'Café', status: 'para-comprar' },
    });
    assert.equal(outcome.kind, 'rate_limited');
    assert.equal(world.writes.length, 0);
    // Leitura continua liberada: limite é por tipo de operação.
    const read = await world.call('central_resumo');
    assert.equal(read.kind, 'ok');
  });

  it('sanitizador devolvendo null não escreve nada', async () => {
    const world = makeWorld();
    world.deps.sanitize = () => null;
    const outcome = await world.call('item_adicionar', {
      collection: 'market',
      campos: { title: 'Café', status: 'para-comprar' },
    });
    assert.equal(outcome.kind, 'tool_error');
    assert.equal(world.writes.length, 0);
  });

  it('limite de leitura por central estoura em 429', async () => {
    const world = makeWorld();
    world.limits.set('mcp-read|central-a', 600);
    const outcome = await world.call('colecao_listar', { collection: 'market' });
    assert.equal(outcome.kind, 'rate_limited');
  });

  it('falhas de credencial contam no limite de protocolo por IP', async () => {
    const world = makeWorld();
    world.limits.set('mcp-protocol|203.0.113.7', 300);
    const outcome = await world.call('central_resumo', {}, 'token-inventado');
    assert.equal(outcome.kind, 'rate_limited');
  });
});

describe('lote corretivo pré-merge (tools)', () => {
  it('credencial ausente, malformada, divergente e inexistente contam no limite de protocolo', async () => {
    const world = makeWorld();
    const key = 'mcp-protocol|203.0.113.7';
    const attempts = [
      () => world.call('central_resumo', {}, null),
      () =>
        dispatchTool(world.deps, 'central_resumo', { memberToken: 42 }, {
          authorization: null,
          ip: '203.0.113.7',
        }),
      () =>
        dispatchTool(world.deps, 'central_resumo', { memberToken: 'tok-ju' }, {
          authorization: 'Bearer tok-leo',
          ip: '203.0.113.7',
        }),
      () => world.call('central_resumo', {}, 'token-inventado'),
      () =>
        dispatchTool(world.deps, 'central_resumo', {}, {
          authorization: 'Token abc',
          ip: '203.0.113.7',
        }),
    ];
    for (const attempt of attempts) {
      const before = world.limits.get(key) ?? 0;
      const outcome = await attempt();
      assert.equal(outcome.kind, 'unauthorized');
      assert.equal(world.limits.get(key), before + 1, 'cada rejeição conta 1');
    }
    // No teto, a rejeição vira rate_limited.
    world.limits.set(key, 300);
    const limited = await world.call('central_resumo', {}, null);
    assert.equal(limited.kind, 'rate_limited');
  });

  it('tool desconhecida e bootstrap inválido contam no limite de protocolo, sem ecoar entrada', async () => {
    const world = makeWorld();
    const key = 'mcp-protocol|203.0.113.7';
    const unknown = await world.call('apagar_tudo_maligno', {}, null);
    assert.equal(unknown.kind, 'protocol_error');
    assert.ok(!unknown.message.includes('apagar_tudo_maligno'));
    const badPerson = await world.call('central_criar', { person: 'mallory' }, null);
    assert.equal(badPerson.kind, 'tool_error');
    const malformedCode = await world.call(
      'central_entrar',
      { code: '!!', person: 'julia' },
      null,
    );
    assert.equal(malformedCode.kind, 'tool_error');
    const unknownArg = await world.call(
      'central_criar',
      { person: 'julia', chaveMaligna: 1 },
      null,
    );
    assert.equal(unknownArg.kind, 'protocol_error');
    assert.ok(!unknownArg.message.includes('chaveMaligna'));
    assert.equal(world.limits.get(key), 4);
  });

  it('argumento desconhecido com token conta no limite por central e não ecoa a chave', async () => {
    const world = makeWorld();
    const outcome = await world.call('central_resumo', { chaveMaligna: 1 });
    assert.equal(outcome.kind, 'protocol_error');
    assert.ok(!outcome.message.includes('chaveMaligna'));
    assert.equal(world.limits.get('mcp-read|central-a'), 1);
  });

  it('item não encontrado não ecoa o id recebido', async () => {
    const world = makeWorld();
    const outcome = await world.call('item_remover', {
      collection: 'market',
      id: 'id-maligno-xyz',
    });
    assert.equal(outcome.kind, 'tool_error');
    assert.ok(!outcome.message.includes('id-maligno-xyz'));
  });

  it('invariante paidBy vale com null tratado como 0', async () => {
    const world = makeWorld();
    const absurd = await world.call('item_adicionar', {
      collection: 'vendors',
      campos: {
        name: 'Foto',
        status: 'fechado',
        totalBRL: 16000,
        paidBRL: 100,
        paidByLeonardoBRL: 10000,
        paidByJuliaBRL: null,
      },
    });
    assert.equal(absurd.kind, 'tool_error');
    assert.equal(world.writes.length, 0);
    const noPaid = await world.call('item_adicionar', {
      collection: 'vendors',
      campos: {
        name: 'Foto',
        status: 'fechado',
        totalBRL: 16000,
        paidBRL: null,
        paidByLeonardoBRL: 50,
      },
    });
    assert.equal(noPaid.kind, 'tool_error');
    assert.equal(world.writes.length, 0);
    const ok = await world.call('item_adicionar', {
      collection: 'vendors',
      campos: {
        name: 'Foto',
        status: 'fechado',
        totalBRL: 16000,
        paidBRL: 100,
        paidByLeonardoBRL: 60,
        paidByJuliaBRL: 40,
      },
    });
    assert.equal(ok.kind, 'ok');
    const summary = await world.call('casamento_resumo');
    assert.equal(summary.structured.paidBy.leonardoBRL, 60);
    assert.ok(
      summary.structured.paidBy.leonardoBRL + summary.structured.paidBy.juliaBRL <=
        summary.structured.paidBRL,
    );
  });

  it('exceção interna no dispatch vira outcome internal genérico', async () => {
    const world = makeWorld();
    world.deps.readState = async () => {
      throw new Error('D1 explodiu com detalhe interno');
    };
    const outcome = await world.call('central_resumo');
    assert.equal(outcome.kind, 'internal');
    assert.ok(!JSON.stringify(outcome).includes('explodiu'));
  });
});

describe('endurecimento: token MCP escopado (REQ-HARD-12..18)', () => {
  it('leitura lê, não escreve e não gera código; escrita lê e escreve', async () => {
    const world = makeWorld();
    const leitura = world.addMcpToken({ scopes: ['leitura'] });
    const escrita = world.addMcpToken({ scopes: ['escrita'] });

    const resumo = await world.call('central_resumo', {}, leitura);
    assert.equal(resumo.kind, 'ok');
    assert.equal(resumo.authKind, 'mcp');
    assert.equal(resumo.structured.person, 'leonardo');

    for (const [tool, args] of [
      ['item_adicionar', { collection: 'market', campos: { title: 'Café', status: 'para-comprar' } }],
      ['item_editar', { collection: 'market', id: 'x', campos: { title: 'Chá' } }],
      ['item_remover', { collection: 'market', id: 'x', confirmado: true }],
      ['central_codigo_novo', { confirmado: true }],
    ]) {
      const denied = await world.call(tool, args, leitura);
      assert.equal(denied.kind, 'scope_denied', tool);
      assert.match(denied.message, /escopo|não está disponível/, tool);
    }
    assert.equal(world.writes.length, 0, 'escopo negado não escreve');

    // Escrita implica leitura e escreve; mas código continua proibido.
    const list = await world.call('colecao_listar', { collection: 'market' }, escrita);
    assert.equal(list.kind, 'ok');
    const added = await world.call(
      'item_adicionar',
      { collection: 'market', campos: { title: 'Café', status: 'para-comprar' } },
      escrita,
    );
    assert.equal(added.kind, 'ok');
    assert.equal(typeof added.structured.atualizadoEm, 'number');
    const code = await world.call('central_codigo_novo', { confirmado: true }, escrita);
    assert.equal(code.kind, 'scope_denied');
  });

  it('escopo vazio/adulterado é fail-closed: nenhuma tool de dados passa', async () => {
    const world = makeWorld();
    const semEscopo = world.addMcpToken({ scopes: [] });
    for (const tool of ['central_resumo', 'colecao_listar', 'casamento_resumo']) {
      const args = tool === 'colecao_listar' ? { collection: 'titles' } : {};
      const denied = await world.call(tool, args, semEscopo);
      assert.equal(denied.kind, 'scope_denied', tool);
      assert.match(denied.message, /"leitura"/, tool);
    }
  });

  it('token MCP inventado ou fora do formato é 401 genérico contando protocolo', async () => {
    const world = makeWorld();
    const invented = await world.call('central_resumo', {}, `mcp_${'Z'.repeat(43)}`);
    assert.equal(invented.kind, 'unauthorized');
    const malformed = await world.call('central_resumo', {}, 'mcp_curto');
    assert.equal(malformed.kind, 'unauthorized');
    assert.equal(world.limits.get('mcp-protocol|203.0.113.7'), 2);
  });

  it('dual-accept: membro continua na janela com authKind member', async () => {
    const world = makeWorld();
    const resumo = await world.call('central_resumo', {}, 'tok-leo');
    assert.equal(resumo.kind, 'ok');
    assert.equal(resumo.authKind, 'member');
    const code = await world.call('central_codigo_novo', { confirmado: true }, 'tok-leo');
    assert.equal(code.kind, 'ok');
  });

  it('credencial por argumento mcpToken/memberToken e divergência é 401', async () => {
    const world = makeWorld();
    const leitura = world.addMcpToken({ scopes: ['leitura'] });
    const viaArg = await world.call('central_resumo', { mcpToken: leitura }, null);
    assert.equal(viaArg.kind, 'ok');
    const viaLegacyArg = await world.call('central_resumo', { memberToken: leitura }, null);
    assert.equal(viaLegacyArg.kind, 'ok', 'memberToken aceita token MCP na janela');
    const divergent = await world.call(
      'central_resumo',
      { mcpToken: leitura },
      'tok-leo',
    );
    assert.equal(divergent.kind, 'unauthorized');
    const divergentArgs = await world.call(
      'central_resumo',
      { mcpToken: leitura, memberToken: 'tok-leo' },
      null,
    );
    assert.equal(divergentArgs.kind, 'unauthorized');
    const same = await world.call('central_resumo', { mcpToken: leitura }, leitura);
    assert.equal(same.kind, 'ok');
  });

  it('pessoa vinculada: token da Júlia vota e dá nota só como Júlia', async () => {
    const world = makeWorld();
    const julia = world.addMcpToken({ person: 'julia', scopes: ['escrita'] });
    const added = await world.call(
      'item_adicionar',
      {
        collection: 'titles',
        campos: { title: 'Duna', status: 'assistido' },
        marcadoPorMim: true,
        minhaNota: 4,
      },
      julia,
    );
    assert.deepEqual(added.structured.item.wantedBy, ['julia']);
    assert.equal(added.structured.item.ratingJulia, 4);
    assert.ok(!('ratingLeonardo' in added.structured.item));
    // Argumento tentando forjar pessoa é recusado sem efeito.
    const forged = await world.call(
      'item_editar',
      {
        collection: 'titles',
        id: added.structured.item.id,
        campos: {},
        marcadoPorMim: true,
        person: 'leonardo',
      },
      julia,
    );
    assert.equal(forged.kind, 'protocol_error');
    const resumo = await world.call('central_resumo', {}, julia);
    assert.equal(resumo.structured.person, 'julia');
  });

  it('limite por token além do por central; negação por escopo conta', async () => {
    const world = makeWorld();
    const leitura = world.addMcpToken({ scopes: ['leitura'] });
    const tokenId = world.mcpTokens.get(leitura).tokenId;
    const denied = await world.call(
      'item_adicionar',
      { collection: 'market', campos: { title: 'Café', status: 'para-comprar' } },
      leitura,
    );
    assert.equal(denied.kind, 'scope_denied');
    assert.equal(world.limits.get(`mcp-write|tok:${tokenId}`), 1);
    assert.equal(world.limits.get('mcp-write|central-a'), 1);
    // Token estourado: 429 mesmo com a central folgada.
    world.limits.set(`mcp-read|tok:${tokenId}`, 600);
    const limited = await world.call('central_resumo', {}, leitura);
    assert.equal(limited.kind, 'rate_limited');
    // Outro token da mesma central continua lendo.
    const outro = world.addMcpToken({ scopes: ['leitura'] });
    const ok = await world.call('central_resumo', {}, outro);
    assert.equal(ok.kind, 'ok');
  });

  it('bootstrap devolve mcpToken; quem apresentou MCP não ganha memberToken', async () => {
    const world = makeWorld();
    const created = await world.call('central_criar', { person: 'leonardo' }, null);
    assert.equal(created.kind, 'ok');
    assert.match(created.structured.mcpToken, /^mcp_/);
    assert.equal(created.structured.memberToken, 'tok-novo');
    assert.match(created.structured.aviso, /mcpToken/);

    const leitura = world.addMcpToken({ scopes: ['leitura'] });
    const joined = await world.call(
      'central_entrar',
      { code: 'ABCD2345', person: 'julia' },
      leitura,
    );
    assert.equal(joined.kind, 'ok');
    assert.match(joined.structured.mcpToken, /^mcp_/);
    assert.ok(!('memberToken' in joined.structured), 'agente não ganha credencial total');
  });
});

describe('endurecimento: confirmado, simular e conflito (REQ-HARD-23..27)', () => {
  async function seedVendor(world) {
    const added = await world.call('item_adicionar', {
      collection: 'vendors',
      campos: { name: 'Foto', status: 'fechado', totalBRL: 16000, paidBRL: 4800 },
    });
    return added.structured.item;
  }

  it('remover sem confirmado não escreve e devolve preview; com, remove', async () => {
    const world = makeWorld();
    const item = await seedVendor(world);
    const denied = await world.call('item_remover', { collection: 'vendors', id: item.id });
    assert.equal(denied.kind, 'tool_error');
    assert.match(denied.message, /confirmação necessária/);
    assert.match(denied.message, /Foto/);
    assert.match(denied.message, /confirmado: true/);
    assert.equal(world.states.get('central-a').vendors.length, 1);
    const removed = await world.call('item_remover', {
      collection: 'vendors',
      id: item.id,
      confirmado: true,
    });
    assert.equal(removed.kind, 'ok');
    assert.equal(world.states.get('central-a').vendors.length, 0);
    assert.equal(world.states.get('central-a').deleted.length, 1);
  });

  it('editar financeiro ou limpar sem confirmado não escreve; comum escreve', async () => {
    const world = makeWorld();
    const item = await seedVendor(world);
    const denied = await world.call('item_editar', {
      collection: 'vendors',
      id: item.id,
      campos: { paidBRL: 5000 },
    });
    assert.equal(denied.kind, 'tool_error');
    assert.match(denied.message, /"paidBRL":\{"atual":4800,"novo":5000\}/);
    assert.equal(world.states.get('central-a').vendors[0].paidBRL, 4800);

    const cleared = await world.call('item_editar', {
      collection: 'vendors',
      id: item.id,
      campos: { notes: '' },
    });
    assert.equal(cleared.kind, 'tool_error');

    const common = await world.call('item_editar', {
      collection: 'vendors',
      id: item.id,
      campos: { name: 'Foto e vídeo' },
    });
    assert.equal(common.kind, 'ok');
    assert.equal(typeof common.structured.atualizadoEm, 'number');
  });

  it('simular devolve preview como sucesso e nunca escreve', async () => {
    const world = makeWorld();
    const item = await seedVendor(world);
    const writesBefore = world.writes.length;
    const simEdit = await world.call('item_editar', {
      collection: 'vendors',
      id: item.id,
      campos: { paidBRL: 5000 },
      confirmado: true,
      simular: true,
    });
    assert.equal(simEdit.kind, 'ok');
    assert.equal(simEdit.structured.simulacao, true);
    assert.equal(simEdit.structured.changed, false);
    assert.equal(simEdit.structured.preview.alteracoes.paidBRL.novo, 5000);
    const simRemove = await world.call('item_remover', {
      collection: 'vendors',
      id: item.id,
      simular: true,
    });
    assert.equal(simRemove.kind, 'ok');
    assert.equal(simRemove.structured.removed, false);
    assert.equal(simRemove.structured.preview.titulo, 'Foto');
    assert.equal(world.writes.length, writesBefore);
    assert.equal(world.states.get('central-a').vendors[0].paidBRL, 4800);
  });

  it('upsert wedding financeiro ou date:null sem confirmado não escreve; com, escreve', async () => {
    const world = makeWorld();
    const created = await world.call('item_adicionar', {
      collection: 'wedding',
      campos: { date: '2028-08-19', estimatedTotalBRL: 100000 },
    });
    assert.equal(created.kind, 'ok', 'criação nova não pede confirmação');
    assert.equal(created.structured.created, true);

    const denied = await world.call('item_adicionar', {
      collection: 'wedding',
      campos: { estimatedTotalBRL: 246655 },
    });
    assert.equal(denied.kind, 'tool_error');
    assert.match(denied.message, /confirmação necessária/);
    assert.match(denied.message, /"estimatedTotalBRL":\{"atual":100000,"novo":246655\}/);
    assert.equal(world.states.get('central-a').wedding[0].estimatedTotalBRL, 100000);

    const clearDate = await world.call('item_adicionar', {
      collection: 'wedding',
      campos: { date: null },
    });
    assert.equal(clearDate.kind, 'tool_error');
    assert.equal(world.states.get('central-a').wedding[0].date, '2028-08-19');

    const sim = await world.call('item_adicionar', {
      collection: 'wedding',
      campos: { estimatedTotalBRL: 246655 },
      simular: true,
    });
    assert.equal(sim.kind, 'ok');
    assert.equal(sim.structured.simulacao, true);
    assert.equal(sim.structured.preview.alteracoes.estimatedTotalBRL.novo, 246655);
    assert.equal(world.states.get('central-a').wedding[0].estimatedTotalBRL, 100000);

    const ok = await world.call('item_adicionar', {
      collection: 'wedding',
      campos: { estimatedTotalBRL: 246655 },
      confirmado: true,
    });
    assert.equal(ok.kind, 'ok');
    assert.equal(ok.structured.created, false);
    assert.equal(world.states.get('central-a').wedding[0].estimatedTotalBRL, 246655);
    assert.equal(world.states.get('central-a').wedding[0].date, '2028-08-19');
  });

  it('upsert incomes sem confirmado não escreve; criação nova e com confirmado escrevem', async () => {
    const world = makeWorld();
    const created = await world.call('item_adicionar', {
      collection: 'incomes',
      campos: { month: '2026-12', incomeLeonardoBRL: 100 },
    });
    assert.equal(created.kind, 'ok', 'criação nova não pede confirmação');
    const denied = await world.call('item_adicionar', {
      collection: 'incomes',
      campos: { month: '2026-12', incomeJuliaBRL: 200 },
    });
    assert.equal(denied.kind, 'tool_error');
    assert.match(denied.message, /confirmação necessária/);
    assert.equal(world.states.get('central-a').incomes[0].incomeJuliaBRL ?? null, null);
    const sim = await world.call('item_adicionar', {
      collection: 'incomes',
      campos: { month: '2026-12', incomeJuliaBRL: 200 },
      confirmado: true,
      simular: true,
    });
    assert.equal(sim.kind, 'ok');
    assert.equal(sim.structured.simulacao, true);
    assert.equal(world.states.get('central-a').incomes[0].incomeJuliaBRL ?? null, null);
    const ok = await world.call('item_adicionar', {
      collection: 'incomes',
      campos: { month: '2026-12', incomeJuliaBRL: 200 },
      confirmado: true,
    });
    assert.equal(ok.kind, 'ok');
    assert.equal(world.states.get('central-a').incomes[0].incomeJuliaBRL, 200);
    assert.equal(world.states.get('central-a').incomes[0].incomeLeonardoBRL, 100);
  });

  it('adicionar não pede confirmação, nem financeiro', async () => {
    const world = makeWorld();
    const added = await world.call('item_adicionar', {
      collection: 'expenses',
      campos: { title: 'Mercado', amountBRL: 100, date: '2026-12-21', who: 'casal' },
    });
    assert.equal(added.kind, 'ok');
  });

  it('codigo_novo sem confirmado não gera; com confirmado gera', async () => {
    const world = makeWorld();
    const denied = await world.call('central_codigo_novo', {});
    assert.equal(denied.kind, 'tool_error');
    assert.match(denied.message, /confirmação necessária/);
    const ok = await world.call('central_codigo_novo', { confirmado: true });
    assert.equal(ok.kind, 'ok');
  });

  it('conflito otimista não escreve e devolve snapshot; atual escreve; sem parâmetro LWW', async () => {
    const world = makeWorld();
    const item = await seedVendor(world);
    const stale = await world.call('item_editar', {
      collection: 'vendors',
      id: item.id,
      campos: { name: 'Outro nome' },
      esperadoAtualizadoEm: item.updatedAt - 1,
    });
    assert.equal(stale.kind, 'tool_error');
    assert.match(stale.message, /conflito/);
    assert.match(stale.message, /Foto/);
    assert.equal(world.states.get('central-a').vendors[0].name, 'Foto');

    const fresh = await world.call('item_editar', {
      collection: 'vendors',
      id: item.id,
      campos: { name: 'Outro nome' },
      esperadoAtualizadoEm: item.updatedAt,
    });
    assert.equal(fresh.kind, 'ok');

    const lww = await world.call('item_remover', {
      collection: 'vendors',
      id: item.id,
      confirmado: true,
    });
    assert.equal(lww.kind, 'ok');
  });

  it('confirmado/simular com tipo errado é erro nomeando o campo', async () => {
    const world = makeWorld();
    const item = await seedVendor(world);
    const bad = await world.call('item_remover', {
      collection: 'vendors',
      id: item.id,
      confirmado: 'sim',
    });
    assert.equal(bad.kind, 'tool_error');
    assert.match(bad.message, /"confirmado"/);
    assert.equal(world.states.get('central-a').vendors.length, 1);
  });
});
