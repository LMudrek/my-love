/**
 * Validação do PUT /api/sync (T24 + F3 SyncStateV2).
 * - 413 se o corpo passa de 256 KB ou se uma coleção passa do seu teto
 *   (titles/roles 200, agenda 300, vendors 100, trips 200, incomes 240,
 *   expenses 500, wishes 200, market 300, wedding 1). `deleted` não dá
 *   413: tombstone acima de 1000 é podado no merge (auto-cura,
 *   `capTombstones`). Carimbo futuro é clampado a now+skew
 *   (`clampFutureStamp`).
 * - Allowlist + tipos + enums + tetos de texto por coleção: campo fora
 *   da allowlist é descartado; item inválido é descartado da
 *   persistência (nunca 500, nunca bloqueia o sync do resto — um item
 *   envenenado não pode travar a central para sempre).
 * - Coleção ausente no corpo = "sem opinião" (cliente antigo): quem
 *   trata é o handler, preservando o que está no D1.
 * - As chaves `__proto__`/`constructor`/`prototype` nunca entram.
 *
 * Espelho da validação do front (domain/sync/validation.ts); o teste de
 * contrato prova o comportamento observável dos dois.
 */

export const MAX_SYNC_BODY_BYTES = 256 * 1024;
export const MAX_TITLES = 200;
export const MAX_ROLES = 200;
export const MAX_DELETED = 1000;

export const COLLECTION_LIMITS: Record<string, number> = {
  titles: MAX_TITLES,
  roles: MAX_ROLES,
  agenda: 300,
  wedding: 1,
  vendors: 100,
  trips: 200,
  incomes: 240,
  expenses: 500,
  wishes: 200,
  market: 300,
  deleted: MAX_DELETED,
};

/** Coleções novas: tabela genérica `items`, `area` = chave. */
export const MODULE_AREAS = [
  'agenda',
  'wedding',
  'vendors',
  'trips',
  'incomes',
  'expenses',
  'wishes',
  'market',
] as const;

export const TOMBSTONE_KINDS = [
  'title',
  'role',
  'agenda',
  'wedding',
  'vendor',
  'trip',
  'income',
  'expense',
  'wish',
  'market',
] as const;

/**
 * Teto de carimbo futuro (lote corretivo pré-merge do MCP): carimbo de
 * cliente (`createdAt`/`updatedAt`/`fieldAt`/`wantedAt`/`deletedAt`)
 * nunca passa de `now + MAX_FUTURE_SKEW_MS` na sanitização. Sem isso,
 * um aparelho (ou abusador com token) gravava carimbo no ano 9999 e
 * envenenava o merge para sempre: nenhuma edição legítima posterior
 * ganhava do carimbo futuro, e o tombstone futuro apagava qualquer
 * recriação. 5 min cobre relógio de aparelho adiantado sem abrir
 * janela longa de envenenamento.
 */
export const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

/** Limita um carimbo ao teto de futuro aceito (ver acima). */
export function clampFutureStamp(stamp: number, now: number = Date.now()): number {
  return Math.min(stamp, now + MAX_FUTURE_SKEW_MS);
}

const MAX_TEXT = 200;
const MAX_NOTES = 1000;
const MAX_LINK = 500;
const MAX_ID = 128;
const MAX_MONEY = 100_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.length <= max ? value : undefined;
}

function asFinite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asEnum(value: unknown, allowed: readonly string[]): string | undefined {
  return typeof value === 'string' && allowed.includes(value) ? value : undefined;
}

function isValidDate(value: unknown): value is string {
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

function isValidMonth(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

function isValidTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function clearableMoney(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return null;
  const money = asFinite(value);
  return money !== undefined && money >= 0 && money <= MAX_MONEY ? money : undefined;
}

function clearableDate(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  return isValidDate(value) ? value : undefined;
}

function clearableText(value: unknown, max = MAX_TEXT): string | null {
  if (value === undefined) return '';
  const text = asString(value, max);
  return text === undefined ? null : text;
}

function sanitizeFieldAt(
  value: unknown,
  fields: readonly string[],
): Record<string, number> | undefined {
  if (!isRecord(value)) return undefined;
  const fieldAt: Record<string, number> = {};
  for (const field of fields) {
    const stamp = asFinite(value[field]);
    if (stamp !== undefined && stamp >= 0) fieldAt[field] = clampFutureStamp(stamp);
  }
  return Object.keys(fieldAt).length > 0 ? fieldAt : undefined;
}

type CleanItem = Record<string, unknown> & { id: string; createdAt: number };

function baseItem(value: Record<string, unknown>, fields: readonly string[]): CleanItem | null {
  const id = asString(value['id'], MAX_ID);
  const createdAt = asFinite(value['createdAt']);
  if (!id || createdAt === undefined || createdAt < 0) return null;
  const item: CleanItem = { id, createdAt: clampFutureStamp(createdAt) };
  const updatedAt = asFinite(value['updatedAt']);
  if (updatedAt !== undefined && updatedAt >= 0) {
    item['updatedAt'] = clampFutureStamp(updatedAt);
  }
  const fieldAt = sanitizeFieldAt(value['fieldAt'], fields);
  if (fieldAt !== undefined) item['fieldAt'] = fieldAt;
  return item;
}

const PEOPLE = ['leonardo', 'julia'] as const;
const WHO = ['julia', 'leonardo', 'casal'] as const;

function sanitizeWantedBy(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const wanted: string[] = [];
  for (const entry of value) {
    const person = asEnum(entry, PEOPLE);
    if (person && !wanted.includes(person)) wanted.push(person);
  }
  return wanted;
}

function sanitizeWantedAt(value: unknown): Record<string, number> | undefined {
  if (!isRecord(value)) return undefined;
  const wantedAt: Record<string, number> = {};
  for (const person of PEOPLE) {
    const stamp = asFinite(value[person]);
    if (stamp !== undefined && stamp >= 0) wantedAt[person] = clampFutureStamp(stamp);
  }
  return Object.keys(wantedAt).length > 0 ? wantedAt : undefined;
}

/** Título do MVP 1: reparo generoso (enum inválido → padrão), item só
 * cai sem id/título/createdAt válidos — dado atual do casal não some. */
export function sanitizeTitle(item: unknown): CleanItem | null {
  if (!isRecord(item)) return null;
  const base = baseItem(item, []);
  const title = asString(item['title'], 500);
  if (!base || title === undefined) return null;
  const clean: CleanItem = {
    ...base,
    title,
    kind: asEnum(item['kind'], ['filme', 'serie']) ?? 'filme',
    source: asEnum(item['source'], ['tvmaze', 'tmdb', 'manual']) ?? 'manual',
    wantedBy: sanitizeWantedBy(item['wantedBy']),
    status: asEnum(item['status'], ['quero', 'assistindo', 'assistido']) ?? 'quero',
  };
  const year = asFinite(item['year']);
  if (year !== undefined) clean['year'] = year;
  const posterUrl = asString(item['posterUrl'], 1000);
  if (posterUrl !== undefined) clean['posterUrl'] = posterUrl;
  const synopsis = asString(item['synopsis'], 5000);
  if (synopsis !== undefined) clean['synopsis'] = synopsis;
  const whereToWatch = asString(item['whereToWatch'], MAX_TEXT);
  if (whereToWatch !== undefined) clean['whereToWatch'] = whereToWatch;
  const externalId = asString(item['externalId'], MAX_TEXT);
  if (externalId !== undefined) clean['externalId'] = externalId;
  const wantedAt = sanitizeWantedAt(item['wantedAt']);
  if (wantedAt !== undefined) clean['wantedAt'] = wantedAt;
  for (const field of ['ratingLeonardo', 'ratingJulia'] as const) {
    const rating = asFinite(item[field]);
    if (rating !== undefined && rating >= 1 && rating <= 5) clean[field] = rating;
  }
  return clean;
}

export function sanitizeRole(item: unknown): CleanItem | null {
  if (!isRecord(item)) return null;
  const base = baseItem(item, []);
  const title = asString(item['title'], 500);
  if (!base || title === undefined) return null;
  const clean: CleanItem = {
    ...base,
    title,
    type:
      asEnum(item['type'], ['jantar', 'cinema', 'em casa', 'ao ar livre', 'viagem curta']) ??
      'jantar',
    wantedBy: sanitizeWantedBy(item['wantedBy']),
    status: asEnum(item['status'], ['ideia', 'fazendo', 'feito']) ?? 'ideia',
  };
  const place = asString(item['place'], MAX_TEXT);
  if (place !== undefined) clean['place'] = place;
  const costBRL = asFinite(item['costBRL']);
  if (costBRL !== undefined && costBRL >= 0 && costBRL <= MAX_MONEY) clean['costBRL'] = costBRL;
  const date = asString(item['date'], 10);
  if (date !== undefined && isValidDate(date)) clean['date'] = date;
  const wantedAt = sanitizeWantedAt(item['wantedAt']);
  if (wantedAt !== undefined) clean['wantedAt'] = wantedAt;
  return clean;
}

export function sanitizeDeleted(
  item: unknown,
): { id: string; kind: string; deletedAt: number } | null {
  if (!isRecord(item)) return null;
  const id = asString(item['id'], MAX_ID);
  const kind = asEnum(item['kind'], TOMBSTONE_KINDS);
  const deletedAt = asFinite(item['deletedAt']);
  if (!id || !kind || deletedAt === undefined || deletedAt < 0) return null;
  return { id, kind, deletedAt: clampFutureStamp(deletedAt) };
}

const AGENDA_FIELDS = ['title', 'date', 'time', 'type'] as const;
const WEDDING_FIELDS = ['date', 'estimatedTotalBRL'] as const;
const VENDOR_FIELDS = [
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
const TRIP_FIELDS = ['destination', 'country', 'date', 'budgetBRL', 'status'] as const;
const INCOME_FIELDS = ['month', 'incomeJuliaBRL', 'incomeLeonardoBRL', 'savedTogetherBRL'] as const;
const EXPENSE_FIELDS = ['title', 'amountBRL', 'date', 'who'] as const;
const WISH_FIELDS = ['title', 'who', 'priceBRL', 'link', 'status'] as const;
const MARKET_FIELDS = ['title', 'quantity', 'note', 'status'] as const;

function sanitizeAgenda(item: unknown): CleanItem | null {
  if (!isRecord(item)) return null;
  const base = baseItem(item, AGENDA_FIELDS);
  const title = asString(item['title'], MAX_TEXT);
  const type = asEnum(item['type'], ['compromisso', 'aniversario', 'viagem', 'casamento']);
  if (!base || !title?.trim() || !isValidDate(item['date']) || !type) return null;
  const rawTime = item['time'];
  const time =
    rawTime === undefined || rawTime === null || rawTime === ''
      ? null
      : isValidTime(rawTime)
        ? rawTime
        : undefined;
  if (time === undefined) return null;
  return { ...base, title, date: item['date'], time, type };
}

function sanitizeWedding(item: unknown): CleanItem | null {
  if (!isRecord(item)) return null;
  const base = baseItem(item, WEDDING_FIELDS);
  // Singleton: qualquer outro id nessa coleção é descartado.
  if (!base || base.id !== 'casamento-data') return null;
  const date = clearableDate(item['date']);
  const estimatedTotalBRL = clearableMoney(item['estimatedTotalBRL']);
  if (date === undefined || estimatedTotalBRL === undefined) return null;
  return { ...base, date, estimatedTotalBRL };
}

function sanitizeVendor(item: unknown): CleanItem | null {
  if (!isRecord(item)) return null;
  const base = baseItem(item, VENDOR_FIELDS);
  const name = asString(item['name'], MAX_TEXT);
  const service = clearableText(item['service']);
  const contact = clearableText(item['contact']);
  const notes = clearableText(item['notes'], MAX_NOTES);
  const totalBRL = clearableMoney(item['totalBRL']);
  const paidBRL = clearableMoney(item['paidBRL']);
  const paidByLeonardoBRL = clearableMoney(item['paidByLeonardoBRL']);
  const paidByJuliaBRL = clearableMoney(item['paidByJuliaBRL']);
  const estimatedBRL = clearableMoney(item['estimatedBRL']);
  const dueDate = clearableDate(item['dueDate']);
  const status = asEnum(item['status'], ['cotando', 'fechado']);
  if (
    !base ||
    !name?.trim() ||
    service === null ||
    contact === null ||
    notes === null ||
    totalBRL === undefined ||
    paidBRL === undefined ||
    paidByLeonardoBRL === undefined ||
    paidByJuliaBRL === undefined ||
    estimatedBRL === undefined ||
    dueDate === undefined ||
    !status
  ) {
    return null;
  }
  return { ...base, name, service, contact, totalBRL, paidBRL, paidByLeonardoBRL, paidByJuliaBRL, estimatedBRL, dueDate, notes, status };
}

function sanitizeTrip(item: unknown): CleanItem | null {
  if (!isRecord(item)) return null;
  const base = baseItem(item, TRIP_FIELDS);
  const destination = asString(item['destination'], MAX_TEXT);
  const country = clearableText(item['country']);
  const date = clearableDate(item['date']);
  const budgetBRL = clearableMoney(item['budgetBRL']);
  const status = asEnum(item['status'], ['desejada', 'planejada', 'feita']);
  if (
    !base ||
    !destination?.trim() ||
    country === null ||
    date === undefined ||
    budgetBRL === undefined ||
    !status
  ) {
    return null;
  }
  return { ...base, destination, country, date, budgetBRL, status };
}

function sanitizeIncome(item: unknown): CleanItem | null {
  if (!isRecord(item)) return null;
  const base = baseItem(item, INCOME_FIELDS);
  const month = item['month'];
  // Id determinístico por mês: id que não casa com o mês é descartado.
  if (!base || !isValidMonth(month) || base.id !== `renda-${month}`) return null;
  const incomeJuliaBRL = clearableMoney(item['incomeJuliaBRL']);
  const incomeLeonardoBRL = clearableMoney(item['incomeLeonardoBRL']);
  const savedTogetherBRL = clearableMoney(item['savedTogetherBRL']);
  if (
    incomeJuliaBRL === undefined ||
    incomeLeonardoBRL === undefined ||
    savedTogetherBRL === undefined
  ) {
    return null;
  }
  return { ...base, month, incomeJuliaBRL, incomeLeonardoBRL, savedTogetherBRL };
}

function sanitizeExpense(item: unknown): CleanItem | null {
  if (!isRecord(item)) return null;
  const base = baseItem(item, EXPENSE_FIELDS);
  const title = asString(item['title'], MAX_TEXT);
  const amountBRL = asFinite(item['amountBRL']);
  const who = asEnum(item['who'], WHO);
  if (
    !base ||
    !title?.trim() ||
    amountBRL === undefined ||
    amountBRL <= 0 ||
    amountBRL > MAX_MONEY ||
    !isValidDate(item['date']) ||
    !who
  ) {
    return null;
  }
  return { ...base, title, amountBRL, date: item['date'], who };
}

function isValidLink(value: string): boolean {
  if (value === '') return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeWish(item: unknown): CleanItem | null {
  if (!isRecord(item)) return null;
  const base = baseItem(item, WISH_FIELDS);
  const title = asString(item['title'], MAX_TEXT);
  const who = asEnum(item['who'], WHO);
  const priceBRL = clearableMoney(item['priceBRL']);
  const link = clearableText(item['link'], MAX_LINK);
  const status = asEnum(item['status'], ['quero', 'adquirido']);
  if (
    !base ||
    !title?.trim() ||
    !who ||
    priceBRL === undefined ||
    link === null ||
    !isValidLink(link) ||
    !status
  ) {
    return null;
  }
  return { ...base, title, who, priceBRL, link, status };
}

function sanitizeMarket(item: unknown): CleanItem | null {
  if (!isRecord(item)) return null;
  const base = baseItem(item, MARKET_FIELDS);
  const title = asString(item['title'], MAX_TEXT);
  const quantity = clearableText(item['quantity']);
  const note = clearableText(item['note']);
  const status = asEnum(item['status'], ['para-comprar', 'no-carrinho']);
  if (!base || !title?.trim() || quantity === null || note === null || !status) return null;
  return { ...base, title, quantity, note, status };
}

/** Sanitizador por coleção (allowlist/tipos/enums/tetos). */
export const SANITIZERS: Record<string, (item: unknown) => CleanItem | null> = {
  titles: sanitizeTitle,
  roles: sanitizeRole,
  agenda: sanitizeAgenda,
  wedding: sanitizeWedding,
  vendors: sanitizeVendor,
  trips: sanitizeTrip,
  incomes: sanitizeIncome,
  expenses: sanitizeExpense,
  wishes: sanitizeWish,
  market: sanitizeMarket,
};

export interface TombstoneLike {
  id: string;
  kind: string;
  deletedAt: number;
}

/**
 * Auto-cura de tombstones (lote corretivo pré-merge do MCP): mantém só
 * os `MAX_DELETED` tombstones mais recentes, em ordem crescente de
 * `deletedAt` (desempate determinístico por kind/id). Antes, uma
 * central com mais de 1000 tombstones tomava 413 em todo PUT e travava
 * o sync para sempre — o cliente mandava o estado inteiro, o Worker
 * recusava o estado inteiro. Agora merge/GET/PUT podam os mais
 * antigos e voltam a funcionar. Trade-off aceito e documentado na
 * spec: aparelho offline há muito tempo, com cópia de item cujo
 * tombstone foi podado, pode ressuscitar esse item antigo no próximo
 * sync dele (o merge não tem mais como saber que ele foi apagado).
 */
export function capTombstones<T extends TombstoneLike>(deleted: readonly T[]): T[] {
  const byRecency = [...deleted].sort(
    (a, b) =>
      a.deletedAt - b.deletedAt ||
      (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return byRecency.length > MAX_DELETED ? byRecency.slice(byRecency.length - MAX_DELETED) : byRecency;
}
