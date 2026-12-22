/**
 * Central do Casal — Worker (Cloudflare Workers + D1).
 * O Worker é o ÚNICO ponto que fala com o D1. O front nunca acessa o
 * banco direto e nunca vê o token de ninguém além do seu.
 *
 * Autorização: cada membro tem um token de alta entropia, gerado aqui
 * e guardado no navegador dele. O Worker guarda só o SHA-256 do token.
 * Toda request (exceto criar/entrar na central) exige
 * `Authorization: Bearer <token>`; o Worker resolve o couple_id a
 * partir do token e TODAS as queries filtram por esse couple_id.
 * Sem token válido: 401, sem ler nem escrever nada.
 *
 * O código de convite (8 caracteres; os antigos de 6 continuam válidos
 * até expirarem) só serve para ENTRAR na central. Depois disso, quem
 * manda é o token do membro.
 */

// ---- Tipos mínimos do runtime (sem @cloudflare/workers-types) ----
interface D1Prepared {
  bind(...args: unknown[]): D1Prepared;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
interface D1Database {
  prepare(sql: string): D1Prepared;
  batch(statements: D1Prepared[]): Promise<unknown[]>;
}
interface AnalyticsEngineDataset {
  writeDataPoint(point: { blobs: string[]; doubles: number[]; indexes: string[] }): void;
}
interface Env {
  DB: D1Database;
  /** Analytics Engine (métricas) — opcional: sem binding, sem métrica,
   * nunca quebra a request. */
  METRICS?: AnalyticsEngineDataset;
  /** Version metadata da Cloudflare (id da versão publicada). */
  CF_VERSION_METADATA?: { id: string; tag?: string; timestamp?: string };
}

import {
  CREATE_LIMIT_PER_HOUR,
  CREATE_LIMIT_WINDOW_MS,
  JOIN_GLOBAL_LIMIT_PER_10_MIN,
  JOIN_GLOBAL_WINDOW_MS,
  MCP_CODE_LIMIT_PER_HOUR,
  MCP_LIMIT_WINDOW_MS,
  MCP_PROTOCOL_LIMIT_PER_HOUR,
  checkRateLimit,
  incrementRateLimitCounter,
} from './rate-limit.ts';
import { corsHeaders, isMcpOriginAllowed, mcpCorsHeaders } from './cors.ts';
import { COLLECTION_KEYS, type CollectionKey, type Person } from './mcp-catalog.ts';
import { handleMcpRequest } from './mcp-protocol.ts';
import {
  dispatchTool,
  emptySyncState,
  type CoreResult,
  type SyncItem,
  type SyncState,
  type Tombstone,
} from './mcp-tools.ts';
import {
  COLLECTION_LIMITS,
  MAX_SYNC_BODY_BYTES,
  MODULE_AREAS,
  SANITIZERS,
  capTombstones,
  sanitizeDeleted,
} from './validation.ts';
import {
  INVITE_CODE_TTL_MS,
  generateInviteCode,
  isValidInviteCode,
  normalizeInviteCode,
} from './invite-code.ts';
import {
  MCP_TOKEN_CLEANUP_AFTER_MS,
  MCP_TOKEN_CREATE_LIMIT_PER_HOUR,
  MCP_TOKEN_DEFAULT_VALIDITY_DAYS,
  MCP_TOKEN_LIST_LIMIT_PER_HOUR,
  MCP_TOKEN_MAX_ACTIVE_PER_PERSON,
  MCP_TOKEN_REVOKE_LIMIT_PER_HOUR,
  generateMcpToken,
  isMcpTokenFormat,
  looksLikeMcpToken,
  parseStoredScopes,
  validateMcpTokenInput,
  type McpScope,
} from './mcp-token.ts';
import {
  buildLogEvent,
  buildMetricDataPoint,
  correlationIdFrom,
  measure,
  newRequestContext,
  routeLabel,
  sanitizeClientEvent,
  type RequestContext,
} from './observability.ts';

const MAX_JOIN_FAILURES = 10;
const JOIN_WINDOW_MS = 10 * 60 * 1000;
/** Vida útil do token de membro: 90 dias, renovado a cada uso (T24). */
const TOKEN_TTL_MS = 90 * 24 * 3600 * 1000;

// Person/CollectionKey/SyncItem/SyncState/Tombstone e emptySyncState
// moram em mcp-catalog.ts/mcp-tools.ts (fonte única com a camada MCP).

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function withCors(res: Response, req: Request): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(corsHeaders(req))) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newToken(): string {
  return `${crypto.randomUUID()}-${crypto.randomUUID()}`;
}

function stamp(item: SyncItem): number {
  return item.updatedAt ?? item.createdAt;
}

/** Merge por id, respeitando tombstones — e por campo (B6 + fieldAt
 *  F3), espelho de domain/sync/merge.ts no front. Ver o comentário lá
 *  para as regras; resumo: escalares last-write-wins, campo com
 *  `fieldAt` nos dois lados decide pelo carimbo do campo, `wantedBy`
 *  por pessoa via `wantedAt` (só títulos/rolês), notas por pessoa
 *  preservadas, ordem local mantida (B11). */
function mergeStates(local: SyncState, remote: SyncState): SyncState {
  const deletedById = new Map<string, Tombstone>();
  for (const d of [...local.deleted, ...remote.deleted]) {
    const prev = deletedById.get(d.id);
    if (!prev || d.deletedAt > prev.deletedAt) deletedById.set(d.id, d);
  }
  const mergeItems = (a: SyncItem[], b: SyncItem[], withWanted: boolean): SyncItem[] => {
    const byId = new Map<string, SyncItem>();
    for (const item of [...a, ...b]) {
      const tomb = deletedById.get(item.id);
      if (tomb !== undefined && tomb.deletedAt >= stamp(item)) continue;
      const prev = byId.get(item.id);
      byId.set(item.id, prev ? mergeItemFields(prev, item, withWanted) : item);
    }
    const ordered: SyncItem[] = [];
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
  for (const key of COLLECTION_KEYS) {
    const merged = mergeItems(local[key], remote[key], key === 'titles' || key === 'roles');
    result[key] = merged;
    for (const item of merged) kept.add(item.id);
  }
  // Auto-cura: só os 1000 tombstones mais recentes sobrevivem ao
  // merge; central envenenada com mais que isso volta a sincronizar
  // em vez de tomar 413 para sempre (trade-off na spec, REQ-MCP-32).
  result.deleted = capTombstones(
    [...deletedById.values()].filter((d) => !kept.has(d.id)),
  );
  return result;
}

function wantedStamp(item: SyncItem, person: string): number {
  if (item.wantedAt?.[person] !== undefined) return item.wantedAt[person];
  return item.wantedBy?.includes(person) ? stamp(item) : -1;
}

function mergeWanted(
  a: SyncItem,
  b: SyncItem,
): { wantedBy: string[]; wantedAt: Record<string, number> } {
  const wantedBy: string[] = [];
  const wantedAt: Record<string, number> = {};
  for (const person of ['leonardo', 'julia']) {
    const sa = wantedStamp(a, person);
    const sb = wantedStamp(b, person);
    const best = Math.max(sa, sb);
    if (best >= 0) wantedAt[person] = best;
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

const STRUCTURAL_KEYS = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'fieldAt',
  'wantedBy',
  'wantedAt',
]);

function mergeItemFields(a: SyncItem, b: SyncItem, withWanted: boolean): SyncItem {
  const aStamp = stamp(a);
  const bStamp = stamp(b);
  const newer = bStamp >= aStamp ? b : a;
  const older = newer === b ? a : b;
  const merged: SyncItem = { ...older };
  for (const [key, value] of Object.entries(newer)) {
    // S-10: `__proto__`/`constructor`/`prototype` nunca são copiados no
    // merge (o PUT já sanitiza na borda — isto é defesa em profundidade).
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (value !== undefined) merged[key] = value;
  }
  // fieldAt (módulos novos): espelho exato do front, inclusive o
  // desempate determinístico por JSON em empate de carimbo.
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
        const av = a[key];
        const bv = b[key];
        let winner: unknown;
        if (sa > sb) winner = av;
        else if (sb > sa) winner = bv;
        else winner = JSON.stringify(av) >= JSON.stringify(bv) ? av : bv;
        if (winner !== undefined) merged[key] = winner;
      } else if (sa !== undefined) {
        mergedFieldAt[key] = sa;
      } else if (sb !== undefined) {
        mergedFieldAt[key] = sb;
      }
    }
    merged.fieldAt = Object.keys(mergedFieldAt).length > 0 ? mergedFieldAt : undefined;
  }
  if (withWanted) {
    for (const field of ['ratingLeonardo', 'ratingJulia'] as const) {
      const av = a[field];
      const bv = b[field];
      if (av !== undefined && bv !== undefined) {
        merged[field] = bStamp >= aStamp ? bv : av;
      } else if (av !== undefined) {
        merged[field] = av;
      } else if (bv !== undefined) {
        merged[field] = bv;
      }
    }
    const { wantedBy, wantedAt } = mergeWanted(a, b);
    merged.wantedBy = wantedBy;
    merged.wantedAt = Object.keys(wantedAt).length > 0 ? wantedAt : undefined;
  }
  merged.updatedAt = Math.max(aStamp, bStamp);
  merged.createdAt = Math.min(a.createdAt, b.createdAt);
  return merged;
}

async function readState(db: D1Database, coupleId: string): Promise<SyncState> {
  const [titleRows, roleRows, itemRows, deletedRows] = await Promise.all([
    db.prepare('SELECT data FROM titles WHERE couple_id = ?').bind(coupleId).all<{ data: string }>(),
    db.prepare('SELECT data FROM roles WHERE couple_id = ?').bind(coupleId).all<{ data: string }>(),
    db
      .prepare('SELECT area, data FROM items WHERE couple_id = ?')
      .bind(coupleId)
      .all<{ area: string; data: string }>(),
    db
      .prepare('SELECT id, kind, deleted_at AS deletedAt FROM deleted WHERE couple_id = ?')
      .bind(coupleId)
      .all<Tombstone>(),
  ]);
  const state = emptySyncState();
  state.titles = titleRows.results.map((r) => JSON.parse(r.data) as SyncItem);
  state.roles = roleRows.results.map((r) => JSON.parse(r.data) as SyncItem);
  for (const row of itemRows.results) {
    if ((MODULE_AREAS as readonly string[]).includes(row.area)) {
      state[row.area as CollectionKey].push(JSON.parse(row.data) as SyncItem);
    }
  }
  state.deleted = deletedRows.results;
  // Ordem determinística (F6): sem ORDER BY o SQLite devolve na ordem
  // que quiser (na prática, por updated_at via índice) e a lista
  // embaralhava entre aparelhos após PUT/GET. Ordenar por
  // (createdAt, id) aqui faz os dois aparelhos lerem a mesma ordem —
  // é o critério do teste de contrato "ordem estável".
  const byCreation = (a: SyncItem, b: SyncItem): number =>
    a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const key of COLLECTION_KEYS) state[key].sort(byCreation);
  state.deleted.sort(
    (a, b) => a.deletedAt - b.deletedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return state;
}

/** JSON canônico (chaves ordenadas) para comparar item antes/depois. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Escrita por diferença (F3, pré-requisito de quota): só upsert do que
 * mudou em relação ao estado lido do D1, mais os deletes/tombstones
 * novos. Antes, cada PUT reescrevia todos os itens — com gastos e
 * mercado isso multiplicaria escritas D1 por sync.
 *
 * Ordem (B8): tombstones/deletes PRIMEIRO. Cada db.batch() é atômico,
 * mas o estado é escrito em lotes de 50 — entre lotes não há
 * atomicidade. Com os deletes primeiro, uma falha parcial só pode
 * perder edições (o front mantém pushPending e tenta de novo), nunca
 * ressuscitar um item apagado.
 */
async function writeStateDiff(
  db: D1Database,
  coupleId: string,
  before: SyncState,
  after: SyncState,
): Promise<boolean> {
  const stmts: D1Prepared[] = [];
  const beforeDeleted = new Map(before.deleted.map((d) => [`${d.kind}|${d.id}`, d.deletedAt]));
  const afterDeleted = new Map(after.deleted.map((d) => [`${d.kind}|${d.id}`, d]));
  const beforeIds = new Set<string>();
  for (const key of COLLECTION_KEYS) {
    for (const item of before[key]) beforeIds.add(item.id);
  }

  // 1) Tombstones novos/alterados + delete da linha do item apagado.
  for (const d of after.deleted) {
    if (beforeDeleted.get(`${d.kind}|${d.id}`) !== d.deletedAt) {
      stmts.push(
        db
          .prepare(
            'INSERT INTO deleted (id, couple_id, kind, deleted_at) VALUES (?, ?, ?, ?) ' +
              'ON CONFLICT(id, couple_id, kind) DO UPDATE SET deleted_at = excluded.deleted_at',
          )
          .bind(d.id, coupleId, d.kind, d.deletedAt),
      );
    }
    if (beforeIds.has(d.id)) {
      if (d.kind === 'title' || d.kind === 'role') {
        const table = d.kind === 'title' ? 'titles' : 'roles';
        stmts.push(
          db.prepare(`DELETE FROM ${table} WHERE id = ? AND couple_id = ?`).bind(d.id, coupleId),
        );
      } else {
        stmts.push(
          db.prepare('DELETE FROM items WHERE id = ? AND couple_id = ?').bind(d.id, coupleId),
        );
      }
    }
  }
  // 2) Tombstone que saiu do estado (item recriado depois da exclusão):
  //    a linha precisa sair do D1, senão ela volta no próximo GET.
  for (const d of before.deleted) {
    if (!afterDeleted.has(`${d.kind}|${d.id}`)) {
      stmts.push(
        db
          .prepare('DELETE FROM deleted WHERE id = ? AND couple_id = ? AND kind = ?')
          .bind(d.id, coupleId, d.kind),
      );
    }
  }
  // 3) Upsert só dos itens novos ou alterados, por tabela/área.
  for (const key of COLLECTION_KEYS) {
    const beforeById = new Map(before[key].map((item) => [item.id, canonicalJson(item)]));
    for (const item of after[key]) {
      if (beforeById.get(item.id) === canonicalJson(item)) continue;
      if (key === 'titles' || key === 'roles') {
        stmts.push(
          db
            .prepare(
              `INSERT INTO ${key} (id, couple_id, data, updated_at) VALUES (?, ?, ?, ?) ` +
                'ON CONFLICT(id, couple_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
            )
            .bind(item.id, coupleId, JSON.stringify(item), stamp(item)),
        );
      } else {
        stmts.push(
          db
            .prepare(
              'INSERT INTO items (id, couple_id, area, data, updated_at) VALUES (?, ?, ?, ?, ?) ' +
                'ON CONFLICT(id, couple_id) DO UPDATE SET area = excluded.area, data = excluded.data, updated_at = excluded.updated_at',
            )
            .bind(item.id, coupleId, key, JSON.stringify(item), stamp(item)),
        );
      }
    }
  }
  if (stmts.length === 0) return false;
  // Versão de sync (fase performance/quota): sobe só quando algo de
  // fato muda, como PRIMEIRO statement do primeiro batch. Falha
  // parcial depois do bump só causa um pull completo a mais no outro
  // aparelho; falha do primeiro batch não muda dado nem versão
  // (batch é atômico). É o que alimenta o ETag do pull condicional —
  // PUT do front e escrita MCP passam por aqui, então os dois sobem
  // a versão do mesmo jeito.
  stmts.unshift(
    db
      .prepare('UPDATE couples SET sync_version = sync_version + 1 WHERE id = ?')
      .bind(coupleId),
  );
  // Em lotes de 50 (limite de queries por invocação no plano grátis).
  for (let i = 0; i < stmts.length; i += 50) {
    await db.batch(stmts.slice(i, i + 50));
  }
  return true;
}

/** Resolve o membro a partir do token. Null = sem acesso.
 * T24 (REQ-SEC-02/REQ-SEC-08): token expirado (`expires_at` passado)
 * ou revogado (`revoked_at` — sempre NULL por enquanto, defesa em
 * profundidade) devolve null; a cada uso autenticado o token é renovado
 * (sliding: `expires_at = agora + 90 dias`) e `last_seen_at`/`last_ip`
 * são atualizados (auditoria mínima). A pessoa vem da linha do token —
 * é ela que a camada MCP usa para voto/nota (REQ-MCP-15/25). */
async function authMember(
  db: D1Database,
  token: string,
  ip: string,
): Promise<{ coupleId: string; person: Person; syncVersion: number } | null> {
  if (!token) return null;
  // Token MCP nunca vale no funil REST (REQ-HARD-14e): o prefixo nem
  // chega à busca em couple_members — proibição estrutural, não um
  // `if` de escopo. Token MCP só autentica no /mcp (authMcpToken).
  if (looksLikeMcpToken(token)) return null;
  const hash = await sha256Hex(token);
  // JOIN com couples traz a sync_version junto (fase
  // performance/quota): 2 lookups indexados numa query só — é a
  // versão "antes" da request, usada pelo pull condicional (304) e
  // pela regra anti-corrida do ETag do PUT, sem query extra.
  const row = await db
    .prepare(
      'SELECT m.couple_id AS coupleId, m.person AS person, ' +
        'm.expires_at AS expiresAt, m.revoked_at AS revokedAt, ' +
        'm.last_seen_at AS lastSeenAt, c.sync_version AS syncVersion ' +
        'FROM couple_members m JOIN couples c ON c.id = m.couple_id ' +
        'WHERE m.token_hash = ?',
    )
    .bind(hash)
    .first<{
      coupleId: string;
      person: Person;
      expiresAt: number | null;
      revokedAt: number | null;
      lastSeenAt: number | null;
      syncVersion: number;
    }>();
  if (!row) return null;
  const now = Date.now();
  if (row.revokedAt !== null) return null;
  if (row.expiresAt !== null && now > row.expiresAt) return null;
  // Renovação deslizante + auditoria no máximo 1x/hora por token
  // (espelha o last_used_at do token MCP): antes era 1 escrita D1
  // por request — com polling, 1 escrita por pull, para sempre. A
  // expiração continua de 90 dias deslizantes na prática: renova na
  // primeira request de cada hora de uso.
  if (row.lastSeenAt === null || row.lastSeenAt < now - 3600 * 1000) {
    await db
      .prepare(
        'UPDATE couple_members SET expires_at = ?, last_seen_at = ?, last_ip = ? WHERE token_hash = ?',
      )
      .bind(now + TOKEN_TTL_MS, now, ip, hash)
      .run();
  }
  return { coupleId: row.coupleId, person: row.person, syncVersion: row.syncVersion };
}

async function authMemberFromRequest(
  db: D1Database,
  req: Request,
): Promise<{ coupleId: string; person: Person; syncVersion: number } | null> {
  const header = req.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  return authMember(db, token, req.headers.get('CF-Connecting-IP') ?? 'unknown');
}

// ---- Token MCP escopado (REQ-HARD-01..18) ----

interface IssuedMcpToken {
  id: string;
  token: string;
  label: string;
  scopes: McpScope[];
  person: Person;
  createdAt: number;
  expiresAt: number;
}

/** Tokens ativos (não revogados e não expirados) da pessoa. */
async function countActiveMcpTokens(
  db: D1Database,
  coupleId: string,
  person: Person,
  now: number,
): Promise<number> {
  const row = await db
    .prepare(
      'SELECT COUNT(*) AS total FROM mcp_tokens ' +
        'WHERE couple_id = ? AND person = ? AND revoked_at IS NULL AND expires_at > ?',
    )
    .bind(coupleId, person, now)
    .first<{ total: number }>();
  return row?.total ?? 0;
}

/**
 * Emite um token MCP para a pessoa indicada, respeitando o teto de
 * ativos por pessoa (REQ-HARD-09). Devolve null se o teto estourou —
 * nada é criado. No D1 só o SHA-256 do token inteiro (REQ-HARD-06);
 * o valor só existe nesta resposta. Validade fixa, sem renovação
 * (REQ-HARD-04).
 */
async function issueMcpToken(
  db: D1Database,
  coupleId: string,
  person: Person,
  label: string,
  scopes: McpScope[],
  validityDays: number,
): Promise<IssuedMcpToken | null> {
  const now = Date.now();
  const token = generateMcpToken();
  const id = crypto.randomUUID();
  const expiresAt = now + validityDays * 24 * 3600 * 1000;
  // INSERT condicionado ao teto na mesma escrita: rajada paralela de
  // emissões não fura o teto entre a contagem e o insert (o D1
  // serializa a escrita; quem passa do teto insere 0 linhas).
  const result = (await db
    .prepare(
      'INSERT INTO mcp_tokens ' +
        '(id, couple_id, person, label, token_hash, scopes, created_at, expires_at, revoked_at, last_used_at) ' +
        'SELECT ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL ' +
        'WHERE (SELECT COUNT(*) FROM mcp_tokens WHERE couple_id = ? AND person = ? ' +
        'AND revoked_at IS NULL AND expires_at > ?) < ?',
    )
    .bind(
      id,
      coupleId,
      person,
      label,
      await sha256Hex(token),
      scopes.join(','),
      now,
      expiresAt,
      coupleId,
      person,
      now,
      MCP_TOKEN_MAX_ACTIVE_PER_PERSON,
    )
    .run()) as { meta?: { changes?: number } } | null;
  if (!result?.meta || result.meta.changes !== 1) return null;
  return { id, token, label, scopes, person, createdAt: now, expiresAt };
}

/**
 * Auth do token MCP no /mcp: busca pelo hash (coluna UNIQUE), nunca
 * compara token cru. Revogado, expirado e inexistente são o mesmo
 * null (401 genérico indistinguível). Escopo adulterado na linha cai
 * fail-closed (parseStoredScopes). `last_used_at` atualiza no máximo
 * 1×/hora (REQ-HARD-18); `last_ip` não é gravado para token MCP.
 */
async function authMcpToken(
  db: D1Database,
  token: string,
): Promise<{
  coupleId: string;
  person: Person;
  scopes: ReadonlySet<McpScope>;
  tokenId: string;
} | null> {
  if (!isMcpTokenFormat(token)) return null;
  const hash = await sha256Hex(token);
  const row = await db
    .prepare(
      'SELECT id, couple_id, person, scopes, expires_at AS expiresAt, revoked_at AS revokedAt ' +
        'FROM mcp_tokens WHERE token_hash = ?',
    )
    .bind(hash)
    .first<{
      id: string;
      couple_id: string;
      person: Person;
      scopes: string;
      expiresAt: number;
      revokedAt: number | null;
    }>();
  if (!row) return null;
  const now = Date.now();
  if (row.revokedAt !== null) return null;
  if (now > row.expiresAt) return null;
  await db
    .prepare(
      'UPDATE mcp_tokens SET last_used_at = ? WHERE id = ? ' +
        'AND (last_used_at IS NULL OR last_used_at < ?)',
    )
    .bind(now, row.id, now - 3600 * 1000)
    .run();
  return {
    coupleId: row.couple_id,
    person: row.person,
    scopes: parseStoredScopes(row.scopes),
    tokenId: row.id,
  };
}

/**
 * Limpeza oportunista sem cron (REQ-HARD-11): na emissão e na
 * listagem, apaga linhas da própria central revogadas ou expiradas
 * há mais de 30 dias, em query limitada. Nunca apaga token ativo nem
 * linha de outra central; falha de limpeza não bloqueia a operação.
 */
async function cleanupMcpTokens(db: D1Database, coupleId: string): Promise<void> {
  const cutoff = Date.now() - MCP_TOKEN_CLEANUP_AFTER_MS;
  try {
    await db
      .prepare(
        'DELETE FROM mcp_tokens WHERE id IN (' +
          'SELECT id FROM mcp_tokens WHERE couple_id = ? AND ' +
          '((revoked_at IS NOT NULL AND revoked_at < ?) OR expires_at < ?) LIMIT 100)',
      )
      .bind(coupleId, cutoff, cutoff)
      .run();
  } catch {
    // Limpeza é oportunista: falhar aqui não bloqueia emissão/listagem.
  }
}

const MCP_TOKEN_CAP_MESSAGE =
  `teto de ${MCP_TOKEN_MAX_ACTIVE_PER_PERSON} tokens MCP ativos por pessoa atingido. ` +
  'Revogue um token na faixa Central (seção Agentes (MCP)) antes de emitir outro.';

/** POST /api/mcp-tokens — emissão só com token de membro, para si. */
async function handleMcpTokenCreate(
  db: D1Database,
  req: Request,
  member: { coupleId: string; person: Person },
): Promise<Response> {
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > 4096) {
    return json({ error: 'estado muito grande' }, 413);
  }
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  const validated = validateMcpTokenInput(body);
  if (!validated.ok) return json({ error: validated.message }, 400);
  await cleanupMcpTokens(db, member.coupleId);
  // Teto antes do limite de rajada: emissão além do teto é 409
  // nomeando o teto (REQ-HARD-09), mesmo dentro da mesma hora em que
  // os 10 foram emitidos; o limite de 10/hora pega o ciclo
  // emitir→revogar→emitir em rajada.
  const active = await countActiveMcpTokens(
    db,
    member.coupleId,
    member.person,
    Date.now(),
  );
  if (active >= MCP_TOKEN_MAX_ACTIVE_PER_PERSON) {
    return json({ error: MCP_TOKEN_CAP_MESSAGE }, 409);
  }
  if (
    !(await checkRateLimit(
      db,
      `mcp-token-create|${member.coupleId}`,
      MCP_TOKEN_CREATE_LIMIT_PER_HOUR,
      MCP_LIMIT_WINDOW_MS,
    ))
  ) {
    return json({ error: 'muitas tentativas, tente mais tarde' }, 429);
  }
  // Pessoa e central são as do token de membro chamador; nenhum campo
  // do corpo escolhe pessoa ou central (REQ-HARD-02).
  const issued = await issueMcpToken(
    db,
    member.coupleId,
    member.person,
    validated.value.label,
    validated.value.scopes,
    validated.value.validityDays,
  );
  if (!issued) return json({ error: MCP_TOKEN_CAP_MESSAGE }, 409);
  // Única vez que o valor aparece (REQ-HARD-05), sem cache.
  return json(
    {
      id: issued.id,
      token: issued.token,
      label: issued.label,
      scopes: issued.scopes,
      person: issued.person,
      createdAt: issued.createdAt,
      expiresAt: issued.expiresAt,
    },
    201,
    { 'Cache-Control': 'no-store' },
  );
}

/** GET /api/mcp-tokens — tokens da central, sem valor nem hash. */
async function handleMcpTokenList(
  db: D1Database,
  member: { coupleId: string; person: Person },
): Promise<Response> {
  if (
    !(await checkRateLimit(
      db,
      `mcp-token-list|${member.coupleId}`,
      MCP_TOKEN_LIST_LIMIT_PER_HOUR,
      MCP_LIMIT_WINDOW_MS,
    ))
  ) {
    return json({ error: 'muitas tentativas, tente mais tarde' }, 429);
  }
  await cleanupMcpTokens(db, member.coupleId);
  const rows = await db
    .prepare(
      'SELECT id, label, scopes, person, created_at AS createdAt, expires_at AS expiresAt, ' +
        'last_used_at AS lastUsedAt, revoked_at AS revokedAt ' +
        'FROM mcp_tokens WHERE couple_id = ? ORDER BY created_at ASC, id ASC',
    )
    .bind(member.coupleId)
    .all<{
      id: string;
      label: string;
      scopes: string;
      person: Person;
      createdAt: number;
      expiresAt: number;
      lastUsedAt: number | null;
      revokedAt: number | null;
    }>();
  return json({
    tokens: rows.results.map((row) => ({
      id: row.id,
      label: row.label,
      scopes: [...parseStoredScopes(row.scopes)],
      person: row.person,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      lastUsedAt: row.lastUsedAt,
      revokedAt: row.revokedAt,
    })),
  });
}

/**
 * DELETE /api/mcp-tokens/:id — revogação imediata (REQ-HARD-08).
 * Qualquer pessoa da central revoga qualquer token da central; id
 * inexistente ou de outra central é o mesmo 404 genérico. Revogar de
 * novo é idempotente (204 sem mudar o revoked_at original).
 */
async function handleMcpTokenRevoke(
  db: D1Database,
  member: { coupleId: string; person: Person },
  id: string,
): Promise<Response> {
  // Rate limit ANTES do check de existência (lote corretivo do
  // Judge): id inexistente ou de outra central também conta, senão
  // varredura de ids fica de graça e vira oráculo de enumeração.
  if (
    !(await checkRateLimit(
      db,
      `mcp-token-revoke|${member.coupleId}`,
      MCP_TOKEN_REVOKE_LIMIT_PER_HOUR,
      MCP_LIMIT_WINDOW_MS,
    ))
  ) {
    return json({ error: 'muitas tentativas, tente mais tarde' }, 429);
  }
  const row = await db
    .prepare('SELECT id FROM mcp_tokens WHERE id = ? AND couple_id = ?')
    .bind(id, member.coupleId)
    .first<{ id: string }>();
  if (!row) return json({ error: 'não encontrado' }, 404);
  await db
    .prepare(
      'UPDATE mcp_tokens SET revoked_at = ? WHERE id = ? AND couple_id = ? AND revoked_at IS NULL',
    )
    .bind(Date.now(), id, member.coupleId)
    .run();
  return new Response(null, { status: 204 });
}

function isPerson(value: unknown): value is Person {
  return value === 'leonardo' || value === 'julia';
}

/**
 * Núcleo de criar central (REST e MCP compartilham): devolve resultado
 * estruturado; cada transporte monta a sua resposta. Rate limit, código
 * de 8 e token são os mesmos nos dois (REQ-MCP-11/16).
 */
async function createCoupleCore(
  db: D1Database,
  person: unknown,
  ip: string,
  options: { mcpBootstrap?: boolean } = {},
): Promise<CoreResult> {
  if (!isPerson(person)) return { status: 400, kind: 'invalid' };
  // Rate limit (T23, AD-015): 50 creates por IP por hora → 429 no 51º.
  if (
    !(await checkRateLimit(db, `create|${ip}`, CREATE_LIMIT_PER_HOUR, CREATE_LIMIT_WINDOW_MS))
  ) {
    return { status: 429, kind: 'rate_limited' };
  }
  await cleanupStaleRateLimitRows(db);
  const coupleId = crypto.randomUUID();
  const now = Date.now();
  let code = generateInviteCode();
  let created = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await db
        .prepare('INSERT INTO couples (id, code, created_at, code_expires_at) VALUES (?, ?, ?, ?)')
        .bind(coupleId, code, now, now + INVITE_CODE_TTL_MS)
        .run();
      created = true;
      break;
    } catch {
      code = generateInviteCode(); // colisão de código: tenta outro
    }
  }
  if (!created) return { status: 500, kind: 'error' };
  const token = newToken();
  await db
    .prepare(
      'INSERT INTO couple_members (id, couple_id, person, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(crypto.randomUUID(), coupleId, person, await sha256Hex(token), now, now + TOKEN_TTL_MS)
    .run();
  const data: Record<string, unknown> = {
    coupleId,
    code,
    codeExpiresAt: now + INVITE_CODE_TTL_MS,
    memberToken: token,
  };
  if (options.mcpBootstrap) {
    // Bootstrap MCP (REQ-HARD-21): token de agente leitura+escrita,
    // 30 dias. Central nova tem 0 tokens da pessoa, o teto não morde.
    const issued = await issueMcpToken(
      db,
      coupleId,
      person,
      'bootstrap-mcp',
      ['leitura', 'escrita'],
      MCP_TOKEN_DEFAULT_VALIDITY_DAYS,
    );
    if (!issued) return { status: 500, kind: 'error' };
    data['mcpToken'] = issued.token;
  }
  return { status: 201, kind: 'ok', data };
}

async function handleCoupleCreate(db: D1Database, req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { person?: unknown };
  const result = await createCoupleCore(
    db,
    body.person,
    req.headers.get('CF-Connecting-IP') ?? 'unknown',
  );
  if (result.kind === 'invalid') return json({ error: 'person inválido' }, 400);
  if (result.kind === 'rate_limited') {
    return json({ error: 'muitas centrais criadas, tente mais tarde' }, 429);
  }
  if (result.kind !== 'ok' || !result.data) {
    return json({ error: 'não consegui criar a central, tente de novo' }, 500);
  }
  const { coupleId, code, memberToken } = result.data;
  return json({ coupleId, code, memberToken }, 201);
}

/**
 * Núcleo de entrar com código (REST e MCP compartilham): mesmos limites
 * globais e por (código, IP), mesma expiração e mesmo erro genérico
 * para código inexistente ou expirado (REQ-MCP-14/16).
 */
async function joinCoupleCore(
  db: D1Database,
  rawCode: unknown,
  person: unknown,
  ip: string,
  options: { mcpBootstrap?: boolean } = {},
): Promise<CoreResult> {
  const code = typeof rawCode === 'string' ? normalizeInviteCode(rawCode) : '';
  if (!isValidInviteCode(code) || !isPerson(person)) {
    return { status: 400, kind: 'invalid' };
  }
  // Rate limit global (T23, AD-015): 30 tentativas por IP em 10 min,
  // independente do código — é o que fecha a varredura de códigos
  // distintos (o limite por (código, IP) abaixo não a pegaria).
  if (
    !(await checkRateLimit(
      db,
      `join-global|${ip}`,
      JOIN_GLOBAL_LIMIT_PER_10_MIN,
      JOIN_GLOBAL_WINDOW_MS,
    ))
  ) {
    return { status: 429, kind: 'rate_limited' };
  }
  // Rate limit: 10 falhas por código E IP em 10 minutos. A chave inclui o IP
  // para um atacante não conseguir travar o código do casal errando de propósito.
  const attemptKey = `${code}|${ip}`;
  const now = Date.now();
  const attempt = await db
    .prepare('SELECT failures, window_start AS windowStart FROM join_attempts WHERE code = ?')
    .bind(attemptKey)
    .first<{ failures: number; windowStart: number }>();
  if (attempt && attempt.failures >= MAX_JOIN_FAILURES && now - attempt.windowStart < JOIN_WINDOW_MS) {
    return { status: 429, kind: 'rate_limited' };
  }
  // Falha conta com o mesmo incremento atômico dos outros limites:
  // rajada paralela de palpites não perde incremento nem zera a
  // janela (o read-then-write anterior perdia os dois).
  const fail = async () => {
    await incrementRateLimitCounter(db, attemptKey, JOIN_WINDOW_MS, now);
  };
  const couple = await db
    .prepare('SELECT id, code_expires_at AS codeExpiresAt FROM couples WHERE code = ?')
    .bind(code)
    .first<{ id: string; codeExpiresAt: number | null }>();
  // Código expirado devolve 404 igual a inexistente, sem distinguir
  // (REQ-SEC-07). `codeExpiresAt` NULL só existe em banco anterior à
  // migração 0003 sem backfill — tratado como não-expirado.
  if (!couple || (couple.codeExpiresAt !== null && now > couple.codeExpiresAt)) {
    await fail();
    return { status: 404, kind: 'not_found' };
  }
  // Bootstrap MCP (REQ-HARD-21): o teto de tokens ativos da pessoa é
  // conferido ANTES de emitir qualquer credencial — estourado, não
  // sai token MCP nem token de membro de consolo.
  let bootstrapToken: string | null = null;
  if (options.mcpBootstrap) {
    const issued = await issueMcpToken(
      db,
      couple.id,
      person,
      'bootstrap-mcp',
      ['leitura', 'escrita'],
      MCP_TOKEN_DEFAULT_VALIDITY_DAYS,
    );
    if (!issued) return { status: 409, kind: 'conflict' };
    bootstrapToken = issued.token;
  }
  const token = newToken();
  // B5: INSERT simples, sem ON CONFLICT(couple_id, person) — cada join
  // gera um token próprio e os tokens antigos da mesma pessoa continuam
  // válidos (vários aparelhos com a mesma person). Depende da migração
  // 0002, que remove o UNIQUE(couple_id, person). PENDENTE DE DEPLOY.
  await db
    .prepare(
      'INSERT INTO couple_members (id, couple_id, person, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(crypto.randomUUID(), couple.id, person, await sha256Hex(token), now, now + TOKEN_TTL_MS)
    .run();
  await db.prepare('DELETE FROM join_attempts WHERE code = ?').bind(attemptKey).run();
  const data: Record<string, unknown> = { coupleId: couple.id, memberToken: token };
  if (bootstrapToken !== null) data['mcpToken'] = bootstrapToken;
  return { status: 200, kind: 'ok', data };
}

async function handleCoupleJoin(db: D1Database, req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { code?: unknown; person?: unknown };
  const result = await joinCoupleCore(
    db,
    body.code,
    body.person,
    req.headers.get('CF-Connecting-IP') ?? 'unknown',
  );
  if (result.kind === 'invalid') return json({ error: 'código ou person inválido' }, 400);
  if (result.kind === 'rate_limited') {
    return json({ error: 'muitas tentativas, tente mais tarde' }, 429);
  }
  if (result.kind === 'not_found') return json({ error: 'central não encontrada' }, 404);
  if (result.kind !== 'ok' || !result.data) {
    return json({ error: 'central não encontrada' }, 404);
  }
  const { coupleId, memberToken } = result.data;
  return json({ coupleId, memberToken });
}

/**
 * Núcleo de gerar código novo (REST e MCP compartilham): novo código de
 * 8 caracteres para a central, invalida o anterior (REQ-SEC-07).
 */
async function regenerateCodeCore(db: D1Database, coupleId: string): Promise<CoreResult> {
  // Limite de 10/hora por central no núcleo, compartilhado entre REST
  // e central_codigo_novo (mesma chave/contador): nenhum transporte
  // vira desvio do limite do outro. No REST é bugfix de segurança
  // declarado na spec (REQ-MCP-32): antes regenerar era ilimitado e a
  // cadeia código-novo → entrar como outra pessoa não tinha teto.
  if (
    !(await checkRateLimit(
      db,
      `mcp-code|${coupleId}`,
      MCP_CODE_LIMIT_PER_HOUR,
      MCP_LIMIT_WINDOW_MS,
    ))
  ) {
    return { status: 429, kind: 'rate_limited' };
  }
  const now = Date.now();
  let code = generateInviteCode();
  let updated = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await db
        .prepare('UPDATE couples SET code = ?, code_expires_at = ? WHERE id = ?')
        .bind(code, now + INVITE_CODE_TTL_MS, coupleId)
        .run();
      updated = true;
      break;
    } catch {
      code = generateInviteCode(); // colisão com outra central: tenta outro
    }
  }
  if (!updated) return { status: 500, kind: 'error' };
  return { status: 200, kind: 'ok', data: { code, codeExpiresAt: now + INVITE_CODE_TTL_MS } };
}

/**
 * POST /api/couple/regenerate-code — sem ele, o casal travaria quando o
 * código expirasse (7 dias) sem ter como entrar de novo. Exige token
 * válido (o `fetch` já autenticou antes de chegar aqui).
 */
async function handleRegenerateCode(db: D1Database, coupleId: string): Promise<Response> {
  const result = await regenerateCodeCore(db, coupleId);
  if (result.kind === 'rate_limited') {
    return json({ error: 'muitas tentativas, tente mais tarde' }, 429);
  }
  if (result.kind !== 'ok' || !result.data) {
    return json({ error: 'não consegui gerar o código, tente de novo' }, 500);
  }
  return json({ code: result.data['code'] });
}

/** Telemetria do cliente: no máximo 20 eventos por lote, 16 KB. */
const MAX_TELEMETRY_EVENTS = 20;
const MAX_TELEMETRY_BYTES = 16 * 1024;
const TELEMETRY_LIMIT_PER_HOUR = 120;

async function handleTelemetry(
  db: D1Database,
  req: Request,
  ctx: RequestContext,
): Promise<Response> {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (!(await checkRateLimit(db, `telemetry|${ip}`, TELEMETRY_LIMIT_PER_HOUR, 60 * 60 * 1000))) {
    return json({ error: 'muitas tentativas, tente mais tarde' }, 429);
  }
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > MAX_TELEMETRY_BYTES) {
    return json({ error: 'estado muito grande' }, 413);
  }
  let body: { events?: unknown } | null = null;
  try {
    body = JSON.parse(raw) as { events?: unknown };
  } catch {
    body = null;
  }
  if (!body || !Array.isArray(body.events) || body.events.length > MAX_TELEMETRY_EVENTS) {
    return json({ error: 'estado inválido' }, 400);
  }
  let accepted = 0;
  for (const entry of body.events) {
    const event = sanitizeClientEvent(entry);
    if (!event) continue;
    accepted += 1;
    // Log estruturado do evento do cliente (allowlist em
    // observability.ts; mensagem já truncada e sem dado do usuário).
    console.warn(
      JSON.stringify({
        level: 'warn',
        ts: new Date().toISOString(),
        event: 'client_event',
        type: event.type,
        message: event.message,
        correlationId: event.correlationId ?? ctx.correlationId,
        clientAt: event.at,
      }),
    );
  }
  ctx.clientEvents = accepted;
  return json({ ok: true, accepted });
}

async function handleHealth(env: Env, ctx: RequestContext): Promise<Response> {
  const version = env.CF_VERSION_METADATA?.id ?? 'dev';
  try {
    await measure(ctx, 'd1', Date.now, async () => {
      await env.DB.prepare('SELECT 1 AS ok').first();
    });
    return json({ ok: true, d1: 'ok', version });
  } catch {
    return json({ ok: false, d1: 'error', version }, 503);
  }
}

/** ETag da versão de sync da central: `"v<n>"` (fase
 * performance/quota). Não é cache HTTP compartilhado — toda resposta
 * de sync vai com `Cache-Control: no-store`; o ETag é só o carimbo
 * que o cliente devolve em `If-None-Match` no próximo pull. */
function syncEtag(version: number): string {
  return `"v${version}"`;
}

/** Versão pedida em `If-None-Match`, ou null (ausente/malformado =
 * cliente antigo → pull completo, nunca erro). */
function requestedSyncVersion(req: Request): number | null {
  const header = req.headers.get('If-None-Match');
  if (!header) return null;
  // Aceita também a forma fraca W/"v<n>": a borda Cloudflare
  // enfraquece o ETag ao comprimir, e o cliente devolve como recebeu.
  const match = /^(?:W\/)?"?v(\d+)"?$/.exec(header.trim());
  return match ? Number(match[1]) : null;
}

/**
 * Limpeza oportunista de contador de rate limit vencido (fase
 * performance/quota): `join_attempts` acumula uma linha por chave
 * (IP/central) para sempre. Contador com janela vencida há mais de
 * 2 h (a maior janela é 1 h) já é tratado como janela nova pelo
 * upsert atômico — apagar não muda decisão nenhuma e não toca dado
 * de casal. Oportunista na criação de central (raro) e limitado a
 * 100 linhas por vez, usando o índice de window_start (0006).
 * Falha de limpeza não bloqueia a criação. Centrais descartáveis
 * NÃO são apagadas automaticamente: não dá para distinguir uma
 * central real vazia de uma de teste — critério conservador e
 * decisão manual documentados em OBSERVABILITY.md.
 */
async function cleanupStaleRateLimitRows(db: D1Database): Promise<void> {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  try {
    await db
      .prepare(
        'DELETE FROM join_attempts WHERE code IN (' +
          'SELECT code FROM join_attempts WHERE window_start < ? LIMIT 100)',
      )
      .bind(cutoff)
      .run();
  } catch {
    // Limpeza é oportunista: falhar aqui não bloqueia a criação.
  }
}

/** Hoje no fuso do casal (dias do casamento e prazos do resumo MCP). */
function todaySaoPaulo(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * POST /mcp (REQ-MCP-30/31): Origin presente fora da allowlist é 403
 * antes de qualquer leitura de corpo ou D1; sem Origin processa
 * (cliente MCP não é browser). OPTIONS de origem permitida é preflight
 * com CORS espelhado; GET/DELETE (e qualquer outro método) é 405.
 */
async function handleMcpRoute(
  req: Request,
  env: Env,
  ctx: RequestContext,
): Promise<Response> {
  const origin = req.headers.get('Origin');
  if (origin !== null && !isMcpOriginAllowed(origin)) {
    ctx.mcpMethod = 'other';
    ctx.mcpTool = 'none';
    ctx.mcpOutcome = 'protocol_error';
    ctx.authKind = 'none';
    const res = json(
      { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'origem não permitida' } },
      403,
    );
    const headers = new Headers(res.headers);
    headers.set('Cache-Control', 'no-store');
    return new Response(res.body, { status: res.status, headers });
  }
  const cors = mcpCorsHeaders(req);
  const withMcpCors = (res: Response): Response => {
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    // Toda resposta do /mcp é no-store (inclusive OPTIONS/405/202):
    // corpo pode carregar token, código ou dado do casal.
    headers.set('Cache-Control', 'no-store');
    return new Response(res.body, { status: res.status, headers });
  };
  if (req.method === 'OPTIONS') {
    return withMcpCors(new Response(null, { status: 204 }));
  }
  if (req.method !== 'POST') {
    ctx.mcpMethod = 'other';
    ctx.mcpTool = 'none';
    ctx.mcpOutcome = 'protocol_error';
    ctx.authKind = 'none';
    const res = json(
      { jsonrpc: '2.0', id: null, error: { code: -32601, message: 'método não permitido' } },
      405,
    );
    const headers = new Headers(res.headers);
    headers.set('Allow', 'POST, OPTIONS');
    return withMcpCors(new Response(res.body, { status: res.status, headers }));
  }
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  const result = await handleMcpRequest(
    req,
    {
      dispatch: (name, args, callCtx) =>
        dispatchTool(
          {
            createCouple: (person, callIp) =>
              createCoupleCore(env.DB, person, callIp, { mcpBootstrap: true }),
            joinCouple: (code, person, callIp) =>
              joinCoupleCore(env.DB, code, person, callIp, { mcpBootstrap: true }),
            regenerateCode: (coupleId) => regenerateCodeCore(env.DB, coupleId),
            authMember: (token, callIp) => authMember(env.DB, token, callIp),
            authMcpToken: (token) => authMcpToken(env.DB, token),
            readState: (coupleId) => readState(env.DB, coupleId),
            mergeStates,
            writeStateDiff: (coupleId, before, after) =>
              writeStateDiff(env.DB, coupleId, before, after),
            sanitize: (collection, item) =>
              SANITIZERS[collection](item) as SyncItem | null,
            checkRateLimit: (key, maxAttempts, windowMs) =>
              checkRateLimit(env.DB, key, maxAttempts, windowMs),
            now: () => Date.now(),
            newId: () => crypto.randomUUID(),
            today: todaySaoPaulo,
          },
          name,
          args,
          callCtx,
        ),
      checkProtocolRateLimit: (callIp) =>
        checkRateLimit(
          env.DB,
          `mcp-protocol|${callIp}`,
          MCP_PROTOCOL_LIMIT_PER_HOUR,
          MCP_LIMIT_WINDOW_MS,
        ),
    },
    {
      authorization: req.headers.get('Authorization'),
      apiKeyHeaders: [req.headers.get('x-api-key'), req.headers.get('api-key')],
      ip,
    },
  );
  ctx.mcpMethod = result.mcpMethod;
  ctx.mcpTool = result.mcpTool;
  ctx.mcpOutcome = result.outcome;
  ctx.authKind = result.authKind;
  return withMcpCors(result.response);
}

async function route(req: Request, env: Env, ctx: RequestContext): Promise<Response> {
  const url = new URL(req.url);
  if (url.pathname === '/mcp') {
    return handleMcpRoute(req, env, ctx);
  }
  if (req.method === 'OPTIONS') {
    return withCors(new Response(null, { status: 204 }), req);
  }
  if (url.pathname === '/api/health' && req.method === 'GET') {
    return withCors(await handleHealth(env, ctx), req);
  }
  if (url.pathname === '/api/couple' && req.method === 'POST') {
    return withCors(await handleCoupleCreate(env.DB, req), req);
  }
  if (url.pathname === '/api/couple/join' && req.method === 'POST') {
    return withCors(await handleCoupleJoin(env.DB, req), req);
  }
  // A partir daqui, tudo exige token de membro válido — antes de
  // tocar o D1. Token MCP recebe o mesmo 401 genérico em qualquer
  // rota REST, inclusive gestão de token (REQ-HARD-14c/e): o funil
  // só conhece token de membro.
  const member = await measure(ctx, 'auth', Date.now, () =>
    authMemberFromRequest(env.DB, req),
  );
  if (!member) return withCors(json({ error: 'não autorizado' }, 401), req);
  const coupleId = member.coupleId;

  if (url.pathname === '/api/mcp-tokens' && req.method === 'POST') {
    return withCors(await handleMcpTokenCreate(env.DB, req, member), req);
  }
  if (url.pathname === '/api/mcp-tokens' && req.method === 'GET') {
    return withCors(await handleMcpTokenList(env.DB, member), req);
  }
  const mcpTokenId = /^\/api\/mcp-tokens\/([^/]+)$/.exec(url.pathname)?.[1];
  if (mcpTokenId !== undefined && req.method === 'DELETE') {
    let id = mcpTokenId;
    try {
      id = decodeURIComponent(mcpTokenId);
    } catch {
      // Id malformado cai no 404 genérico do handler.
    }
    return withCors(await handleMcpTokenRevoke(env.DB, member, id), req);
  }

  if (url.pathname === '/api/couple/regenerate-code' && req.method === 'POST') {
    return withCors(await handleRegenerateCode(env.DB, coupleId), req);
  }
  if (url.pathname === '/api/telemetry' && req.method === 'POST') {
    return withCors(await handleTelemetry(env.DB, req, ctx), req);
  }
  if (url.pathname === '/api/sync' && req.method === 'GET') {
    // Pull condicional (fase performance/quota): cliente que já tem a
    // versão atual recebe 304 sem readState — custo é só a auth
    // (2 lookups indexados, que já trouxeram a versão). Sem header
    // ou com versão velha/malformada: pull completo, como antes.
    const versionBefore = member.syncVersion;
    if (requestedSyncVersion(req) === versionBefore) {
      ctx.counts = { titles: 0, roles: 0, deleted: 0, payloadBytes: 0 };
      return withCors(
        new Response(null, {
          status: 304,
          headers: { ETag: syncEtag(versionBefore), 'Cache-Control': 'no-store' },
        }),
        req,
      );
    }
    const state = await measure(ctx, 'd1_read', Date.now, () => readState(env.DB, coupleId));
    ctx.counts = {
      titles: state.titles.length,
      roles: state.roles.length,
      deleted: state.deleted.length,
      payloadBytes: 0,
    };
    // GET também respeita o teto (auto-cura): D1 legado acima de 1000
    // tombstones responde só os mais recentes; a poda definitiva das
    // linhas acontece no próximo PUT, pelo merge + writeStateDiff.
    // O ETag é a versão de ANTES da leitura: se o outro aparelho
    // escrever durante o readState, o estado pode vir mais novo que
    // a versão — próximo pull completo uma vez, nunca dado perdido.
    return withCors(
      json({ ...state, deleted: capTombstones(state.deleted) }, 200, {
        ETag: syncEtag(versionBefore),
        'Cache-Control': 'no-store',
      }),
      req,
    );
  }
  if (url.pathname === '/api/sync' && req.method === 'PUT') {
    // T24 (REQ-SEC-06): 413 se o corpo passa de 256 KB — checa o
    // Content-Length quando presente E o tamanho do corpo lido
    // (o header pode mentir).
    const contentLength = Number(req.headers.get('Content-Length') ?? '0');
    const raw = await req.text();
    const payloadBytes = new TextEncoder().encode(raw).length;
    if (
      (contentLength > 0 && contentLength > MAX_SYNC_BODY_BYTES) ||
      payloadBytes > MAX_SYNC_BODY_BYTES
    ) {
      return withCors(json({ error: 'estado muito grande' }, 413), req);
    }
    let incoming: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = JSON.parse(raw);
      incoming =
        parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
    } catch {
      incoming = null;
    }
    if (!incoming) {
      return withCors(json({ error: 'estado inválido' }, 400), req);
    }
    // Coleção presente mas não-lista é erro de forma (400). Coleção
    // AUSENTE é "sem opinião" (F3): cliente antigo, que não conhece os
    // módulos novos, nunca apaga o que o outro aparelho criou neles.
    for (const key of [...COLLECTION_KEYS, 'deleted'] as const) {
      if (incoming[key] !== undefined && !Array.isArray(incoming[key])) {
        return withCors(json({ error: 'estado inválido' }, 400), req);
      }
    }
    const present = (key: string): unknown[] | undefined =>
      Array.isArray(incoming[key]) ? (incoming[key] as unknown[]) : undefined;
    ctx.counts = {
      titles: present('titles')?.length ?? 0,
      roles: present('roles')?.length ?? 0,
      deleted: present('deleted')?.length ?? 0,
      payloadBytes,
    };
    // Tetos por coleção (413). Wedding é singleton: extras inválidos
    // são descartados na sanitização, sem 413. `deleted` também não dá
    // 413: tombstone acima do teto é podado no merge (auto-cura),
    // senão uma central com >1000 tombstones travava o sync para
    // sempre. O teto de corpo (256 KB) continua valendo para todos.
    for (const key of COLLECTION_KEYS) {
      const list = present(key);
      if (list && key !== 'wedding' && list.length > (COLLECTION_LIMITS[key] ?? 0)) {
        return withCors(json({ error: 'estado muito grande' }, 413), req);
      }
    }
    const remote = await measure(ctx, 'd1_read', Date.now, () => readState(env.DB, coupleId));
    // Sanitização por coleção (allowlist/tipos/enums/tetos): item
    // inválido é descartado, nunca 400/500 — um item envenenado não
    // trava o sync do resto. Ausente → preserva o remoto.
    const clean = emptySyncState();
    for (const key of COLLECTION_KEYS) {
      const list = present(key);
      clean[key] =
        list === undefined
          ? remote[key]
          : (list
              .map((item) => SANITIZERS[key](item))
              .filter((item) => item !== null) as SyncItem[]);
    }
    const deletedList = present('deleted');
    clean.deleted =
      deletedList === undefined
        ? remote.deleted
        : (deletedList
            .map((d) => sanitizeDeleted(d))
            .filter((d) => d !== null) as Tombstone[]);
    const mergeStart = Date.now();
    const merged = mergeStates(clean, remote);
    ctx.stagesMs['merge'] = Math.round((Date.now() - mergeStart) * 10) / 10;
    const wrote = await measure(ctx, 'd1_write', Date.now, () =>
      writeStateDiff(env.DB, coupleId, remote, merged),
    );
    // ETag do PUT (fase performance/quota): é o que permite ao front
    // não repuxar o que ele mesmo escreveu. Regra anti-corrida: só
    // devolve versão nova (antes+1) se este push escreveu E ninguém
    // mais escreveu no meio (versão relida é exatamente antes+1).
    // Sem escrita, devolve a versão de antes (o estado devolvido é o
    // dela). Com escrita concorrente no meio, devolve a versão velha
    // de propósito: o próximo pull vem completo e traz o que faltou
    // — nunca 304 escondendo escrita do outro aparelho.
    let responseVersion = member.syncVersion;
    if (wrote) {
      const current = await env.DB.prepare(
        'SELECT sync_version AS syncVersion FROM couples WHERE id = ?',
      )
        .bind(coupleId)
        .first<{ syncVersion: number }>();
      if (current && current.syncVersion === member.syncVersion + 1) {
        responseVersion = current.syncVersion;
      }
    }
    return withCors(
      json(merged, 200, { ETag: syncEtag(responseVersion), 'Cache-Control': 'no-store' }),
      req,
    );
  }
  return withCors(json({ error: 'não encontrado' }, 404), req);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const ctx = newRequestContext(
      correlationIdFrom(req.headers.get('X-Correlation-Id') ?? url.searchParams.get('cid'), () =>
        crypto.randomUUID(),
      ),
      routeLabel(url.pathname),
      req.method,
      Date.now(),
    );
    let res: Response;
    try {
      res = await route(req, env, ctx);
    } catch {
      res = withCors(json({ error: 'erro interno' }, 500), req);
    }
    const finishedAt = Date.now();
    // Log estruturado (Workers Logs) + métrica (Analytics Engine).
    // Observability nunca quebra a request: falha aqui é engolida.
    try {
      const event = buildLogEvent(ctx, res.status, finishedAt);
      const line = JSON.stringify(event);
      if (event.level === 'error') console.error(line);
      else if (event.level === 'warn') console.warn(line);
      else console.log(line);
    } catch {
      // sem log, sem drama
    }
    try {
      env.METRICS?.writeDataPoint(buildMetricDataPoint(ctx, res.status, finishedAt));
    } catch {
      // sem métrica, sem drama
    }
    const headers = new Headers(res.headers);
    headers.set('X-Correlation-Id', ctx.correlationId);
    return new Response(res.body, { status: res.status, headers });
  },
};
