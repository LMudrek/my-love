// Regras puras restantes: toggleWanted(+At), derivações, normalização do
// código de convite e texto do rodapé (B9). Roda com `npm test`.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { deriveRoleLists, deriveTitleLists } from '../../out-tsc/tests/domain/catalog/matching.js';
import { toggleWanted, toggleWantedAt } from '../../out-tsc/tests/domain/catalog/person.js';
import { normalizeInviteCode } from '../../out-tsc/tests/domain/couple/invite-code.js';
import { syncFooterText } from '../../out-tsc/tests/domain/sync/sync-decision.js';

function title(partial) {
  return {
    id: 't1',
    title: 'Exemplo',
    kind: 'serie',
    source: 'manual',
    wantedBy: [],
    status: 'quero',
    createdAt: 1,
    ...partial,
  };
}

function role(partial) {
  return {
    id: 'r1',
    title: 'Jantar',
    type: 'jantar',
    wantedBy: [],
    status: 'ideia',
    createdAt: 1,
    ...partial,
  };
}

describe('toggleWanted', () => {
  it('marcar quem não marcou adiciona', () => {
    assert.deepEqual(toggleWanted(['leonardo'], 'julia'), ['leonardo', 'julia']);
  });
  it('desmarcar o único marcador deixa a lista vazia', () => {
    assert.deepEqual(toggleWanted(['julia'], 'julia'), []);
  });
  it('marcar e desmarcar volta ao original', () => {
    assert.deepEqual(toggleWanted(toggleWanted([], 'julia'), 'julia'), []);
  });
});

describe('toggleWantedAt', () => {
  it('carimba a pessoa e preserva o carimbo da outra', () => {
    assert.deepEqual(toggleWantedAt({ leonardo: 100 }, 'julia', 200), {
      leonardo: 100,
      julia: 200,
    });
  });
  it('atualiza o carimbo quando a mesma pessoa marca de novo', () => {
    assert.deepEqual(toggleWantedAt({ leonardo: 100 }, 'leonardo', 300), { leonardo: 300 });
  });
});

describe('deriveTitleLists', () => {
  it('lista vazia gera listas vazias', () => {
    const lists = deriveTitleLists([]);
    assert.deepEqual(
      [lists.onlyLeonardo, lists.onlyJulia, lists.together, lists.watching, lists.watched],
      [[], [], [], [], []],
    );
  });
  it('assistindo e assistido saem da lista de "quero"', () => {
    const lists = deriveTitleLists([
      title({ id: 'a', wantedBy: ['leonardo', 'julia'], status: 'assistindo' }),
      title({ id: 'b', wantedBy: ['leonardo'], status: 'assistido' }),
    ]);
    assert.deepEqual(lists.watching.map((t) => t.id), ['a']);
    assert.deepEqual(lists.watched.map((t) => t.id), ['b']);
    assert.deepEqual(lists.together, []);
  });
});

describe('deriveRoleLists', () => {
  it('fazendo e feito saem da lista de ideias', () => {
    const lists = deriveRoleLists([
      role({ id: 'a', wantedBy: ['leonardo'], status: 'fazendo' }),
      role({ id: 'b', wantedBy: ['julia'], status: 'feito' }),
    ]);
    assert.deepEqual(lists.doing.map((r) => r.id), ['a']);
    assert.deepEqual(lists.done.map((r) => r.id), ['b']);
    assert.deepEqual(lists.onlyLeonardo, []);
    assert.deepEqual(lists.onlyJulia, []);
  });
});

describe('normalizeInviteCode', () => {
  it('minúsculas viram maiúsculas', () => {
    assert.equal(normalizeInviteCode('k7m2qx'), 'K7M2QX');
  });
  it('remove espaços nas bordas', () => {
    assert.equal(normalizeInviteCode('  k7m2qx  '), 'K7M2QX');
  });
  it('código já normalizado não muda', () => {
    assert.equal(normalizeInviteCode('K7M2QX'), 'K7M2QX');
  });
});

describe('syncFooterText (B9)', () => {
  it('modo local: dados só neste navegador', () => {
    assert.equal(syncFooterText('local', 'idle', null), 'Os dados ficam só neste navegador');
  });
  it('cloud + idle + já sincronizou: sincronizado na nossa central', () => {
    assert.equal(
      syncFooterText('cloud', 'idle', 1_700_000_000_000),
      'sincronizado na nossa central',
    );
  });
  it('cloud + idle + nunca sincronizou: não afirma sincronizado', () => {
    assert.equal(
      syncFooterText('cloud', 'idle', null),
      'conectado à central — ainda não sincronizado',
    );
  });
  it('cloud + sincronizando: sincronizando…', () => {
    assert.equal(syncFooterText('cloud', 'syncing', 1), 'sincronizando…');
  });
  it('cloud + offline: sem conexão — guardando local', () => {
    assert.equal(syncFooterText('cloud', 'offline', 1), 'sem conexão — guardando local');
  });
  it('cloud + erro: erro de sincronização — tentando de novo', () => {
    assert.equal(
      syncFooterText('cloud', 'error', 1),
      'erro de sincronização — tentando de novo',
    );
  });
});
