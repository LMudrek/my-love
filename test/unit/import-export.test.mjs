// Importação de JSON (B10): importar JSON antigo não pode ressuscitar
// item apagado — ids em tombstones (do arquivo ou locais) são descartados.
// O export passa a incluir os tombstones (app.ts usa exportState).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptySyncState } from '../../out-tsc/tests/domain/sync/merge.js';
import { importIntoState } from '../../out-tsc/tests/domain/sync/tombstones.js';

function title(id, partial = {}) {
  return {
    id,
    title: 'T',
    kind: 'filme',
    source: 'manual',
    wantedBy: [],
    status: 'quero',
    createdAt: 100,
    ...partial,
  };
}

const NOW = 5000;

describe('importIntoState (B10)', () => {
  it('importa itens novos e conta os adicionados', () => {
    const { state, addedTitles, addedRoles } = importIntoState(
      emptySyncState(),
      { titles: [title('a')], roles: [] },
      NOW,
    );
    assert.equal(addedTitles, 1);
    assert.equal(addedRoles, 0);
    assert.deepEqual(
      state.titles.map((t) => t.id),
      ['a'],
    );
  });
  it('não importa id que está nos tombstones do arquivo', () => {
    const { state, addedTitles } = importIntoState(
      emptySyncState(),
      {
        titles: [title('a', { updatedAt: 100 })],
        deleted: [{ id: 'a', kind: 'title', deletedAt: 200 }],
      },
      NOW,
    );
    assert.equal(addedTitles, 0);
    assert.deepEqual(state.titles, []);
    assert.deepEqual(state.deleted, [{ id: 'a', kind: 'title', deletedAt: 200 }]);
  });
  it('não ressuscita id apagado localmente (tombstone local vence o import)', () => {
    const local = {
      titles: [],
      roles: [],
      deleted: [{ id: 'a', kind: 'title', deletedAt: 400 }],
    };
    const { state } = importIntoState(local, { titles: [title('a', { updatedAt: 300 })] }, NOW);
    assert.deepEqual(state.titles, []);
  });
  it('edição mais recente no arquivo vence a local; mais antiga não', () => {
    const local = { titles: [title('a', { status: 'quero', updatedAt: 300 })], roles: [], deleted: [] };
    const newer = importIntoState(local, { titles: [title('a', { status: 'assistido', updatedAt: 400 })] }, NOW);
    assert.equal(newer.state.titles[0].status, 'assistido');
    const older = importIntoState(local, { titles: [title('a', { status: 'assistido', updatedAt: 200 })] }, NOW);
    assert.equal(older.state.titles[0].status, 'quero');
  });
  it('tombstones do arquivo passam a valer localmente', () => {
    const { state } = importIntoState(
      emptySyncState(),
      { deleted: [{ id: 'z', kind: 'role', deletedAt: 123 }] },
      NOW,
    );
    assert.deepEqual(state.deleted, [{ id: 'z', kind: 'role', deletedAt: 123 }]);
  });
});
