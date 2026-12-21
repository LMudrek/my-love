import {
  editModuleItem,
  isValidDate,
  isValidMoney,
  isValidMonth,
  ModuleItem,
  stampAllFields,
} from './field';

/**
 * Renda mensal + Gastos (paridade, UI na F5). Renda: um registro por
 * mês, id determinístico `renda-YYYY-MM` — os dois aparelhos criando o
 * mesmo mês offline convergem para um item só no merge (com `fieldAt`,
 * sem perder o campo de cada um). Sem nenhum cálculo derivado nem
 * divisão de gastos (não existe no artefato).
 */

export type Who = 'julia' | 'leonardo' | 'casal';
export const WHO_VALUES: readonly Who[] = ['julia', 'leonardo', 'casal'];
export const WHO_LABELS: Record<Who, string> = {
  julia: 'Júlia',
  leonardo: 'Leonardo',
  casal: 'Casal',
};

export interface IncomeItem extends ModuleItem {
  month: string; // YYYY-MM
  incomeJuliaBRL: number | null;
  incomeLeonardoBRL: number | null;
  savedTogetherBRL: number | null;
}

export const INCOME_FIELDS = [
  'month',
  'incomeJuliaBRL',
  'incomeLeonardoBRL',
  'savedTogetherBRL',
] as const;

export function incomeId(month: string): string {
  return `renda-${month}`;
}

export interface NewIncome {
  month: string;
  incomeJuliaBRL?: number | null;
  incomeLeonardoBRL?: number | null;
  savedTogetherBRL?: number | null;
}

function normalizeIncome(data: NewIncome): Omit<IncomeItem, keyof ModuleItem> {
  if (!isValidMonth(data.month)) throw new Error('Mês da renda inválido (use AAAA-MM).');
  const values = {
    incomeJuliaBRL: data.incomeJuliaBRL ?? null,
    incomeLeonardoBRL: data.incomeLeonardoBRL ?? null,
    savedTogetherBRL: data.savedTogetherBRL ?? null,
  };
  for (const value of Object.values(values)) {
    if (!isValidMoney(value)) throw new Error('Valores da renda não podem ser negativos.');
  }
  return { month: data.month, ...values };
}

export function createIncomeItem(data: NewIncome, now: number): IncomeItem {
  const normalized = normalizeIncome(data);
  return stampAllFields(
    { id: incomeId(normalized.month), ...normalized, createdAt: now, updatedAt: now },
    INCOME_FIELDS,
    now,
  );
}

export function editIncomeItem(item: IncomeItem, data: NewIncome, now: number): IncomeItem {
  const normalized = normalizeIncome(data);
  if (normalized.month !== item.month) {
    throw new Error('O mês da renda não muda na edição (é a identidade do registro).');
  }
  return editModuleItem(item, normalized, INCOME_FIELDS, now);
}

export interface ExpenseItem extends ModuleItem {
  title: string;
  amountBRL: number; // > 0
  date: string; // YYYY-MM-DD
  who: Who;
}

export const EXPENSE_FIELDS = ['title', 'amountBRL', 'date', 'who'] as const;

export interface NewExpense {
  title: string;
  amountBRL: number;
  date: string;
  who: Who;
}

function normalizeExpense(data: NewExpense): Omit<ExpenseItem, keyof ModuleItem> {
  const title = data.title.trim();
  if (!title) throw new Error('Gasto precisa de título.');
  if (!Number.isFinite(data.amountBRL) || data.amountBRL <= 0) {
    throw new Error('Valor do gasto precisa ser maior que zero.');
  }
  if (!isValidDate(data.date)) throw new Error('Data do gasto inválida.');
  return { title, amountBRL: data.amountBRL, date: data.date, who: data.who };
}

export function createExpenseItem(id: string, data: NewExpense, now: number): ExpenseItem {
  return stampAllFields(
    { id, ...normalizeExpense(data), createdAt: now, updatedAt: now },
    EXPENSE_FIELDS,
    now,
  );
}

export function editExpenseItem(item: ExpenseItem, data: NewExpense, now: number): ExpenseItem {
  return editModuleItem(item, normalizeExpense(data), EXPENSE_FIELDS, now);
}

/** Renda: mês mais recente primeiro. */
export function sortIncomes(incomes: IncomeItem[]): IncomeItem[] {
  return [...incomes].sort((a, b) => b.month.localeCompare(a.month));
}

/** Gastos: data mais recente primeiro, depois título. Sem totais. */
export function sortExpenses(expenses: ExpenseItem[]): ExpenseItem[] {
  return [...expenses].sort(
    (a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'pt-BR'),
  );
}

const MONTHS_PT = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
] as const;

/** `2026-12` → `dezembro de 2026`. */
export function formatMonthLong(month: string): string {
  const [year, m] = month.split('-').map(Number);
  return `${MONTHS_PT[m - 1]} de ${year}`;
}
