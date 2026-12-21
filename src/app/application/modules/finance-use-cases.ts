import {
  createExpenseItem,
  createIncomeItem,
  editExpenseItem,
  editIncomeItem,
  ExpenseItem,
  incomeId,
  IncomeItem,
  NewExpense,
  NewIncome,
} from '../../domain/modules/finance';
import { removeFromState } from '../../domain/sync/tombstones';
import { CatalogDeps } from '../catalog/catalog-state';

/** Casos de uso de Renda + Gastos (F5). Renda: um registro por mês,
 * id determinístico — salvar o mesmo mês edita o mesmo item (upsert),
 * nunca duplica. Sem cálculo de divisão/totais (não existe no artefato). */

export function saveIncome(deps: CatalogDeps, data: NewIncome): IncomeItem {
  const s = deps.state.get();
  const now = deps.clock.now();
  const current = s.incomes.find((item) => item.id === incomeId(data.month));
  if (current) {
    const edited = editIncomeItem(current, data, now);
    deps.state.set({
      ...s,
      incomes: s.incomes.map((item) => (item.id === edited.id ? edited : item)),
    });
    return edited;
  }
  const item = createIncomeItem(data, now);
  deps.state.set({ ...s, incomes: [item, ...s.incomes] });
  return item;
}

export function removeIncome(deps: CatalogDeps, id: string): void {
  deps.state.set(removeFromState(deps.state.get(), 'incomes', id, deps.clock.now()));
}

export function addExpense(deps: CatalogDeps, data: NewExpense): ExpenseItem {
  const item = createExpenseItem(deps.ids.newId(), data, deps.clock.now());
  const s = deps.state.get();
  deps.state.set({ ...s, expenses: [item, ...s.expenses] });
  return item;
}

export function editExpense(deps: CatalogDeps, id: string, data: NewExpense): void {
  const s = deps.state.get();
  deps.state.set({
    ...s,
    expenses: s.expenses.map((item) =>
      item.id === id ? editExpenseItem(item, data, deps.clock.now()) : item,
    ),
  });
}

export function removeExpense(deps: CatalogDeps, id: string): void {
  deps.state.set(removeFromState(deps.state.get(), 'expenses', id, deps.clock.now()));
}
