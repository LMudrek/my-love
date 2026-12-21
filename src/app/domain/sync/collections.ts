/**
 * Registro central de coleções do SyncStateV2 (F3): merge, apagar tudo,
 * import e export iteram esta lista em vez de repetir os nomes em cada
 * função — é o que impede o próximo módulo de esquecer um lugar e
 * ressuscitar item apagado (ou sumir do export).
 *
 * `titles`/`roles` são as coleções do MVP 1 (intocadas, com voto/nota);
 * as demais são os módulos da paridade. O `kind` é o discriminador do
 * tombstone; no D1, as coleções novas moram na tabela genérica `items`
 * com `area` = chave da coleção (migração 0004).
 */

export type CollectionKey =
  | 'titles'
  | 'roles'
  | 'agenda'
  | 'wedding'
  | 'vendors'
  | 'trips'
  | 'incomes'
  | 'expenses'
  | 'wishes'
  | 'market';

export type TombstoneKind =
  | 'title'
  | 'role'
  | 'agenda'
  | 'wedding'
  | 'vendor'
  | 'trip'
  | 'income'
  | 'expense'
  | 'wish'
  | 'market';

export interface CollectionDef {
  key: CollectionKey;
  kind: TombstoneKind;
  /** Teto de itens por coleção no PUT/import (quota do free tier). */
  limit: number;
}

export const COLLECTIONS: readonly CollectionDef[] = [
  { key: 'titles', kind: 'title', limit: 200 },
  { key: 'roles', kind: 'role', limit: 200 },
  { key: 'agenda', kind: 'agenda', limit: 300 },
  { key: 'wedding', kind: 'wedding', limit: 1 },
  { key: 'vendors', kind: 'vendor', limit: 100 },
  { key: 'trips', kind: 'trip', limit: 200 },
  { key: 'incomes', kind: 'income', limit: 240 },
  { key: 'expenses', kind: 'expense', limit: 500 },
  { key: 'wishes', kind: 'wish', limit: 200 },
  { key: 'market', kind: 'market', limit: 300 },
];

/** Coleções novas (tabela genérica `items` no D1). */
export const MODULE_COLLECTIONS: readonly CollectionDef[] = COLLECTIONS.filter(
  (c) => c.key !== 'titles' && c.key !== 'roles',
);

export const TOMBSTONE_KINDS: readonly TombstoneKind[] = COLLECTIONS.map((c) => c.kind);

/** Teto de tombstones no PUT (cresce com apagar tudo de todos os módulos). */
export const MAX_DELETED = 1000;
