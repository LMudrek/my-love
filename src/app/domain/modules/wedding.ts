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
}

export const WEDDING_FIELDS = ['date'] as const;

export function createWeddingConfig(date: string | null, now: number): WeddingConfig {
  if (date !== null && !isValidDate(date)) throw new Error('Data do casamento inválida.');
  return stampAllFields(
    { id: WEDDING_CONFIG_ID, date, createdAt: now, updatedAt: now },
    WEDDING_FIELDS,
    now,
  );
}

export function editWeddingConfig(
  item: WeddingConfig,
  date: string | null,
  now: number,
): WeddingConfig {
  if (date !== null && !isValidDate(date)) throw new Error('Data do casamento inválida.');
  return editModuleItem(item, { date }, WEDDING_FIELDS, now);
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
  dueDate?: string | null;
  notes?: string;
  status: VendorStatus;
}

function normalizeVendor(data: NewVendor): Omit<VendorItem, keyof ModuleItem> {
  const name = data.name.trim();
  if (!name) throw new Error('Fornecedor precisa de nome.');
  const totalBRL = data.totalBRL ?? null;
  const paidBRL = data.paidBRL ?? null;
  if (!isValidMoney(totalBRL) || !isValidMoney(paidBRL)) {
    throw new Error('Valores do fornecedor não podem ser negativos.');
  }
  const dueDate = data.dueDate ? data.dueDate : null;
  if (dueDate !== null && !isValidDate(dueDate)) throw new Error('Prazo inválido.');
  return {
    name,
    service: (data.service ?? '').trim(),
    contact: (data.contact ?? '').trim(),
    totalBRL,
    paidBRL,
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
