/**
 * Validação do PUT /api/sync (T24 — REQ-SEC-06, fecha S-06/S-10).
 * - 413 se o corpo passa de 256 KB ou se há mais de 200 títulos, 200
 *   rolês ou 200 tombstones (um PUT com 10 mil itens custava 10 mil
 *   escritas — 10% da quota diária — numa request só).
 * - Allowlist de campos por item (espelho de `TitleItem`/`RoleItem` em
 *   `src/app/core/models.ts`): o resto é descartado antes do merge —
 *   nada de campo arbitrário persistido e propagado ao outro aparelho.
 * - As chaves `__proto__`/`constructor`/`prototype` nunca entram no
 *   objeto sanitizado (nem no merge — ver `mergeItemFields`).
 */

export const MAX_SYNC_BODY_BYTES = 256 * 1024;
export const MAX_TITLES = 200;
export const MAX_ROLES = 200;
export const MAX_DELETED = 200;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const TITLE_FIELDS = new Set([
  'id',
  'title',
  'kind',
  'year',
  'posterUrl',
  'synopsis',
  'whereToWatch',
  'source',
  'externalId',
  'wantedBy',
  'wantedAt',
  'status',
  'ratingLeonardo',
  'ratingJulia',
  'createdAt',
  'updatedAt',
]);

const ROLE_FIELDS = new Set([
  'id',
  'title',
  'type',
  'place',
  'costBRL',
  'date',
  'wantedBy',
  'wantedAt',
  'status',
  'createdAt',
  'updatedAt',
]);

const DELETED_FIELDS = new Set(['id', 'kind', 'deletedAt']);

/** Copia só os campos da allowlist; fora dela (incluindo as chaves
 *  proibidas) tudo é descartado. Devolve `null` se o `id` não é string. */
export function sanitizeSyncItem(
  item: unknown,
  allowedFields: Set<string>,
): Record<string, unknown> | null {
  if (!item || typeof item !== 'object' || typeof (item as { id: unknown }).id !== 'string') {
    return null;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(item as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    if (allowedFields.has(key)) clean[key] = value;
  }
  return clean;
}

export function sanitizeTitle(item: unknown): Record<string, unknown> | null {
  return sanitizeSyncItem(item, TITLE_FIELDS);
}

export function sanitizeRole(item: unknown): Record<string, unknown> | null {
  return sanitizeSyncItem(item, ROLE_FIELDS);
}

export function sanitizeDeleted(item: unknown): Record<string, unknown> | null {
  return sanitizeSyncItem(item, DELETED_FIELDS);
}
