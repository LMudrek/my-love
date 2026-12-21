// Derivações de lista (domain/catalog/matching.ts) no harness Node
// (node:test). Mesmos 4 casos, sem perder nenhum. Roda com `npm test`;
// a lógica TS é compilada antes por `npm run test:compile` (tsconfig.tests.json).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { deriveRoleLists, deriveTitleLists } from '../../out-tsc/tests/domain/catalog/matching.js';
import { toggleWanted } from '../../out-tsc/tests/domain/catalog/person.js';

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
  it('adds a person who had not marked it', () => {
    assert.deepEqual(toggleWanted([], 'leonardo'), ['leonardo']);
  });
  it('removes a person who had marked it', () => {
    assert.deepEqual(toggleWanted(['leonardo', 'julia'], 'julia'), ['leonardo']);
  });
});

describe('deriveTitleLists', () => {
  it('puts an unmarked "quero" title in "unmarked" and nowhere else', () => {
    const lists = deriveTitleLists([
      title({ id: 'a' }),
      title({ id: 'b', wantedBy: ['leonardo'] }),
    ]);
    assert.deepEqual(
      lists.unmarked.map((t) => t.id),
      ['a'],
    );
    assert.deepEqual(
      lists.onlyLeonardo.map((t) => t.id),
      ['b'],
    );
    assert.deepEqual(lists.together, []);
    assert.deepEqual(lists.onlyJulia, []);
  });

  it('moves a title to "together" only when both marked it', () => {
    const lists = deriveTitleLists([
      title({ id: 'a', wantedBy: ['leonardo'] }),
      title({ id: 'b', wantedBy: ['leonardo', 'julia'] }),
      title({ id: 'c', wantedBy: ['julia'], status: 'assistido' }),
    ]);
    assert.deepEqual(
      lists.onlyLeonardo.map((t) => t.id),
      ['a'],
    );
    assert.deepEqual(
      lists.together.map((t) => t.id),
      ['b'],
    );
    assert.deepEqual(
      lists.watched.map((t) => t.id),
      ['c'],
    );
    assert.deepEqual(lists.onlyJulia, []);
  });
});

describe('deriveRoleLists', () => {
  it('puts an unmarked "ideia" rolê in "unmarked" and nowhere else', () => {
    const lists = deriveRoleLists([
      role({ id: 'a' }),
      role({ id: 'b', wantedBy: ['julia'] }),
    ]);
    assert.deepEqual(
      lists.unmarked.map((r) => r.id),
      ['a'],
    );
    assert.deepEqual(
      lists.onlyJulia.map((r) => r.id),
      ['b'],
    );
    assert.deepEqual(lists.together, []);
    assert.deepEqual(lists.onlyLeonardo, []);
  });

  it('moves a rolê to "together" only when both marked it, and done rolês leave the idea lists', () => {
    const lists = deriveRoleLists([
      role({ id: 'a', wantedBy: ['julia'] }),
      role({ id: 'b', wantedBy: ['leonardo', 'julia'] }),
      role({ id: 'c', wantedBy: ['leonardo', 'julia'], status: 'feito' }),
    ]);
    assert.deepEqual(
      lists.onlyJulia.map((r) => r.id),
      ['a'],
    );
    assert.deepEqual(
      lists.together.map((r) => r.id),
      ['b'],
    );
    assert.deepEqual(
      lists.done.map((r) => r.id),
      ['c'],
    );
  });
});
