import { PersonId, RoleItem, TitleItem } from '../models';

/**
 * Lógica pura da sincronização com a nuvem (Cloudflare Worker + D1).
 * Sem Angular, sem fetch: testável com tsc + Node. A mesma regra de
 * merge vale no Worker (PUT /api/sync aplica tombstones + last-write-wins).
 */

export const INVITE_CHARSET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem 0/O, 1/I/l

export function generateInviteCode(random: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += INVITE_CHARSET[Math.floor(random() * INVITE_CHARSET.length)];
  }
  return code;
}

export interface SyncState {
  titles: TitleItem[];
  roles: RoleItem[];
  /** ids apagados, com o instante da exclusão — sem isso a exclusão ressuscita no merge. */
  deleted: { id: string; kind: 'title' | 'role'; deletedAt: number }[];
}

export function emptySyncState(): SyncState {
  return { titles: [], roles: [], deleted: [] };
}

function stamp<T extends { updatedAt?: number; createdAt: number }>(item: T): number {
  return item.updatedAt ?? item.createdAt;
}

/**
 * Merge por id, respeitando tombstones — e por campo (B6), não do item
 * inteiro: edições concorrentes em campos diferentes não se apagam.
 * - Um item apagado depois da última edição do outro some dos dois lados.
 * - Campos escalares: vence o valor do lado mais novo; o valor definido
 *   só no lado antigo é preservado (nunca apagado por `undefined`).
 * - `wantedBy`: cada pessoa decide pelo seu `wantedAt` mais recente
 *   (marcar/desmarcar). Sem `wantedAt` (dados antigos), vale a união —
 *   um voto nunca some por o outro lado não o ter visto ainda.
 * - Notas por pessoa (`ratingLeonardo`/`ratingJulia`): o valor definido
 *   de qualquer lado sobrevive; em conflito, vence o lado mais novo.
 * - A ordem é a local, com os itens só-remotos anexados no fim (B11):
 *   o merge não reordena; ordenar é trabalho da exibição.
 * - Itens só de um lado entram.
 */
export function mergeSyncStates(local: SyncState, remote: SyncState): SyncState {
  const deletedById = new Map<string, number>();
  for (const d of [...local.deleted, ...remote.deleted]) {
    deletedById.set(d.id, Math.max(deletedById.get(d.id) ?? 0, d.deletedAt));
  }

  const mergeItems = <T extends { id: string; updatedAt?: number; createdAt: number }>(
    a: T[],
    b: T[],
  ): T[] => {
    const byId = new Map<string, T>();
    for (const item of [...a, ...b]) {
      const tomb = deletedById.get(item.id);
      if (tomb !== undefined && tomb >= stamp(item)) continue;
      const prev = byId.get(item.id);
      byId.set(item.id, prev ? mergeItemFields(prev, item) : item);
    }
    // Ordem local preservada (B11): primeiro os ids locais, na ordem
    // local; depois os ids só-remotos, na ordem remota.
    const ordered: T[] = [];
    const seen = new Set<string>();
    for (const item of [...a, ...b]) {
      const merged = byId.get(item.id);
      if (merged && !seen.has(item.id)) {
        seen.add(item.id);
        ordered.push(merged);
      }
    }
    return ordered;
  };

  const titles = mergeItems(local.titles, remote.titles);
  const roles = mergeItems(local.roles, remote.roles);
  const kept = new Set([...titles.map((t) => t.id), ...roles.map((r) => r.id)]);
  // Tombstone só precisa viver enquanto algum lado ainda pode ter o item.
  const deleted = [...deletedById.entries()]
    .filter(([id]) => !kept.has(id))
    .map(([id, deletedAt]) => ({
      id,
      kind: (local.deleted.find((d) => d.id === id) ??
        remote.deleted.find((d) => d.id === id))!.kind,
      deletedAt,
    }));
  return { titles, roles, deleted };
}

type MergeableItem = {
  id: string;
  updatedAt?: number;
  createdAt: number;
  wantedBy?: ('leonardo' | 'julia')[];
  wantedAt?: Partial<Record<'leonardo' | 'julia', number>>;
  ratingLeonardo?: number;
  ratingJulia?: number;
};

/** Carimbo da última decisão de uma pessoa sobre `wantedBy` num item. */
function wantedStamp(item: MergeableItem, person: 'leonardo' | 'julia'): number {
  if (item.wantedAt?.[person] !== undefined) return item.wantedAt[person];
  // Sem wantedAt (dados antigos): presente vale o stamp do item, ausente
  // vale "sem informação" (-1) — a união prevalece sobre a remoção.
  return item.wantedBy?.includes(person) ? stamp(item) : -1;
}

/**
 * Merge de `wantedBy` por pessoa (B6): para cada pessoa, vence a decisão
 * (marcar/desmarcar) com o maior carimbo. Devolve também o `wantedAt`
 * mesclado (maior carimbo por pessoa), para o próximo merge lembrar.
 */
function mergeWanted(
  a: MergeableItem,
  b: MergeableItem,
): { wantedBy: ('leonardo' | 'julia')[]; wantedAt: Partial<Record<'leonardo' | 'julia', number>> } {
  const wantedBy: ('leonardo' | 'julia')[] = [];
  const wantedAt: Partial<Record<'leonardo' | 'julia', number>> = {};
  for (const person of ['leonardo', 'julia'] as const) {
    const sa = wantedStamp(a, person);
    const sb = wantedStamp(b, person);
    const best = Math.max(sa, sb);
    if (best >= 0) wantedAt[person] = best;
    // Em empate de carimbo, "presente" vence: os dois lados concordam ou
    // um deles marcou sem carimbo no mesmo instante da edição.
    const present =
      sa === sb
        ? (a.wantedBy?.includes(person) ?? false) || (b.wantedBy?.includes(person) ?? false)
        : sa > sb
          ? (a.wantedBy?.includes(person) ?? false)
          : (b.wantedBy?.includes(person) ?? false);
    if (present) wantedBy.push(person);
  }
  return { wantedBy, wantedAt };
}

/** Merge por campo de duas versões do mesmo item (B6). */
function mergeItemFields<T extends MergeableItem>(a: T, b: T): T {
  const aStamp = stamp(a);
  const bStamp = stamp(b);
  const newer = bStamp >= aStamp ? b : a;
  const older = newer === b ? a : b;
  // Escalares: os definidos do mais novo vencem; os definidos só no mais
  // antigo são preservados.
  const merged = { ...older } as T;
  for (const [key, value] of Object.entries(newer)) {
    if (value !== undefined) (merged as Record<string, unknown>)[key] = value;
  }
  // Notas por pessoa: valor definido de qualquer lado; em conflito, o
  // lado mais novo vence.
  for (const field of ['ratingLeonardo', 'ratingJulia'] as const) {
    const av = a[field];
    const bv = b[field];
    if (av !== undefined && bv !== undefined) {
      (merged as Record<string, unknown>)[field] = bStamp >= aStamp ? bv : av;
    } else if (av !== undefined) {
      (merged as Record<string, unknown>)[field] = av;
    } else if (bv !== undefined) {
      (merged as Record<string, unknown>)[field] = bv;
    }
  }
  const { wantedBy, wantedAt } = mergeWanted(a, b);
  (merged as MergeableItem).wantedBy = wantedBy;
  (merged as MergeableItem).wantedAt =
    Object.keys(wantedAt).length > 0 ? wantedAt : undefined;
  merged.updatedAt = Math.max(aStamp, bStamp);
  merged.createdAt = Math.min(a.createdAt, b.createdAt);
  return merged;
}

/**
 * Decisão pura de push (REQ-11, H4): há algo a enviar quando o estado
 * atual difere do último enviado OU há um push pendente (ex.: o push
 * anterior falhou). O serviço usa esta função; a comparação é por
 * conteúdo (JSON), nunca por identidade do objeto.
 */
/**
 * "Apagar tudo" puro (REQ-06, H2): zera títulos e rolês e registra um
 * tombstone por item apagado. Sem os tombstones, o merge com o outro
 * aparelho ressuscitaria os itens no próximo pull.
 */
export function clearAllState(state: SyncState, now: number = Date.now()): SyncState {
  const deleted = [...state.deleted];
  const seen = new Set(deleted.map((d) => d.id));
  for (const t of state.titles) {
    if (!seen.has(t.id)) {
      deleted.push({ id: t.id, kind: 'title', deletedAt: now });
      seen.add(t.id);
    }
  }
  for (const r of state.roles) {
    if (!seen.has(r.id)) {
      deleted.push({ id: r.id, kind: 'role', deletedAt: now });
      seen.add(r.id);
    }
  }
  return { titles: [], roles: [], deleted };
}

export interface ImportData {
  titles?: TitleItem[];
  roles?: RoleItem[];
  deleted?: SyncState['deleted'];
}

/**
 * Importação pura de JSON (B10): upsert por id, vence a versão de maior
 * updatedAt. Ids em tombstones — do arquivo OU locais — nunca são
 * importados: importar um JSON antigo não ressuscita item apagado.
 * Os tombstones do arquivo passam a valer localmente.
 */
export function importIntoState(
  state: SyncState,
  data: ImportData,
  now: number = Date.now(),
): { state: SyncState; addedTitles: number; addedRoles: number } {
  const tombById = new Map<string, number>();
  for (const d of [...state.deleted, ...(data.deleted ?? [])]) {
    tombById.set(d.id, Math.max(tombById.get(d.id) ?? 0, d.deletedAt));
  }
  const upsert = <T extends { id: string; updatedAt?: number; createdAt: number }>(
    current: T[],
    incoming: T[] | undefined,
  ): T[] => {
    const byId = new Map(current.map((x) => [x.id, x]));
    for (const item of incoming ?? []) {
      const tomb = tombById.get(item.id);
      if (tomb !== undefined && tomb >= stamp(item)) continue;
      const prev = byId.get(item.id);
      if (!prev || stamp(item) >= stamp(prev)) {
        byId.set(item.id, { ...item, updatedAt: item.updatedAt ?? now });
      }
    }
    return [...byId.values()];
  };
  const titles = upsert(state.titles, data.titles);
  const roles = upsert(state.roles, data.roles);
  const deleted = [...state.deleted];
  const seen = new Set(deleted.map((d) => d.id));
  for (const d of data.deleted ?? []) {
    if (!seen.has(d.id)) {
      deleted.push(d);
      seen.add(d.id);
    }
  }
  return {
    state: { titles, roles, deleted },
    addedTitles: titles.length - state.titles.length,
    addedRoles: roles.length - state.roles.length,
  };
}

export function shouldPush(
  lastPushedJson: string,
  currentJson: string,
  pushPending: boolean,
): boolean {
  return pushPending || currentJson !== lastPushedJson;
}

/**
 * Erro HTTP com status — o `call()` do SyncService lança este em vez de
 * um Error genérico, para o erro não perder o status no caminho (H3).
 */
export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message?: string) {
    super(message ?? `HTTP ${status}`);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** Extrai o status HTTP de um erro, se ele tiver um. */
export function getHttpStatus(error: unknown): number | undefined {
  if (error instanceof HttpError) return error.status;
  if (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof (error as { status: unknown }).status === 'number'
  ) {
    return (error as { status: number }).status;
  }
  return undefined;
}

export type JoinStage = 'join' | 'sync';
export type JoinFailureKind =
  | 'not-found'
  | 'rate-limited'
  | 'offline'
  | 'timeout'
  | 'server'
  | 'sync-failed'
  | 'unknown';

export interface JoinFailure {
  kind: JoinFailureKind;
  message: string;
  /** false = nenhuma sessão foi salva; true = o join deu certo e a sessão fica. */
  keepSession: boolean;
}

/**
 * Classifica a falha do fluxo de entrar na central (REQ-09, H3).
 * O ESTÁGIO decide: falha no `join` em si → "central não encontrada"
 * (ou rate-limit/timeout/offline); falha no pull/push DEPOIS do join OK
 * → erro de sincronização com a sessão mantida — nunca a mensagem de
 * central não encontrada.
 */
export function classifyJoinFailure(stage: JoinStage, error: unknown): JoinFailure {
  if (stage === 'sync') {
    const offline =
      error instanceof TypeError ||
      (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'));
    return {
      kind: 'sync-failed',
      message: offline
        ? 'Você entrou na central, mas estou sem conexão para sincronizar. Assim que a internet voltar, toque em "Sincronizar agora".'
        : 'Você entrou na central, mas a sincronização falhou. Confira a conexão e toque em "Sincronizar agora".',
      keepSession: true,
    };
  }
  const status = getHttpStatus(error);
  if (status === 404) {
    return {
      kind: 'not-found',
      message: 'Não encontrei essa central. Confira o código e tente de novo.',
      keepSession: false,
    };
  }
  if (status === 429) {
    return {
      kind: 'rate-limited',
      message: 'Muitas tentativas — aguarde alguns minutos e tente de novo.',
      keepSession: false,
    };
  }
  if (status !== undefined && status >= 500) {
    return {
      kind: 'server',
      message: 'O servidor falhou — tente de novo em instantes.',
      keepSession: false,
    };
  }
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
    return {
      kind: 'timeout',
      message: 'A conexão demorou demais — confira a internet e tente de novo.',
      keepSession: false,
    };
  }
  if (error instanceof TypeError) {
    return {
      kind: 'offline',
      message: 'Sem conexão — confira a internet e tente de novo.',
      keepSession: false,
    };
  }
  return {
    kind: 'unknown',
    message: 'Não consegui entrar na central. Confira a conexão e tente de novo.',
    keepSession: false,
  };
}

export function isJoinFailure(error: unknown): error is JoinFailure {
  return (
    typeof error === 'object' &&
    error !== null &&
    'kind' in error &&
    'message' in error &&
    'keepSession' in error &&
    typeof (error as JoinFailure).message === 'string' &&
    typeof (error as JoinFailure).keepSession === 'boolean'
  );
}

/** Há dados locais (títulos/rolês) a migrar para a central nova (B7)? */
export function hasLocalData(state: SyncState): boolean {
  return state.titles.length > 0 || state.roles.length > 0;
}

export interface JoinSession {
  coupleId: string;
  memberToken: string;
  person: PersonId;
  code: string;
}

export interface AttemptJoinDeps {
  callJoin: () => Promise<{ coupleId: string; memberToken: string }>;
  saveSession: (session: JoinSession) => void;
  /** Roda após salvar a sessão, antes do sync (ex.: resetar o dedup). */
  onJoined?: () => void;
  /** O sync logo após o join; devolve false quando falha. */
  syncAfterJoin: () => Promise<boolean>;
  lastSyncError: () => unknown;
}

/**
 * Orquestração pura de entrar na central (REQ-09, H3), em dois estágios:
 * 1. o join em si — falha aqui é "central não encontrada" (ou 429,
 *    timeout, offline) e NENHUMA sessão é salva;
 * 2. o sync logo após o join OK — falha aqui mantém a sessão salva e é
 *    erro de sincronização, nunca "central não encontrada".
 * O SyncService delega para cá; o componente só exibe failure.message.
 */
export async function attemptJoin(
  deps: AttemptJoinDeps,
  code: string,
  person: PersonId,
): Promise<{ ok: true } | { ok: false; failure: JoinFailure }> {
  let data: { coupleId: string; memberToken: string };
  try {
    data = await deps.callJoin();
  } catch (err) {
    return { ok: false, failure: classifyJoinFailure('join', err) };
  }
  deps.saveSession({ coupleId: data.coupleId, memberToken: data.memberToken, person, code });
  deps.onJoined?.();
  const synced = await deps.syncAfterJoin();
  if (!synced) {
    return { ok: false, failure: classifyJoinFailure('sync', deps.lastSyncError()) };
  }
  return { ok: true };
}

/** Códigos novos têm 8 caracteres; os antigos de 6 continuam válidos até expirarem (T23). */
export function isValidInviteCode(code: string): boolean {
  return (
    (/^[A-Z2-9]{6}$/.test(code) || /^[A-Z2-9]{8}$/.test(code)) &&
    [...code].every((c) => INVITE_CHARSET.includes(c))
  );
}

/** Normaliza o código digitado (REQ-03): tira espaços e põe em maiúsculas. */
export function normalizeInviteCode(code: string): string {
  return code.trim().toUpperCase();
}

export type SyncMode = 'local' | 'cloud';
export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';

/**
 * Texto do rodapé (B9): deriva de mode() + status() + lastSyncAt — nunca
 * afirma "sincronizado" só por estar em modo nuvem.
 */
export function syncFooterText(
  mode: SyncMode,
  status: SyncStatus,
  lastSyncAt: number | null,
): string {
  if (mode !== 'cloud') return 'Os dados ficam só neste navegador';
  if (status === 'syncing') return 'sincronizando…';
  if (status === 'offline') return 'sem conexão — guardando local';
  if (status === 'error') return 'erro de sincronização — tentando de novo';
  return lastSyncAt === null
    ? 'conectado à central — ainda não sincronizado'
    : 'sincronizado na nossa central';
}
