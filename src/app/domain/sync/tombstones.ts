import { RoleItem } from '../catalog/role';
import { TitleItem } from '../catalog/title';
import { stamp, SyncState } from './merge';

/**
 * Tombstones, apagar tudo e importação (T8). Domínio puro.
 * Sem tombstone, item apagado ressuscita no merge com o outro aparelho.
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
