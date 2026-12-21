// Testes de mergeSyncStates (domain/sync/merge.ts) e do código de
// convite (domain/couple/invite-code.ts): B6 (merge por campo) e B11
// (preservar ordem local). A lógica TS é compilada antes por
// `npm run test:compile`.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateInviteCode,
  isValidInviteCode,
} from '../../out-tsc/tests/domain/couple/invite-code.js';
import { emptySyncState, mergeSyncStates } from '../../out-tsc/tests/domain/sync/merge.js';

function title(partial) {
  return {
    id: 't1',
    title: 'Exemplo',
    kind: 'serie',
    source: 'manual',
    wantedBy: [],
    status: 'quero',
    createdAt: 100,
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
    createdAt: 100,
    ...partial,
  };
}

describe('generateInviteCode', () => {
  it('gera 8 caracteres sem ambíguos', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateInviteCode();
      assert.equal(code.length, 8);
      assert.equal(isValidInviteCode(code), true);
      assert.doesNotMatch(code, /[01IOl]/);
    }
  });
  it('rejeita códigos fora do formato', () => {
    assert.equal(isValidInviteCode('ABC123'), false); // tem 1
    assert.equal(isValidInviteCode('ABCDE'), false);
    assert.equal(isValidInviteCode('abcdef'), false);
    assert.equal(isValidInviteCode('ABCD2F'), true); // antigo, 6 caracteres — ainda vale
    assert.equal(isValidInviteCode('ABCD2FGH'), true); // novo, 8 caracteres
    assert.equal(isValidInviteCode('ABCD2FG'), false); // 7 caracteres — nem 6 nem 8
  });
});

describe('mergeSyncStates', () => {
  it('une itens dos dois lados sem duplicar', () => {
    const merged = mergeSyncStates(
      { ...emptySyncState(), titles: [title({ id: 'a' })] },
      { ...emptySyncState(), titles: [title({ id: 'b' })] },
    );
    assert.deepEqual(
      merged.titles.map((t) => t.id).sort(),
      ['a', 'b'],
    );
  });
  it('last-write-wins: vence a versão com maior updatedAt', () => {
    const merged = mergeSyncStates(
      { ...emptySyncState(), titles: [title({ id: 'a', status: 'quero', updatedAt: 200 })] },
      { ...emptySyncState(), titles: [title({ id: 'a', status: 'assistido', updatedAt: 300 })] },
    );
    assert.equal(merged.titles[0].status, 'assistido');
  });
  it('tombstone: item apagado depois da edição some dos dois lados', () => {
    const merged = mergeSyncStates(
      {
        ...emptySyncState(),
        titles: [title({ id: 'a', updatedAt: 200 })],
        deleted: [{ id: 'a', kind: 'title', deletedAt: 400 }],
      },
      { ...emptySyncState(), titles: [title({ id: 'a', updatedAt: 300 })] },
    );
    assert.deepEqual(merged.titles, []);
  });
  it('tombstone antigo não apaga edição mais recente', () => {
    const merged = mergeSyncStates(
      {
        ...emptySyncState(),
        titles: [title({ id: 'a', updatedAt: 500 })],
        deleted: [{ id: 'a', kind: 'title', deletedAt: 400 }],
      },
      emptySyncState(),
    );
    assert.deepEqual(
      merged.titles.map((t) => t.id),
      ['a'],
    );
  });
  it('roles seguem a mesma regra de merge', () => {
    const merged = mergeSyncStates(
      { ...emptySyncState(), roles: [role({ id: 'r1', status: 'ideia', updatedAt: 100 })] },
      { ...emptySyncState(), roles: [role({ id: 'r1', status: 'feito', updatedAt: 200 })] },
    );
    assert.equal(merged.roles[0].status, 'feito');
  });
  it('dois tombstones do mesmo item viram um só, com o maior deletedAt', () => {
    const merged = mergeSyncStates(
      { ...emptySyncState(), deleted: [{ id: 'x', kind: 'title', deletedAt: 100 }] },
      { ...emptySyncState(), deleted: [{ id: 'x', kind: 'title', deletedAt: 250 }] },
    );
    assert.deepEqual(merged.deleted, [{ id: 'x', kind: 'title', deletedAt: 250 }]);
  });

  // ---- B6: merge por campo (não last-write-wins do item inteiro) ----
  it('B6: A muda a nota e B marca "quero" — nenhuma edição se perde', () => {
    const merged = mergeSyncStates(
      { ...emptySyncState(), titles: [title({ id: 'a', ratingLeonardo: 5, updatedAt: 100 })] },
      {
        ...emptySyncState(),
        titles: [title({ id: 'a', wantedBy: ['julia'], updatedAt: 150 })],
      },
    );
    assert.equal(merged.titles[0].ratingLeonardo, 5);
    assert.deepEqual(merged.titles[0].wantedBy, ['julia']);
  });
  it('B6: A marca "quero" e B marca "quero" — os dois votos ficam', () => {
    const merged = mergeSyncStates(
      {
        ...emptySyncState(),
        titles: [
          title({
            id: 'a',
            wantedBy: ['leonardo'],
            wantedAt: { leonardo: 100 },
            updatedAt: 100,
          }),
        ],
      },
      {
        ...emptySyncState(),
        titles: [
          title({ id: 'a', wantedBy: ['julia'], wantedAt: { julia: 150 }, updatedAt: 150 }),
        ],
      },
    );
    assert.deepEqual(merged.titles[0].wantedBy, ['leonardo', 'julia']);
  });
  it('B6: notas por pessoa — a nota de cada um sobrevive à edição do outro', () => {
    const merged = mergeSyncStates(
      { ...emptySyncState(), titles: [title({ id: 'a', ratingLeonardo: 5, updatedAt: 100 })] },
      { ...emptySyncState(), titles: [title({ id: 'a', ratingJulia: 4, updatedAt: 150 })] },
    );
    assert.equal(merged.titles[0].ratingLeonardo, 5);
    assert.equal(merged.titles[0].ratingJulia, 4);
  });
  it('B6: desmarcar com carimbo mais novo não é ressuscitado pelo outro lado', () => {
    const merged = mergeSyncStates(
      {
        ...emptySyncState(),
        titles: [
          title({
            id: 'a',
            wantedBy: [],
            wantedAt: { leonardo: 200 },
            updatedAt: 200,
          }),
        ],
      },
      {
        ...emptySyncState(),
        titles: [
          title({
            id: 'a',
            wantedBy: ['leonardo'],
            wantedAt: { leonardo: 100 },
            updatedAt: 100,
          }),
        ],
      },
    );
    assert.deepEqual(merged.titles[0].wantedBy, []);
  });
  it('B6: campo escalar continua last-write-wins (status do mais novo vence)', () => {
    const merged = mergeSyncStates(
      {
        ...emptySyncState(),
        titles: [title({ id: 'a', status: 'quero', whereToWatch: 'Netflix', updatedAt: 100 })],
      },
      { ...emptySyncState(), titles: [title({ id: 'a', status: 'assistido', updatedAt: 300 })] },
    );
    assert.equal(merged.titles[0].status, 'assistido');
    // ...mas o campo que só o lado antigo tinha não é apagado pelo novo.
    assert.equal(merged.titles[0].whereToWatch, 'Netflix');
  });

  // ---- B11: preservar a ordem local; ordenar só na exibição ----
  it('B11: merge preserva a ordem local em vez de reordenar por stamp', () => {
    const merged = mergeSyncStates(
      {
        ...emptySyncState(),
        titles: [
          title({ id: 'a', updatedAt: 100 }),
          title({ id: 'b', updatedAt: 300 }),
          title({ id: 'c', updatedAt: 200 }),
        ],
      },
      { ...emptySyncState(), titles: [title({ id: 'd', updatedAt: 50 })] },
    );
    assert.deepEqual(
      merged.titles.map((t) => t.id),
      ['a', 'b', 'c', 'd'],
    );
  });
});
