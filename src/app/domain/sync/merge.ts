import { RoleItem } from '../catalog/role';
import { TitleItem } from '../catalog/title';

/**
 * Merge do sync — fonte única do front (T7). Domínio puro: sem Angular,
 * sem fetch, sem storage. A mesma regra vale no Worker (PUT /api/sync
 * aplica tombstones + merge por campo); o teste de contrato
 * (test/contract/worker-merge.test.mjs) prova que os dois concordam.
 */

export interface SyncState {
  titles: TitleItem[];
  roles: RoleItem[];
  /** ids apagados, com o instante da exclusão — sem isso a exclusão ressuscita no merge. */
  deleted: { id: string; kind: 'title' | 'role'; deletedAt: number }[];
}

export function emptySyncState(): SyncState {
  return { titles: [], roles: [], deleted: [] };
}

/** Carimbo de última edição de um item (updatedAt ou createdAt). */
export function stamp<T extends { updatedAt?: number; createdAt: number }>(item: T): number {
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
      // O id veio de local.deleted/remote.deleted, então o find sempre
      // acha; o fallback é só para não usar non-null assertion.
      kind:
        local.deleted.find((d) => d.id === id)?.kind ??
        remote.deleted.find((d) => d.id === id)?.kind ??
        'title',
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
