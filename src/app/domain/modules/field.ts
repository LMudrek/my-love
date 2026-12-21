/**
 * Base dos itens dos módulos novos (F3, SyncStateV2): carimbo por campo
 * (`fieldAt`) e edição que carimba só o que mudou.
 *
 * Por que `fieldAt`: o merge escalar antigo decide pelo `updatedAt` do
 * item inteiro — edições concorrentes em campos diferentes (um edita a
 * renda da Júlia, o outro a do Leo, no mesmo mês) se apagariam. Com
 * carimbo por campo, cada campo decide pelo seu próprio instante.
 *
 * Limpar campo propaga com valor explícito definido (string `''` ou
 * `null`), nunca `undefined` — lição F1: o merge pula `undefined` do
 * lado mais novo e o valor antigo sobreviveria. Por isso os campos
 * opcionais dos módulos novos nascem sempre presentes (`''`/`null`).
 */

export interface ModuleItem {
  id: string;
  createdAt: number;
  updatedAt?: number;
  fieldAt?: Record<string, number>;
}

/** Carimba todos os campos de dados na criação (convergência de itens
 * criados offline nos dois aparelhos, ex.: renda do mesmo mês). */
export function stampAllFields<T extends ModuleItem>(item: T, fields: readonly string[], now: number): T {
  const fieldAt: Record<string, number> = {};
  for (const field of fields) fieldAt[field] = now;
  return { ...item, fieldAt };
}

/**
 * Edição de um item de módulo: aplica o patch, carimba em `fieldAt` só
 * os campos cujo valor mudou e atualiza `updatedAt`. Patch sem mudança
 * devolve o item como está (nenhuma decisão nova para o merge).
 */
export function editModuleItem<T extends ModuleItem>(
  item: T,
  patch: Partial<T>,
  fields: readonly string[],
  now: number,
): T {
  const changed: string[] = [];
  for (const field of fields) {
    if (field in patch && !Object.is(patch[field as keyof T], item[field as keyof T])) {
      changed.push(field);
    }
  }
  if (changed.length === 0) return item;
  const fieldAt = { ...item.fieldAt };
  for (const field of changed) fieldAt[field] = now;
  return { ...item, ...patch, fieldAt, updatedAt: now };
}

/** Data real `YYYY-MM-DD` (rejeita 2026-02-30, mês 13 etc.). */
export function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** Mês `YYYY-MM` com mês 01–12. */
export function isValidMonth(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** Hora `HH:MM` (00:00–23:59). */
export function isValidTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** Dinheiro finito e não-negativo (ou `null` = campo limpo). */
export function isValidMoney(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
}
