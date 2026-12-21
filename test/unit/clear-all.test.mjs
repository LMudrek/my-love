// "Apagar tudo" com tombstones (REQ-06, H2): o estado limpo registra um
// tombstone por item, e o merge do estado limpo com o antigo NÃO
// ressuscita nada.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptySyncState, mergeSyncStates } from '../../out-tsc/tests/domain/sync/merge.js';
import { clearAllState } from '../../out-tsc/tests/domain/sync/tombstones.js';

function title(id, updatedAt = 100) {
  return {
    id,
    title: 'T',
    kind: 'filme',
    source: 'manual',
    wantedBy: [],
    status: 'quero',
    createdAt: 100,
    updatedAt,
  };
}

function role(id, updatedAt = 100) {
  return { id, title: 'R', type: 'jantar', wantedBy: [], status: 'ideia', createdAt: 100, updatedAt };
}

const NOW = 5000;

describe('clearAllState', () => {
  it('estado vazio continua vazio, sem tombstones', () => {
    assert.deepEqual(clearAllState(emptySyncState(), NOW), {
      titles: [],
      roles: [],
      deleted: [],
    });
  });
  it('gera um tombstone por item apagado, com kind certo e deletedAt=now', () => {
    const cleared = clearAllState(
      {
        titles: [title('a'), title('b')],
        roles: [role('r1')],
        deleted: [],
      },
      NOW,
    );
    assert.deepEqual(cleared.titles, []);
    assert.deepEqual(cleared.roles, []);
    assert.deepEqual(cleared.deleted, [
      { id: 'a', kind: 'title', deletedAt: NOW },
      { id: 'b', kind: 'title', deletedAt: NOW },
      { id: 'r1', kind: 'role', deletedAt: NOW },
    ]);
  });
  it('tombstone que já existia não é duplicado', () => {
    const cleared = clearAllState(
      {
        titles: [title('a')],
        roles: [],
        deleted: [{ id: 'x', kind: 'title', deletedAt: 100 }],
      },
      NOW,
    );
    assert.deepEqual(cleared.deleted, [
      { id: 'x', kind: 'title', deletedAt: 100 },
      { id: 'a', kind: 'title', deletedAt: NOW },
    ]);
  });
  it('merge do estado limpo com o estado antigo NÃO ressuscita nada (H2)', () => {
    const old = {
      titles: [title('a', 100), title('b', 200)],
      roles: [role('r1', 100)],
      deleted: [],
    };
    const cleared = clearAllState(old, NOW);
    const m1 = mergeSyncStates(cleared, old);
    const m2 = mergeSyncStates(old, cleared);
    assert.deepEqual(m1.titles, []);
    assert.deepEqual(m1.roles, []);
    assert.deepEqual(m2.titles, []);
    assert.deepEqual(m2.roles, []);
    assert.equal(m1.deleted.length, 3);
  });
});
