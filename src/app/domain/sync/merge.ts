import { RoleItem } from '../catalog/role';
import { TitleItem } from '../catalog/title';
import { AgendaItem } from '../modules/agenda';
import { ExpenseItem, IncomeItem } from '../modules/finance';
import { MarketItem } from '../modules/market';
import { TripItem } from '../modules/trips';
import { VendorItem, WeddingConfig } from '../modules/wedding';
import { WishItem } from '../modules/wishes';
import { COLLECTIONS, CollectionKey, TombstoneKind } from './collections';

/**
 * Merge do sync — fonte única do front (T7) e, na F3, do SyncStateV2.
 * Domínio puro: sem Angular, sem fetch, sem storage. A mesma regra vale
 * no Worker (PUT /api/sync aplica tombstones + merge por campo); o
 * teste de contrato (test/contract/worker-merge.test.mjs +
 * worker-sync-v2.test.mjs) prova que os dois concordam.
 *
 * Compatibilidade: estado antigo (só titles/roles/deleted — cliente
 * antigo, localStorage antigo, resposta de Worker antigo) é aceito em
 * qualquer entrada: coleção ausente vira lista vazia aqui; quem decide
 * "ausente = sem opinião" no PUT é o Worker (nunca apaga módulo novo).
 */

export interface Tombstone {
  id: string;
  kind: TombstoneKind;
  deletedAt: number;
}

export interface SyncState {
  titles: TitleItem[];
  roles: RoleItem[];
  agenda: AgendaItem[];
  /** 0 ou 1 item (singleton, id fixo `casamento-data`). */
  wedding: WeddingConfig[];
  vendors: VendorItem[];
  trips: TripItem[];
  incomes: IncomeItem[];
  expenses: ExpenseItem[];
  wishes: WishItem[];
  market: MarketItem[];
  /** ids apagados, com o instante da exclusão — sem isso a exclusão ressuscita no merge. */
  deleted: Tombstone[];
}

/** Nome da spec F0 para o mesmo estado. */
export type SyncStateV2 = SyncState;

export function emptySyncState(): SyncState {
  return {
    titles: [],
    roles: [],
    agenda: [],
    wedding: [],
    vendors: [],
    trips: [],
    incomes: [],
    expenses: [],
    wishes: [],
    market: [],
    deleted: [],
  };
}

/**
 * Completa um estado parcial/antigo com coleções vazias. É a ponte de
 * compatibilidade: qualquer fonte que ainda fale o formato do MVP 1
 * (ou um JSON importado antigo) entra no V2 sem perder nada.
 */
export function normalizeSyncState(state: Partial<SyncState> | null | undefined): SyncState {
  const empty = emptySyncState();
  if (!state) return empty;
  for (const { key } of COLLECTIONS) {
    const value = state[key];
    if (Array.isArray(value)) {
      (empty as unknown as Record<string, unknown>)[key] = value;
    }
  }
  if (Array.isArray(state.deleted)) empty.deleted = state.deleted;
  return empty;
}

/** Carimbo de última edição de um item (updatedAt ou createdAt). */
export function stamp<T extends { updatedAt?: number; createdAt: number }>(item: T): number {
  return item.updatedAt ?? item.createdAt;
}

type MergeableItem = {
  id: string;
  updatedAt?: number;
  createdAt: number;
  wantedBy?: ('leonardo' | 'julia')[];
  wantedAt?: Partial<Record<'leonardo' | 'julia', number>>;
  ratingLeonardo?: number;
  ratingJulia?: number;
  fieldAt?: Record<string, number>;
};

/**
 * Merge por id, respeitando tombstones — e por campo (B6), não do item
 * inteiro: edições concorrentes em campos diferentes não se apagam.
 * - Um item apagado depois da última edição do outro some dos dois lados.
 * - Campos escalares: vence o valor do lado mais novo; o valor definido
 *   só no lado antigo é preservado (nunca apagado por `undefined`).
 * - Módulos novos: campo com `fieldAt` nos dois lados decide pelo
 *   carimbo do campo (limpar com `''`/`null` propaga); sem carimbo nos
 *   dois, cai na regra escalar acima.
 * - `wantedBy` (títulos/rolês): cada pessoa decide pelo seu `wantedAt`
 *   mais recente. Sem `wantedAt` (dados antigos), vale a união.
 * - Notas por pessoa: o valor definido de qualquer lado sobrevive; em
 *   conflito, vence o lado mais novo.
 * - A ordem é a local, com os itens só-remotos anexados no fim (B11).
 * - Itens só de um lado entram. Tombstone de item que voltou a existir
 *   (edição mais nova que a exclusão) sai da lista.
 */
export function mergeSyncStates(
  localInput: Partial<SyncState>,
  remoteInput: Partial<SyncState>,
): SyncState {
  const local = normalizeSyncState(localInput);
  const remote = normalizeSyncState(remoteInput);
  const deletedById = new Map<string, Tombstone>();
  for (const d of [...local.deleted, ...remote.deleted]) {
    const prev = deletedById.get(d.id);
    if (!prev || d.deletedAt > prev.deletedAt) deletedById.set(d.id, d);
  }

  const mergeItems = <T extends MergeableItem>(a: T[], b: T[], withWanted: boolean): T[] => {
    const byId = new Map<string, T>();
    for (const item of [...a, ...b]) {
      const tomb = deletedById.get(item.id);
      if (tomb !== undefined && tomb.deletedAt >= stamp(item)) continue;
      const prev = byId.get(item.id);
      byId.set(item.id, prev ? mergeItemFields(prev, item, withWanted) : item);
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

  const result = emptySyncState();
  const kept = new Set<string>();
  for (const { key } of COLLECTIONS) {
    const withWanted = key === 'titles' || key === 'roles';
    const merged = mergeItems(
      local[key] as MergeableItem[],
      remote[key] as MergeableItem[],
      withWanted,
    );
    (result as unknown as Record<string, unknown>)[key] = merged;
    for (const item of merged) kept.add(item.id);
  }
  // Tombstone só precisa viver enquanto algum lado ainda pode ter o item.
  result.deleted = [...deletedById.values()].filter((d) => !kept.has(d.id));
  return result;
}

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

const STRUCTURAL_KEYS = new Set(['id', 'createdAt', 'updatedAt', 'fieldAt', 'wantedBy', 'wantedAt']);

/** Merge por campo de duas versões do mesmo item (B6 + fieldAt F3). */
function mergeItemFields<T extends MergeableItem>(a: T, b: T, withWanted: boolean): T {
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
  // fieldAt (módulos novos): campo carimbado nos dois lados decide pelo
  // carimbo do campo — é o que faz edições concorrentes em campos
  // diferentes conviverem e o limpar (''/null) propagar. Empate exato
  // de carimbo com valores diferentes: desempate determinístico pelo
  // JSON do valor, para front e Worker convergirem igual.
  const aFieldAt = a.fieldAt ?? {};
  const bFieldAt = b.fieldAt ?? {};
  const fieldKeys = new Set([...Object.keys(aFieldAt), ...Object.keys(bFieldAt)]);
  if (fieldKeys.size > 0) {
    const mergedFieldAt: Record<string, number> = {};
    for (const key of fieldKeys) {
      if (STRUCTURAL_KEYS.has(key)) continue;
      const sa = aFieldAt[key];
      const sb = bFieldAt[key];
      if (sa !== undefined && sb !== undefined) {
        mergedFieldAt[key] = Math.max(sa, sb);
        const av = (a as Record<string, unknown>)[key];
        const bv = (b as Record<string, unknown>)[key];
        let winner: unknown;
        if (sa > sb) winner = av;
        else if (sb > sa) winner = bv;
        else winner = JSON.stringify(av) >= JSON.stringify(bv) ? av : bv;
        if (winner !== undefined) (merged as Record<string, unknown>)[key] = winner;
      } else if (sa !== undefined) {
        mergedFieldAt[key] = sa;
      } else if (sb !== undefined) {
        mergedFieldAt[key] = sb;
      }
    }
    (merged as MergeableItem).fieldAt =
      Object.keys(mergedFieldAt).length > 0 ? mergedFieldAt : undefined;
  }
  if (withWanted) {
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
  }
  merged.updatedAt = Math.max(aStamp, bStamp);
  merged.createdAt = Math.min(a.createdAt, b.createdAt);
  return merged;
}

export type { CollectionKey };
