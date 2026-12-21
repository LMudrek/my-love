// Módulos F5 (Renda, Gastos): um registro por mês com id
// determinístico, validações, ordenação e tombstones. Sem divisão/totais.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addExpense,
  editExpense,
  removeExpense,
  removeIncome,
  saveIncome,
} from '../../out-tsc/tests/application/modules/finance-use-cases.js';
import {
  formatMonthLong,
  incomeId,
  sortExpenses,
  sortIncomes,
} from '../../out-tsc/tests/domain/modules/finance.js';
import { emptySyncState, mergeSyncStates } from '../../out-tsc/tests/domain/sync/merge.js';
import { clearAllState, importIntoState } from '../../out-tsc/tests/domain/sync/tombstones.js';

function fakeDeps() {
  let state = emptySyncState();
  let id = 0;
  return {
    deps: {
      state: { get: () => state, set: (s) => (state = s) },
      clock: { now: () => 5000 },
      ids: { newId: () => `id-${++id}` },
    },
    get state() {
      return state;
    },
  };
}

describe('renda (F5)', () => {
  it('um registro por mês: salvar de novo edita o mesmo item (id determinístico)', () => {
    const f = fakeDeps();
    const first = saveIncome(f.deps, {
      month: '2026-12',
      incomeJuliaBRL: 5000,
      incomeLeonardoBRL: 7000,
      savedTogetherBRL: 2000,
    });
    assert.equal(first.id, 'renda-2026-12');
    assert.equal(first.id, incomeId('2026-12'));
    saveIncome(f.deps, { month: '2026-12', incomeJuliaBRL: 5500 });
    assert.equal(f.state.incomes.length, 1);
    assert.equal(f.state.incomes[0].incomeJuliaBRL, 5500);
    // Campo limpo (null) propaga na edição, não mantém o antigo.
    assert.equal(f.state.incomes[0].incomeLeonardoBRL, null);
    saveIncome(f.deps, { month: '2027-01', savedTogetherBRL: 1000 });
    assert.equal(f.state.incomes.length, 2);
    assert.deepEqual(
      sortIncomes(f.state.incomes).map((i) => i.month),
      ['2027-01', '2026-12'],
    );
    removeIncome(f.deps, 'renda-2026-12');
    assert.deepEqual(f.state.deleted, [
      { id: 'renda-2026-12', kind: 'income', deletedAt: 5000 },
    ]);
  });

  it('validação: mês válido e valores não-negativos; mês por extenso', () => {
    const f = fakeDeps();
    assert.throws(() => saveIncome(f.deps, { month: '2026-13' }));
    assert.throws(() => saveIncome(f.deps, { month: 'dezembro' }));
    assert.throws(() => saveIncome(f.deps, { month: '2026-12', incomeJuliaBRL: -1 }));
    assert.throws(() => saveIncome(f.deps, { month: '2026-12', savedTogetherBRL: -1 }));
    assert.deepEqual(f.state.incomes, []);
    assert.equal(formatMonthLong('2026-12'), 'dezembro de 2026');
  });

  it('dois aparelhos criando o mesmo mês convergem p/ um item no merge', () => {
    const a = fakeDeps();
    const b = fakeDeps();
    saveIncome(a.deps, { month: '2026-12', incomeJuliaBRL: 5000 });
    saveIncome(b.deps, { month: '2026-12', incomeLeonardoBRL: 7000 });
    const merged = mergeSyncStates(a.state, b.state);
    assert.equal(merged.incomes.length, 1);
    assert.equal(merged.incomes[0].id, 'renda-2026-12');
  });
});

describe('gastos (F5)', () => {
  it('CRUD com tombstone e ordenação por data desc', () => {
    const f = fakeDeps();
    const a = addExpense(f.deps, {
      title: 'Mercado',
      amountBRL: 350.5,
      date: '2026-12-20',
      who: 'casal',
    });
    addExpense(f.deps, { title: 'Cinema', amountBRL: 112.8, date: '2026-12-21', who: 'leonardo' });
    assert.deepEqual(
      sortExpenses(f.state.expenses).map((e) => e.title),
      ['Cinema', 'Mercado'],
    );
    editExpense(f.deps, a.id, { title: 'Mercado do mês', amountBRL: 400, date: '2026-12-20', who: 'julia' });
    assert.equal(f.state.expenses.find((e) => e.id === a.id).amountBRL, 400);
    removeExpense(f.deps, a.id);
    assert.deepEqual(f.state.deleted, [{ id: a.id, kind: 'expense', deletedAt: 5000 }]);
  });

  it('validação: descrição, valor > 0 e data real', () => {
    const f = fakeDeps();
    assert.throws(() =>
      addExpense(f.deps, { title: ' ', amountBRL: 10, date: '2026-12-21', who: 'casal' }),
    );
    assert.throws(() =>
      addExpense(f.deps, { title: 'X', amountBRL: 0, date: '2026-12-21', who: 'casal' }),
    );
    assert.throws(() =>
      addExpense(f.deps, { title: 'X', amountBRL: -5, date: '2026-12-21', who: 'casal' }),
    );
    assert.throws(() =>
      addExpense(f.deps, { title: 'X', amountBRL: 10, date: '2026-02-30', who: 'casal' }),
    );
    assert.deepEqual(f.state.expenses, []);
  });
});

describe('export/import/apagar tudo com módulos F5', () => {
  it('export v2 → import traz renda/gastos; apagar tudo propaga', () => {
    const f = fakeDeps();
    saveIncome(f.deps, { month: '2026-12', incomeJuliaBRL: 5000 });
    addExpense(f.deps, { title: 'Mercado', amountBRL: 350, date: '2026-12-20', who: 'casal' });
    const exported = { version: 2, ...structuredClone(f.state) };
    const imported = importIntoState(emptySyncState(), exported, 9000);
    assert.equal(imported.state.incomes.length, 1);
    assert.equal(imported.state.expenses.length, 1);
    assert.equal(imported.addedTotal, 2);

    const cleared = clearAllState(f.state, 9999);
    assert.deepEqual(
      cleared.deleted.map((d) => d.kind).sort(),
      ['expense', 'income'],
    );
    const merged = mergeSyncStates(cleared, f.state);
    assert.deepEqual(merged.incomes, []);
    assert.deepEqual(merged.expenses, []);
  });
});
