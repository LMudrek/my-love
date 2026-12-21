import { COLLECTIONS, CollectionKey } from './collections';
import { emptySyncState, normalizeSyncState, stamp, SyncState, Tombstone } from './merge';

/**
 * Tombstones, apagar tudo e importação (T8 + F3). Domínio puro.
 * Sem tombstone, item apagado ressuscita no merge com o outro aparelho.
 * Todas as coleções do SyncStateV2 passam pelo registro central
 * (collections.ts): módulo novo entra aqui automaticamente.
 */

/**
 * "Apagar tudo" puro (REQ-06, H2): zera todas as coleções e registra um
 * tombstone por item apagado (inclusive singleton do casamento e renda).
 * Sem os tombstones, o merge com o outro aparelho ressuscitaria os
 * itens no próximo pull.
 */
export function clearAllState(
  stateInput: Partial<SyncState>,
  now: number = Date.now(),
): SyncState {
  const state = normalizeSyncState(stateInput);
  const deleted = [...state.deleted];
  const seen = new Set(deleted.map((d) => d.id));
  for (const { key, kind } of COLLECTIONS) {
    for (const item of state[key] as { id: string }[]) {
      if (!seen.has(item.id)) {
        deleted.push({ id: item.id, kind, deletedAt: now });
        seen.add(item.id);
      }
    }
  }
  return { ...emptySyncState(), deleted };
}

/** Apaga um item de uma coleção com tombstone (intenção genérica). */
export function removeFromState(
  stateInput: Partial<SyncState>,
  key: CollectionKey,
  id: string,
  now: number,
): SyncState {
  const state = normalizeSyncState(stateInput);
  const def = COLLECTIONS.find((c) => c.key === key);
  const items = state[key] as { id: string }[];
  if (!def || !items.some((item) => item.id === id)) return state;
  const next = { ...state };
  (next as unknown as Record<string, unknown>)[key] = items.filter((item) => item.id !== id);
  next.deleted = [...state.deleted, { id, kind: def.kind, deletedAt: now }];
  return next;
}

export interface ImportData extends Partial<SyncState> {
  /** Versão do arquivo: ausente/1 = export antigo, 2 = SyncStateV2. */
  version?: number;
}

export interface ImportResult {
  state: SyncState;
  addedTitles: number;
  addedRoles: number;
  /** Adicionados por coleção (todas as do registro). */
  added: Record<CollectionKey, number>;
  addedTotal: number;
}

/**
 * Importação pura de JSON (B10): upsert por id, vence a versão de maior
 * updatedAt. Ids em tombstones — do arquivo OU locais — nunca são
 * importados: importar um JSON antigo não ressuscita item apagado, em
 * nenhuma coleção. Os tombstones do arquivo passam a valer localmente.
 * Arquivo v1 (só titles/roles/deleted) importa igual; coleção ausente
 * no arquivo é "sem opinião", nunca apaga o que existe localmente.
 */
export function importIntoState(
  stateInput: Partial<SyncState>,
  data: ImportData,
  now: number = Date.now(),
): ImportResult {
  const state = normalizeSyncState(stateInput);
  const tombById = new Map<string, number>();
  for (const d of [...state.deleted, ...(data.deleted ?? [])]) {
    tombById.set(d.id, Math.max(tombById.get(d.id) ?? 0, d.deletedAt));
  }
  const result = { ...state };
  const added = {} as Record<CollectionKey, number>;
  let addedTotal = 0;
  for (const { key } of COLLECTIONS) {
    const current = state[key] as { id: string; updatedAt?: number; createdAt: number }[];
    const incoming = data[key] as
      | { id: string; updatedAt?: number; createdAt: number }[]
      | undefined;
    const byId = new Map(current.map((x) => [x.id, x]));
    for (const item of incoming ?? []) {
      const tomb = tombById.get(item.id);
      if (tomb !== undefined && tomb >= stamp(item)) continue;
      const prev = byId.get(item.id);
      if (!prev || stamp(item) >= stamp(prev)) {
        byId.set(item.id, { ...item, updatedAt: item.updatedAt ?? now });
      }
    }
    const merged = [...byId.values()];
    (result as unknown as Record<string, unknown>)[key] = merged;
    added[key] = merged.length - current.length;
    addedTotal += added[key];
  }
  const deleted: Tombstone[] = [...state.deleted];
  const seen = new Set(deleted.map((d) => d.id));
  for (const d of data.deleted ?? []) {
    if (!seen.has(d.id)) {
      deleted.push(d);
      seen.add(d.id);
    }
  }
  result.deleted = deleted;
  return {
    state: result,
    addedTitles: added.titles,
    addedRoles: added.roles,
    added,
    addedTotal,
  };
}
