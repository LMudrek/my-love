import {
  editModuleItem,
  isValidDate,
  isValidMoney,
  ModuleItem,
  stampAllFields,
} from './field';

/**
 * Casamento (F3): data em item singleton de configuração + fornecedores
 * manuais (o equivalente nosso da planilha do artefato — sem planilha,
 * sem tarefas). A data padrão do casal é 19/08/2028; editar salva a
 * configuração e ela sincroniza como qualquer item.
 */

export const WEDDING_CONFIG_ID = 'casamento-data';
export const DEFAULT_WEDDING_DATE = '2028-08-19';

export interface WeddingConfig extends ModuleItem {
  id: typeof WEDDING_CONFIG_ID;
  date: string | null; // YYYY-MM-DD ou null (limpo → volta ao padrão na UI)
  estimatedTotalBRL: number | null; // estimativa original do casamento inteiro
}

export const WEDDING_FIELDS = ['date', 'estimatedTotalBRL'] as const;

export function createWeddingConfig(
  date: string | null,
  now: number,
  estimatedTotalBRL: number | null = null,
): WeddingConfig {
  if (date !== null && !isValidDate(date)) throw new Error('Data do casamento inválida.');
  if (!isValidMoney(estimatedTotalBRL)) {
    throw new Error('A estimativa não pode ser negativa.');
  }
  return stampAllFields(
    { id: WEDDING_CONFIG_ID, date, estimatedTotalBRL, createdAt: now, updatedAt: now },
    WEDDING_FIELDS,
    now,
  );
}

export function editWeddingConfig(
  item: WeddingConfig,
  date: string | null,
  now: number,
  estimatedTotalBRL: number | null = item.estimatedTotalBRL ?? null,
): WeddingConfig {
  if (date !== null && !isValidDate(date)) throw new Error('Data do casamento inválida.');
  if (!isValidMoney(estimatedTotalBRL)) {
    throw new Error('A estimativa não pode ser negativa.');
  }
  return editModuleItem(item, { date, estimatedTotalBRL }, WEDDING_FIELDS, now);
}

/** Data efetiva: a salva, ou o padrão do casal quando não há config. */
export function effectiveWeddingDate(config: WeddingConfig | undefined): string {
  return config?.date ?? DEFAULT_WEDDING_DATE;
}

/**
 * Contagem regressiva só em dias (como no artefato): > 0 dias
 * restantes, 0 = é hoje, < 0 = já casaram. Diferença em dias de
 * calendário (UTC sobre as datas, sem hora do aparelho interferir).
 */
export function weddingDaysRemaining(date: string, today: string): number {
  const toDays = (value: string): number => {
    const [y, m, d] = value.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 86_400_000;
  };
  return toDays(date) - toDays(today);
}

export type VendorStatus = 'cotando' | 'fechado';
export const VENDOR_STATUSES: readonly VendorStatus[] = ['cotando', 'fechado'];
export const VENDOR_STATUS_LABELS: Record<VendorStatus, string> = {
  cotando: 'Cotando',
  fechado: 'Fechado',
};

export interface VendorItem extends ModuleItem {
  name: string; // fornecedor
  service: string;
  contact: string;
  totalBRL: number | null;
  paidBRL: number | null;
  paidByLeonardoBRL: number | null; // quanto do já pago saiu do Leonardo
  paidByJuliaBRL: number | null; // quanto do já pago saiu da Júlia
  estimatedBRL: number | null; // quanto tinham estimado para este fornecedor
  dueDate: string | null; // próximo prazo (YYYY-MM-DD)
  notes: string;
  status: VendorStatus;
}

export const VENDOR_FIELDS = [
  'name',
  'service',
  'contact',
  'totalBRL',
  'paidBRL',
  'paidByLeonardoBRL',
  'paidByJuliaBRL',
  'estimatedBRL',
  'dueDate',
  'notes',
  'status',
] as const;

export interface NewVendor {
  name: string;
  service?: string;
  contact?: string;
  totalBRL?: number | null;
  paidBRL?: number | null;
  paidByLeonardoBRL?: number | null;
  paidByJuliaBRL?: number | null;
  estimatedBRL?: number | null;
  dueDate?: string | null;
  notes?: string;
  status: VendorStatus;
}

function normalizeVendor(data: NewVendor): Omit<VendorItem, keyof ModuleItem> {
  const name = data.name.trim();
  if (!name) throw new Error('Fornecedor precisa de nome.');
  const totalBRL = data.totalBRL ?? null;
  const paidBRL = data.paidBRL ?? null;
  const paidByLeonardoBRL = data.paidByLeonardoBRL ?? null;
  const paidByJuliaBRL = data.paidByJuliaBRL ?? null;
  const estimatedBRL = data.estimatedBRL ?? null;
  if (
    !isValidMoney(totalBRL) ||
    !isValidMoney(paidBRL) ||
    !isValidMoney(paidByLeonardoBRL) ||
    !isValidMoney(paidByJuliaBRL) ||
    !isValidMoney(estimatedBRL)
  ) {
    throw new Error('Valores do fornecedor não podem ser negativos.');
  }
  if (
    paidBRL !== null &&
    paidByLeonardoBRL !== null &&
    paidByJuliaBRL !== null &&
    paidByLeonardoBRL + paidByJuliaBRL > paidBRL
  ) {
    throw new Error('A soma do que cada um pagou não pode passar do já pago.');
  }
  const dueDate = data.dueDate ? data.dueDate : null;
  if (dueDate !== null && !isValidDate(dueDate)) throw new Error('Prazo inválido.');
  return {
    name,
    service: (data.service ?? '').trim(),
    contact: (data.contact ?? '').trim(),
    totalBRL,
    paidBRL,
    paidByLeonardoBRL,
    paidByJuliaBRL,
    estimatedBRL,
    dueDate,
    notes: (data.notes ?? '').trim(),
    status: data.status,
  };
}

export function createVendorItem(id: string, data: NewVendor, now: number): VendorItem {
  return stampAllFields(
    { id, ...normalizeVendor(data), createdAt: now, updatedAt: now },
    VENDOR_FIELDS,
    now,
  );
}

export function editVendorItem(item: VendorItem, data: NewVendor, now: number): VendorItem {
  return editModuleItem(item, normalizeVendor(data), VENDOR_FIELDS, now);
}

/** Falta pagar de um fornecedor (nunca negativa). */
export function vendorRemaining(item: VendorItem): number {
  return Math.max(0, (item.totalBRL ?? 0) - (item.paidBRL ?? 0));
}

export interface WeddingSummary {
  totalBRL: number;
  paidBRL: number;
  remainingBRL: number;
}

/** Resumo financeiro: só fornecedores fechados (cotação não é compromisso). */
export function weddingSummary(vendors: VendorItem[]): WeddingSummary {
  const closed = vendors.filter((v) => v.status === 'fechado');
  const totalBRL = closed.reduce((sum, v) => sum + (v.totalBRL ?? 0), 0);
  const paidBRL = closed.reduce((sum, v) => sum + (v.paidBRL ?? 0), 0);
  return { totalBRL, paidBRL, remainingBRL: Math.max(0, totalBRL - paidBRL) };
}

export interface VendorDeadline {
  vendor: VendorItem;
  dueDate: string;
  remainingBRL: number;
  overdue: boolean;
}

/** Prazos derivados: fechados com próximo prazo e falta > 0, por data. */
export function vendorDeadlines(vendors: VendorItem[], today: string): VendorDeadline[] {
  return vendors
    .filter((v) => v.status === 'fechado' && v.dueDate !== null && vendorRemaining(v) > 0)
    .map((vendor) => ({
      vendor,
      dueDate: vendor.dueDate as string,
      remainingBRL: vendorRemaining(vendor),
      overdue: (vendor.dueDate as string) < today,
    }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export interface PaidByPersonSummary {
  leonardoBRL: number;
  juliaBRL: number;
  /** true quando algum fornecedor fechado tem divisão registrada. */
  hasData: boolean;
}

/** Quem já pagou quanto: soma da divisão só dos fornecedores fechados.
 * Fornecedor antigo sem os campos conta como sem divisão (null). */
export function paidByPersonSummary(vendors: VendorItem[]): PaidByPersonSummary {
  const closed = vendors.filter((v) => v.status === 'fechado');
  return {
    leonardoBRL: closed.reduce((sum, v) => sum + (v.paidByLeonardoBRL ?? 0), 0),
    juliaBRL: closed.reduce((sum, v) => sum + (v.paidByJuliaBRL ?? 0), 0),
    hasData: closed.some(
      (v) => (v.paidByLeonardoBRL ?? 0) > 0 || (v.paidByJuliaBRL ?? 0) > 0,
    ),
  };
}

export type VendorPaidBy =
  | { kind: 'none' }
  | { kind: 'leonardo' }
  | { kind: 'julia' }
  | { kind: 'split'; leonardoBRL: number; juliaBRL: number };

/** Selo "quem pagou" do card: sem divisão registrada, nenhum selo. */
export function vendorPaidBy(item: VendorItem): VendorPaidBy {
  const leonardo = item.paidByLeonardoBRL ?? 0;
  const julia = item.paidByJuliaBRL ?? 0;
  if (leonardo > 0 && julia > 0) return { kind: 'split', leonardoBRL: leonardo, juliaBRL: julia };
  if (leonardo > 0) return { kind: 'leonardo' };
  if (julia > 0) return { kind: 'julia' };
  return { kind: 'none' };
}

export interface EstimateSummary {
  estimatedTotalBRL: number | null;
  closedBRL: number;
  paidBRL: number;
  /** % do estimado já fechado (null sem estimativa total). */
  closedPercent: number | null;
  /** Estimado que ainda não virou contrato (null sem os dois dados). */
  stillToCloseBRL: number | null;
  /** Soma das estimativas só dos fornecedores fechados que têm uma. */
  estimatedClosedBRL: number;
  /** Fechado vs estimado dessas categorias, em % (null sem estimativa). */
  variancePercent: number | null;
  /** % do fechado já pago (null sem nada fechado). */
  paidPercent: number | null;
}

/** Estimativa x realidade: o que imaginaram gastar, o que já fecharam
 * e o que ainda falta fechar. Sem estimativa, nada é inventado. */
export function estimateSummary(
  vendors: VendorItem[],
  estimatedTotalBRL: number | null,
): EstimateSummary {
  const closed = vendors.filter((v) => v.status === 'fechado');
  const closedBRL = closed.reduce((sum, v) => sum + (v.totalBRL ?? 0), 0);
  const paidBRL = closed.reduce((sum, v) => sum + (v.paidBRL ?? 0), 0);
  const estimatedClosed = closed.filter((v) => v.estimatedBRL !== null && v.estimatedBRL !== undefined);
  const estimatedClosedBRL = estimatedClosed.reduce(
    (sum, v) => sum + (v.estimatedBRL ?? 0),
    0,
  );
  // Variância compara só as categorias com estimativa: fechar acima do
  // que imaginaram para elas é o sinal de alinhamento do orçamento.
  const closedWithEstimateBRL = estimatedClosed.reduce(
    (sum, v) => sum + (v.totalBRL ?? 0),
    0,
  );
  return {
    estimatedTotalBRL,
    closedBRL,
    paidBRL,
    closedPercent:
      estimatedTotalBRL !== null && estimatedTotalBRL > 0
        ? (closedBRL / estimatedTotalBRL) * 100
        : null,
    stillToCloseBRL:
      estimatedTotalBRL !== null && estimatedClosed.length > 0
        ? Math.max(0, estimatedTotalBRL - estimatedClosedBRL)
        : null,
    estimatedClosedBRL,
    variancePercent:
      estimatedClosedBRL > 0
        ? ((closedWithEstimateBRL - estimatedClosedBRL) / estimatedClosedBRL) * 100
        : null,
    paidPercent: closedBRL > 0 ? (paidBRL / closedBRL) * 100 : null,
  };
}

/** Variância do card: % acima do estimado (null sem estimativa/total). */
export function vendorEstimateVariance(item: VendorItem): number | null {
  if (!item.estimatedBRL || item.totalBRL === null) return null;
  return ((item.totalBRL - item.estimatedBRL) / item.estimatedBRL) * 100;
}

/** % do valor fechado já pago, para a mini-barra do card (0–100). */
export function vendorPaidPercent(item: VendorItem): number | null {
  if (!item.totalBRL || item.totalBRL <= 0) return null;
  const percent = ((item.paidBRL ?? 0) / item.totalBRL) * 100;
  return Math.min(100, Math.max(0, percent));
}

export type BudgetAlignment = 'dentro' | 'acima' | 'sem-estimativa';

/** Alinhamento de um fornecedor com a estimativa dele. Margem de 0,5%
 * conta como dentro, para arredondamento não virar alerta. */
export function vendorAlignment(item: VendorItem): BudgetAlignment {
  const variance = vendorEstimateVariance(item);
  if (variance === null) return 'sem-estimativa';
  return variance > 0.5 ? 'acima' : 'dentro';
}

/** Alinhamento geral: mesma margem sobre a variância das categorias
 * fechadas com estimativa. */
export function budgetAlignment(summary: EstimateSummary): BudgetAlignment {
  if (summary.variancePercent === null) return 'sem-estimativa';
  return summary.variancePercent > 0.5 ? 'acima' : 'dentro';
}
