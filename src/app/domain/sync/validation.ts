import { PersonId } from '../catalog/person';
import { RoleItem, RoleStatus, RoleType, ROLE_TYPES } from '../catalog/role';
import { TitleItem, TitleKind, TitleSource, TitleStatus } from '../catalog/title';
import { AgendaItem, AGENDA_FIELDS, AGENDA_TYPES } from '../modules/agenda';
import {
  ExpenseItem,
  EXPENSE_FIELDS,
  IncomeItem,
  INCOME_FIELDS,
  incomeId,
  WHO_VALUES,
} from '../modules/finance';
import { isValidDate, isValidMoney, isValidMonth, isValidTime } from '../modules/field';
import { MarketItem, MARKET_FIELDS, MARKET_STATUSES } from '../modules/market';
import { TripItem, TRIP_FIELDS, TRIP_STATUSES } from '../modules/trips';
import {
  VendorItem,
  VENDOR_FIELDS,
  VENDOR_STATUSES,
  WeddingConfig,
  WEDDING_CONFIG_ID,
  WEDDING_FIELDS,
} from '../modules/wedding';
import { isValidLink, WishItem, WISH_FIELDS, WISH_STATUSES } from '../modules/wishes';
import { COLLECTIONS, TOMBSTONE_KINDS } from './collections';
import { JoinSession } from './join-flow';
import { emptySyncState, SyncState, Tombstone } from './merge';
import { ImportData } from './tombstones';

/**
 * Validação de forma na borda (T9, fecha S-11/S-12): nenhum
 * `JSON.parse(...) as T` sem checagem. Tudo que entra de fora —
 * localStorage, sessão salva, arquivo importado — passa por aqui:
 * forma, tipos, enums fechados, allowlist de campos (o resto é
 * descartado, igual ao Worker) e limites de tamanho/quantidade.
 *
 * Política de reparo: campo opcional ausente continua ausente; campo
 * com tipo/enum inválido derruba só aquele item (não o estado inteiro);
 * dado corrompido vira estado vazio/sessão nula, nunca tela travada.
 * Domínio puro: sem Angular, sem DOM, sem storage.
 */

export const MAX_IMPORT_BYTES = 1024 * 1024; // 1 MB
/** Teto de itens por importação (F3): soma dos tetos das coleções
 * (3241 com tombstones) com margem, sem aceitar arquivo abusivo. */
export const MAX_IMPORT_ITEMS = 3500;

const TITLE_KINDS: readonly TitleKind[] = ['filme', 'serie'];
const TITLE_STATUSES: readonly TitleStatus[] = ['quero', 'assistindo', 'assistido'];
const TITLE_SOURCES: readonly TitleSource[] = ['tvmaze', 'tmdb', 'manual'];
const ROLE_STATUSES: readonly RoleStatus[] = ['ideia', 'fazendo', 'feito'];
const PEOPLE: readonly PersonId[] = ['leonardo', 'julia'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asEnum<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

function parseWantedBy(value: unknown): PersonId[] {
  if (!Array.isArray(value)) return [];
  const wanted: PersonId[] = [];
  for (const entry of value) {
    const person = asEnum(entry, PEOPLE);
    if (person && !wanted.includes(person)) wanted.push(person);
  }
  return wanted;
}

function parseWantedAt(
  value: unknown,
): Partial<Record<PersonId, number>> | undefined {
  if (!isRecord(value)) return undefined;
  const wantedAt: Partial<Record<PersonId, number>> = {};
  for (const person of PEOPLE) {
    const stamp = asFiniteNumber(value[person]);
    if (stamp !== undefined) wantedAt[person] = stamp;
  }
  return Object.keys(wantedAt).length > 0 ? wantedAt : undefined;
}

function parseRating(value: unknown): number | undefined {
  const rating = asFiniteNumber(value);
  return rating !== undefined && rating >= 1 && rating <= 5 ? rating : undefined;
}

/** Um título válido ou null (item derrubado). Só campos da allowlist —
 * o mesmo conjunto que o Worker persiste (worker/src/validation.ts). */
export function parseTitleItem(value: unknown): TitleItem | null {
  if (!isRecord(value)) return null;
  const id = asString(value['id']);
  const title = asString(value['title']);
  if (!id || title === undefined) return null;
  const kind = value['kind'] === undefined ? 'filme' : asEnum(value['kind'], TITLE_KINDS);
  const status =
    value['status'] === undefined ? 'quero' : asEnum(value['status'], TITLE_STATUSES);
  const source =
    value['source'] === undefined ? 'manual' : asEnum(value['source'], TITLE_SOURCES);
  if (!kind || !status || !source) return null;
  const item: TitleItem = {
    id,
    title,
    kind,
    source,
    wantedBy: parseWantedBy(value['wantedBy']),
    status,
    createdAt: asFiniteNumber(value['createdAt']) ?? 0,
  };
  const year = asFiniteNumber(value['year']);
  if (year !== undefined) item.year = year;
  const posterUrl = asString(value['posterUrl']);
  if (posterUrl !== undefined) item.posterUrl = posterUrl;
  const synopsis = asString(value['synopsis']);
  if (synopsis !== undefined) item.synopsis = synopsis;
  const whereToWatch = asString(value['whereToWatch']);
  if (whereToWatch !== undefined) item.whereToWatch = whereToWatch;
  const externalId = asString(value['externalId']);
  if (externalId !== undefined) item.externalId = externalId;
  const wantedAt = parseWantedAt(value['wantedAt']);
  if (wantedAt !== undefined) item.wantedAt = wantedAt;
  const ratingLeonardo = parseRating(value['ratingLeonardo']);
  if (ratingLeonardo !== undefined) item.ratingLeonardo = ratingLeonardo;
  const ratingJulia = parseRating(value['ratingJulia']);
  if (ratingJulia !== undefined) item.ratingJulia = ratingJulia;
  const updatedAt = asFiniteNumber(value['updatedAt']);
  if (updatedAt !== undefined) item.updatedAt = updatedAt;
  return item;
}

/** Um rolê válido ou null. Allowlist espelha o Worker. */
export function parseRoleItem(value: unknown): RoleItem | null {
  if (!isRecord(value)) return null;
  const id = asString(value['id']);
  const title = asString(value['title']);
  if (!id || title === undefined) return null;
  const type = value['type'] === undefined ? 'jantar' : asEnum(value['type'], ROLE_TYPES);
  const status =
    value['status'] === undefined ? 'ideia' : asEnum(value['status'], ROLE_STATUSES);
  if (!type || !status) return null;
  const item: RoleItem = {
    id,
    title,
    type: type as RoleType,
    wantedBy: parseWantedBy(value['wantedBy']),
    status,
    createdAt: asFiniteNumber(value['createdAt']) ?? 0,
  };
  const place = asString(value['place']);
  if (place !== undefined) item.place = place;
  const costBRL = asFiniteNumber(value['costBRL']);
  if (costBRL !== undefined) item.costBRL = costBRL;
  const date = asString(value['date']);
  if (date !== undefined) item.date = date;
  const wantedAt = parseWantedAt(value['wantedAt']);
  if (wantedAt !== undefined) item.wantedAt = wantedAt;
  const updatedAt = asFiniteNumber(value['updatedAt']);
  if (updatedAt !== undefined) item.updatedAt = updatedAt;
  return item;
}

/** Tetos de texto dos módulos novos (espelho do Worker). */
const MAX_TEXT = 200;
const MAX_NOTES = 1000;
const MAX_LINK = 500;

function asCappedString(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.length <= max ? value : undefined;
}

/** Campo limpável de texto: ausente vira '' (valor explícito do V2). */
function parseClearableText(value: unknown, max = MAX_TEXT): string | null {
  if (value === undefined) return '';
  const text = asCappedString(value, max);
  return text === undefined ? null : text;
}

/** Campo limpável de dinheiro/data: ausente vira null. */
function parseClearableMoney(value: unknown): number | null | undefined {
  if (value === undefined) return null;
  return isValidMoney(value) ? value : undefined;
}

function parseClearableDate(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  return isValidDate(value) ? value : undefined;
}

function parseFieldAt(
  value: unknown,
  fields: readonly string[],
): Record<string, number> | undefined {
  if (!isRecord(value)) return undefined;
  const fieldAt: Record<string, number> = {};
  for (const field of fields) {
    const stamp = asFiniteNumber(value[field]);
    if (stamp !== undefined && stamp >= 0) fieldAt[field] = stamp;
  }
  return Object.keys(fieldAt).length > 0 ? fieldAt : undefined;
}

function baseModuleItem(
  value: Record<string, unknown>,
  fields: readonly string[],
): { id: string; createdAt: number; updatedAt?: number; fieldAt?: Record<string, number> } | null {
  const id = asString(value['id']);
  if (!id || id.length > 128) return null;
  const createdAt = asFiniteNumber(value['createdAt']);
  if (createdAt === undefined || createdAt < 0) return null;
  const item: {
    id: string;
    createdAt: number;
    updatedAt?: number;
    fieldAt?: Record<string, number>;
  } = { id, createdAt };
  const updatedAt = asFiniteNumber(value['updatedAt']);
  if (updatedAt !== undefined && updatedAt >= 0) item.updatedAt = updatedAt;
  const fieldAt = parseFieldAt(value['fieldAt'], fields);
  if (fieldAt !== undefined) item.fieldAt = fieldAt;
  return item;
}

export function parseAgendaItem(value: unknown): AgendaItem | null {
  if (!isRecord(value)) return null;
  const base = baseModuleItem(value, AGENDA_FIELDS);
  const title = asCappedString(value['title'], MAX_TEXT);
  const type = asEnum(value['type'], AGENDA_TYPES);
  if (!base || !title?.trim() || !isValidDate(value['date']) || !type) return null;
  const time =
    value['time'] === undefined || value['time'] === null || value['time'] === ''
      ? null
      : isValidTime(value['time'])
        ? value['time']
        : undefined;
  if (time === undefined) return null;
  return { ...base, title, date: value['date'], time, type };
}

export function parseWeddingConfig(value: unknown): WeddingConfig | null {
  if (!isRecord(value)) return null;
  const base = baseModuleItem(value, WEDDING_FIELDS);
  if (!base || base.id !== WEDDING_CONFIG_ID) return null;
  const date = parseClearableDate(value['date']);
  const estimatedTotalBRL = parseClearableMoney(value['estimatedTotalBRL']);
  if (date === undefined || estimatedTotalBRL === undefined) return null;
  return { ...base, id: WEDDING_CONFIG_ID, date, estimatedTotalBRL };
}

export function parseVendorItem(value: unknown): VendorItem | null {
  if (!isRecord(value)) return null;
  const base = baseModuleItem(value, VENDOR_FIELDS);
  const name = asCappedString(value['name'], MAX_TEXT);
  const service = parseClearableText(value['service']);
  const contact = parseClearableText(value['contact']);
  const notes = parseClearableText(value['notes'], MAX_NOTES);
  const totalBRL = parseClearableMoney(value['totalBRL']);
  const paidBRL = parseClearableMoney(value['paidBRL']);
  // Campos novos (quem pagou): ausentes em dado antigo viram null.
  const paidByLeonardoBRL = parseClearableMoney(value['paidByLeonardoBRL']);
  const paidByJuliaBRL = parseClearableMoney(value['paidByJuliaBRL']);
  const estimatedBRL = parseClearableMoney(value['estimatedBRL']);
  const dueDate = parseClearableDate(value['dueDate']);
  const status = asEnum(value['status'], VENDOR_STATUSES);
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

export function parseTripItem(value: unknown): TripItem | null {
  if (!isRecord(value)) return null;
  const base = baseModuleItem(value, TRIP_FIELDS);
  const destination = asCappedString(value['destination'], MAX_TEXT);
  const country = parseClearableText(value['country']);
  const date = parseClearableDate(value['date']);
  const budgetBRL = parseClearableMoney(value['budgetBRL']);
  const status = asEnum(value['status'], TRIP_STATUSES);
  if (!base || !destination?.trim() || country === null || date === undefined || budgetBRL === undefined || !status) {
    return null;
  }
  return { ...base, destination, country, date, budgetBRL, status };
}

export function parseIncomeItem(value: unknown): IncomeItem | null {
  if (!isRecord(value)) return null;
  const base = baseModuleItem(value, INCOME_FIELDS);
  const month = value['month'];
  if (!base || !isValidMonth(month) || base.id !== incomeId(month)) return null;
  const incomeJuliaBRL = parseClearableMoney(value['incomeJuliaBRL']);
  const incomeLeonardoBRL = parseClearableMoney(value['incomeLeonardoBRL']);
  const savedTogetherBRL = parseClearableMoney(value['savedTogetherBRL']);
  if (incomeJuliaBRL === undefined || incomeLeonardoBRL === undefined || savedTogetherBRL === undefined) {
    return null;
  }
  return { ...base, month, incomeJuliaBRL, incomeLeonardoBRL, savedTogetherBRL };
}

export function parseExpenseItem(value: unknown): ExpenseItem | null {
  if (!isRecord(value)) return null;
  const base = baseModuleItem(value, EXPENSE_FIELDS);
  const title = asCappedString(value['title'], MAX_TEXT);
  const amountBRL = asFiniteNumber(value['amountBRL']);
  const who = asEnum(value['who'], WHO_VALUES);
  if (!base || !title?.trim() || amountBRL === undefined || amountBRL <= 0 || !isValidDate(value['date']) || !who) {
    return null;
  }
  return { ...base, title, amountBRL, date: value['date'], who };
}

export function parseWishItem(value: unknown): WishItem | null {
  if (!isRecord(value)) return null;
  const base = baseModuleItem(value, WISH_FIELDS);
  const title = asCappedString(value['title'], MAX_TEXT);
  const who = asEnum(value['who'], WHO_VALUES);
  const priceBRL = parseClearableMoney(value['priceBRL']);
  const link = parseClearableText(value['link'], MAX_LINK);
  const status = asEnum(value['status'], WISH_STATUSES);
  if (!base || !title?.trim() || !who || priceBRL === undefined || link === null || !isValidLink(link) || !status) {
    return null;
  }
  return { ...base, title, who, priceBRL, link, status };
}

export function parseMarketItem(value: unknown): MarketItem | null {
  if (!isRecord(value)) return null;
  const base = baseModuleItem(value, MARKET_FIELDS);
  const title = asCappedString(value['title'], MAX_TEXT);
  const quantity = parseClearableText(value['quantity']);
  const note = parseClearableText(value['note']);
  const status = asEnum(value['status'], MARKET_STATUSES);
  if (!base || !title?.trim() || quantity === null || note === null || !status) return null;
  return { ...base, title, quantity, note, status };
}

const COLLECTION_PARSERS = {
  titles: parseTitleItem,
  roles: parseRoleItem,
  agenda: parseAgendaItem,
  wedding: parseWeddingConfig,
  vendors: parseVendorItem,
  trips: parseTripItem,
  incomes: parseIncomeItem,
  expenses: parseExpenseItem,
  wishes: parseWishItem,
  market: parseMarketItem,
} as const;

/**
 * Estado vindo de fora (resposta do Worker, localStorage): completa as
 * coleções ausentes com vazio (cliente/Worker antigo) e derruba item
 * inválido sozinho. É o que o adaptador de sync aplica no GET/PUT.
 */
export function parseSyncState(value: unknown): SyncState {
  const state = emptySyncState();
  if (!isRecord(value)) return state;
  for (const { key } of COLLECTIONS) {
    const parsed = parseList(value[key], COLLECTION_PARSERS[key] as (entry: unknown) => unknown);
    (state as unknown as Record<string, unknown>)[key] = parsed;
  }
  state.deleted = parseList(value['deleted'], parseTombstone);
  return state;
}

export function parseTombstone(value: unknown): Tombstone | null {
  if (!isRecord(value)) return null;
  const id = asString(value['id']);
  const kind = asEnum(value['kind'], TOMBSTONE_KINDS);
  const deletedAt = asFiniteNumber(value['deletedAt']);
  if (!id || !kind || deletedAt === undefined) return null;
  return { id, kind, deletedAt };
}

function parseList<T>(value: unknown, parse: (entry: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  const items: T[] = [];
  for (const entry of value) {
    const item = parse(entry);
    if (item !== null) items.push(item);
  }
  return items;
}

/**
 * Estado salvo no navegador. `null`/corrompido/forma errada → estado
 * vazio (o app abre; nunca trava). Item inválido é derrubado sozinho.
 */
export function parseStoredState(raw: string | null): SyncState {
  if (!raw) return emptySyncState();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptySyncState();
  }
  // Estado antigo (só titles/roles/deleted) carrega com as coleções
  // novas vazias — a sessão/dados atuais do casal não mudam (F3).
  return parseSyncState(parsed);
}

/** Sessão da central salva no navegador; forma errada → null (sem sessão). */
export function parseSession(raw: string | null): JoinSession | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const coupleId = asString(parsed['coupleId']);
  const memberToken = asString(parsed['memberToken']);
  const code = asString(parsed['code']);
  const person = asEnum(parsed['person'], PEOPLE);
  if (!coupleId || !memberToken || !code || !person) return null;
  return { coupleId, memberToken, person, code };
}

export class ImportValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportValidationError';
  }
}

/**
 * Arquivo importado (export do próprio app). Aceita v1 (sem `version`,
 * só titles/roles/deleted — arquivos antigos continuam importáveis) e
 * v2 (SyncStateV2 completo). Versão futura desconhecida é rejeitada
 * com mensagem, sem importar metade. Rejeita também: JSON inválido,
 * forma errada (coleção presente mas não-lista), acima de 1 MB ou de
 * MAX_IMPORT_ITEMS itens no total. Campo fora da allowlist é
 * descartado; item inválido é derrubado sozinho.
 */
export function parseImport(raw: string): ImportData {
  if (raw.length > MAX_IMPORT_BYTES) {
    throw new ImportValidationError('Arquivo de importação acima de 1 MB.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ImportValidationError('Arquivo não é um JSON válido.');
  }
  if (!isRecord(parsed)) {
    throw new ImportValidationError('Arquivo não tem a forma do export do app.');
  }
  const version = parsed['version'];
  if (version !== undefined && version !== 1 && version !== 2) {
    throw new ImportValidationError(
      'Arquivo de uma versão mais nova do app — atualize o app para importar.',
    );
  }
  for (const { key } of COLLECTIONS) {
    if (parsed[key] !== undefined && !Array.isArray(parsed[key])) {
      throw new ImportValidationError(`Campo ${key} não é uma lista.`);
    }
  }
  if (parsed['deleted'] !== undefined && !Array.isArray(parsed['deleted'])) {
    throw new ImportValidationError('Campo deleted não é uma lista.');
  }
  const state = parseSyncState(parsed);
  const total =
    COLLECTIONS.reduce((sum, { key }) => sum + (state[key] as unknown[]).length, 0) +
    state.deleted.length;
  if (total > MAX_IMPORT_ITEMS) {
    throw new ImportValidationError(`Importação acima de ${MAX_IMPORT_ITEMS} itens.`);
  }
  return { ...state, version: version === 2 ? 2 : 1 };
}
