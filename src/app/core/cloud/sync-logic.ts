import { RoleItem, TitleItem } from '../models';

/**
 * Lógica pura da sincronização com a nuvem (Cloudflare Worker + D1).
 * Sem Angular, sem fetch: testável com tsc + Node. A mesma regra de
 * merge vale no Worker (PUT /api/sync aplica tombstones + last-write-wins).
 */

export const INVITE_CHARSET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem 0/O, 1/I/l

export function generateInviteCode(random: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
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
 * Merge last-write-wins por id, respeitando tombstones.
 * - Um item apagado depois da última edição do outro some dos dois lados.
 * - Entre duas versões do mesmo id, vence a de maior updatedAt.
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
      if (!prev || stamp(item) >= stamp(prev)) byId.set(item.id, item);
    }
    return [...byId.values()].sort((x, y) => stamp(y) - stamp(x));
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

export function isValidInviteCode(code: string): boolean {
  return /^[A-Z2-9]{6}$/.test(code) && [...code].every((c) => INVITE_CHARSET.includes(c));
}
