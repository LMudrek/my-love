// Casos de uso da aplicação (T15) com portas falsas em memória:
// nenhuma dependência de Angular, storage ou rede.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addTitle,
  removeTitle,
  setTitleRating,
  setTitleStatus,
  toggleTitleWanted,
} from '../../out-tsc/tests/application/catalog/title-use-cases.js';
import {
  addRole,
  removeRole,
  setRoleStatus,
  toggleRoleWanted,
} from '../../out-tsc/tests/application/catalog/role-use-cases.js';
import {
  clearAll,
  exportData,
  importData,
} from '../../out-tsc/tests/application/data/data-use-cases.js';
import { loadExamples } from '../../out-tsc/tests/application/seed/load-examples.js';
import {
  createCouple,
  joinCouple,
  leaveCouple,
  regenerateCode,
} from '../../out-tsc/tests/application/couple/couple-use-cases.js';
import { searchTitles } from '../../out-tsc/tests/application/search/search-titles.js';
import { SyncEngine } from '../../out-tsc/tests/application/sync/sync-engine.js';
import { emptySyncState } from '../../out-tsc/tests/domain/sync/merge.js';

function fakeDeps(now = 1000) {
  let state = emptySyncState();
  let seq = 0;
  return {
    deps: {
      state: {
        get: () => state,
        set: (s) => {
          state = s;
        },
      },
      clock: { now: () => now },
      ids: { newId: () => `id-${++seq}` },
    },
    get state() {
      return state;
    },
  };
}

describe('casos de uso de títulos', () => {
  it('addTitle nasce quero, sem marcação, no topo', () => {
    const f = fakeDeps();
    const item = addTitle(f.deps, { title: 'Duna 2', kind: 'filme', source: 'manual' });
    assert.equal(item.status, 'quero');
    assert.deepEqual(item.wantedBy, []);
    assert.equal(f.state.titles[0].id, item.id);
  });

  it('toggleTitleWanted marca e desmarca carimbando updatedAt', () => {
    const f = fakeDeps(5000);
    const item = addTitle(f.deps, { title: 'Duna 2', kind: 'filme', source: 'manual' });
    toggleTitleWanted(f.deps, item.id, 'julia');
    assert.deepEqual(f.state.titles[0].wantedBy, ['julia']);
    assert.equal(f.state.titles[0].updatedAt, 5000);
    toggleTitleWanted(f.deps, item.id, 'julia');
    assert.deepEqual(f.state.titles[0].wantedBy, []);
  });

  it('nota só em assistido, com clamp 1–5', () => {
    const f = fakeDeps();
    const item = addTitle(f.deps, { title: 'Duna 2', kind: 'filme', source: 'manual' });
    setTitleRating(f.deps, item.id, 'leonardo', 5);
    assert.equal(f.state.titles[0].ratingLeonardo, undefined);
    setTitleStatus(f.deps, item.id, 'assistido');
    setTitleRating(f.deps, item.id, 'leonardo', 9);
    assert.equal(f.state.titles[0].ratingLeonardo, 5);
  });

  it('removeTitle gera tombstone', () => {
    const f = fakeDeps(7000);
    const item = addTitle(f.deps, { title: 'Duna 2', kind: 'filme', source: 'manual' });
    removeTitle(f.deps, item.id);
    assert.equal(f.state.titles.length, 0);
    assert.deepEqual(f.state.deleted, [{ id: item.id, kind: 'title', deletedAt: 7000 }]);
  });
});

describe('casos de uso de rolês', () => {
  it('addRole nasce ideia; status avança; remover gera tombstone', () => {
    const f = fakeDeps();
    const role = addRole(f.deps, { title: 'Jantar italiano', type: 'jantar' });
    assert.equal(role.status, 'ideia');
    toggleRoleWanted(f.deps, role.id, 'leonardo');
    toggleRoleWanted(f.deps, role.id, 'julia');
    assert.deepEqual(f.state.roles[0].wantedBy, ['leonardo', 'julia']);
    setRoleStatus(f.deps, role.id, 'feito');
    assert.equal(f.state.roles[0].status, 'feito');
    removeRole(f.deps, role.id);
    assert.equal(f.state.deleted[0].kind, 'role');
  });
});

describe('casos de uso de dados', () => {
  it('export/import/clearAll com tombstones (H2/B10)', () => {
    const f = fakeDeps();
    addTitle(f.deps, { title: 'Duna 2', kind: 'filme', source: 'manual' });
    const exported = exportData(f.deps);
    clearAll(f.deps);
    assert.equal(f.state.titles.length, 0);
    assert.equal(f.state.deleted.length, 1);
    // Reimportar o export antigo não ressuscita o apagado.
    const added = importData(f.deps, exported);
    assert.equal(added.titles, 0);
    assert.equal(f.state.titles.length, 0);
  });

  it('loadExamples preenche exemplos sem apagar o que existe', () => {
    const f = fakeDeps();
    addTitle(f.deps, { title: 'Meu filme', kind: 'filme', source: 'manual' });
    loadExamples(f.deps);
    assert.equal(f.state.titles.length, 3);
    assert.equal(f.state.roles.length, 1);
  });
});

function fakeCouple({ failJoin = false, failSync = false } = {}) {
  const calls = [];
  let state = emptySyncState();
  const engine = new SyncEngine({
    getState: () => state,
    applyState: (s) => {
      state = s;
    },
    transport: {
      get: async () => {
        if (failSync) throw new Error('rede caiu');
        return { kind: 'state', state: emptySyncState(), version: 0 };
      },
      put: async (s) => ({ state: s, version: 1 }),
    },
  });
  const deps = {
    couplePort: {
      create: async () => ({ coupleId: 'c1', code: 'K7M2QX9A', memberToken: 'tok' }),
      join: async () => {
        if (failJoin) throw Object.assign(new Error('404'), { status: 404 });
        return { coupleId: 'c1', memberToken: 'tok' };
      },
      regenerateCode: async () => ({ code: 'NOVO1234' }),
    },
    engine,
    saveSession: (s) => calls.push(['saveSession', s]),
    onEnterCloud: () => calls.push(['enterCloud']),
    onLeaveCloud: () => calls.push(['leaveCloud']),
  };
  return { deps, calls };
}

describe('casos de uso da central', () => {
  it('createCouple salva sessão, entra em cloud e devolve o código', async () => {
    const { deps, calls } = fakeCouple();
    const code = await createCouple(deps, 'leonardo');
    assert.equal(code, 'K7M2QX9A');
    assert.equal(calls[0][0], 'saveSession');
    assert.equal(calls[0][1].person, 'leonardo');
    assert.deepEqual(calls[1], ['enterCloud']);
  });

  it('join que falha não salva sessão (H3)', async () => {
    const { deps, calls } = fakeCouple({ failJoin: true });
    await assert.rejects(() => joinCouple(deps, 'K7M2QX9A', 'julia'));
    assert.equal(calls.length, 0);
  });

  it('join ok com sync falhando mantém a sessão (H3)', async () => {
    const { deps, calls } = fakeCouple({ failSync: true });
    await assert.rejects(() => joinCouple(deps, 'K7M2QX9A', 'julia'));
    assert.equal(calls[0][0], 'saveSession');
    assert.deepEqual(calls[1], ['enterCloud']);
  });

  it('leaveCouple limpa a sessão e sai de cloud', () => {
    const { deps, calls } = fakeCouple();
    leaveCouple(deps);
    assert.deepEqual(calls, [['leaveCloud'], ['saveSession', null]]);
  });

  it('regenerateCode atualiza o código na sessão', async () => {
    const { deps, calls } = fakeCouple();
    const session = { coupleId: 'c1', memberToken: 'tok', person: 'julia', code: 'K7M2QX9A' };
    const code = await regenerateCode(deps, session);
    assert.equal(code, 'NOVO1234');
    assert.equal(calls[0][1].code, 'NOVO1234');
  });
});

describe('caso de uso de busca', () => {
  it('consulta curta não chama o provedor', async () => {
    let called = false;
    const results = await searchTitles(
      {
        searchPort: {
          name: 'fake',
          kinds: ['serie'],
          search: async () => {
            called = true;
            return [];
          },
        },
      },
      ' a ',
      'serie',
    );
    assert.deepEqual(results, []);
    assert.equal(called, false);
  });

  it('erro do provedor registra e propaga (REQ-13)', async () => {
    let recorded = null;
    await assert.rejects(
      () =>
        searchTitles(
          {
            searchPort: {
              name: 'fake',
              kinds: ['serie'],
              search: async () => {
                throw new Error('TVMaze fora');
              },
            },
            onError: (err) => {
              recorded = err;
            },
          },
          'duna',
          'serie',
        ),
      /TVMaze fora/,
    );
    assert.equal(recorded.message, 'TVMaze fora');
  });
});

describe('busca com cancelamento (T20)', () => {
  it('só o resultado da última busca vale', async () => {
    const { LatestSearch } = await import(
      '../../out-tsc/tests/application/search/latest-search.js'
    );
    const latest = new LatestSearch();
    let resolveFirst;
    const first = latest.run(
      () =>
        new Promise((resolve) => {
          resolveFirst = () => resolve(['velho']);
        }),
    );
    const second = latest.run(async () => ['novo']);
    assert.deepEqual(await second, ['novo']);
    resolveFirst();
    assert.equal(await first, null);
  });

  it('erro de busca substituída é descartado; o da vigente propaga', async () => {
    const { LatestSearch } = await import(
      '../../out-tsc/tests/application/search/latest-search.js'
    );
    const latest = new LatestSearch();
    let rejectFirst;
    const first = latest.run(
      () =>
        new Promise((_, reject) => {
          rejectFirst = () => reject(new Error('velho falhou'));
        }),
    );
    const second = latest.run(async () => {
      throw new Error('vigente falhou');
    });
    await assert.rejects(second, /vigente falhou/);
    rejectFirst();
    assert.equal(await first, null);
  });
});
