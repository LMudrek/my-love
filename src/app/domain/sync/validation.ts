import { PersonId } from '../catalog/person';
import { RoleItem, RoleStatus, RoleType, ROLE_TYPES } from '../catalog/role';
import { TitleItem, TitleKind, TitleSource, TitleStatus } from '../catalog/title';
import { JoinSession } from './join-flow';
import { SyncState } from './merge';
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
/** Teto de itens por importação. O export máximo do Worker é
 * 200 títulos + 200 rolês + 200 tombstones = 600; 1000 dá margem sem
 * aceitar arquivo abusivo. */
export const MAX_IMPORT_ITEMS = 1000;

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

export type Tombstone = SyncState['deleted'][number];

export function parseTombstone(value: unknown): Tombstone | null {
  if (!isRecord(value)) return null;
  const id = asString(value['id']);
  const kind = asEnum(value['kind'], ['title', 'role'] as const);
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
  const empty: SyncState = { titles: [], roles: [], deleted: [] };
  if (!raw) return empty;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return empty;
  }
  if (!isRecord(parsed)) return empty;
  return {
    titles: parseList(parsed['titles'], parseTitleItem),
    roles: parseList(parsed['roles'], parseRoleItem),
    deleted: parseList(parsed['deleted'], parseTombstone),
  };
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
 * Arquivo importado (export do próprio app). Rejeita com
 * ImportValidationError: JSON inválido, forma errada (titles/roles/
 * deleted presentes mas não-lista), acima de 1 MB ou de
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
  for (const key of ['titles', 'roles', 'deleted'] as const) {
    if (parsed[key] !== undefined && !Array.isArray(parsed[key])) {
      throw new ImportValidationError(`Campo ${key} não é uma lista.`);
    }
  }
  const data: ImportData = {
    titles: parseList(parsed['titles'], parseTitleItem),
    roles: parseList(parsed['roles'], parseRoleItem),
    deleted: parseList(parsed['deleted'], parseTombstone),
  };
  const total =
    (data.titles?.length ?? 0) + (data.roles?.length ?? 0) + (data.deleted?.length ?? 0);
  if (total > MAX_IMPORT_ITEMS) {
    throw new ImportValidationError(`Importação acima de ${MAX_IMPORT_ITEMS} itens.`);
  }
  return data;
}
