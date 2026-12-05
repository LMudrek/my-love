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
 * O código de convite (6 caracteres) só serve para ENTRAR na central.
 * Depois disso, quem manda é o token do membro.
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
interface Env {
  DB: D1Database;
}

const INVITE_CHARSET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_JOIN_FAILURES = 10;
const JOIN_WINDOW_MS = 10 * 60 * 1000;

type Person = 'leonardo' | 'julia';

interface SyncItem {
  id: string;
  updatedAt?: number;
  createdAt: number;
  wantedBy?: string[];
  wantedAt?: Record<string, number>;
  ratingLeonardo?: number;
  ratingJulia?: number;
  [key: string]: unknown;
}
interface SyncState {
  titles: SyncItem[];
  roles: SyncItem[];
  deleted: { id: string; kind: 'title' | 'role'; deletedAt: number }[];
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  };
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

function generateInviteCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => INVITE_CHARSET[b % INVITE_CHARSET.length]).join('');
}

function stamp(item: SyncItem): number {
  return item.updatedAt ?? item.createdAt;
}

/** Merge por id, respeitando tombstones — e por campo (B6), espelho de
 *  sync-logic.ts no front. Ver o comentário lá para as regras; resumo:
 *  escalares last-write-wins, `wantedBy` por pessoa via `wantedAt`,
 *  notas por pessoa preservadas, ordem local mantida (B11). */
function mergeStates(local: SyncState, remote: SyncState): SyncState {
  const deletedById = new Map<string, number>();
  for (const d of [...local.deleted, ...remote.deleted]) {
    deletedById.set(d.id, Math.max(deletedById.get(d.id) ?? 0, d.deletedAt));
  }
  const mergeItems = (a: SyncItem[], b: SyncItem[]): SyncItem[] => {
    const byId = new Map<string, SyncItem>();
    for (const item of [...a, ...b]) {
      const tomb = deletedById.get(item.id);
      if (tomb !== undefined && tomb >= stamp(item)) continue;
      const prev = byId.get(item.id);
      byId.set(item.id, prev ? mergeItemFields(prev, item) : item);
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
  const titles = mergeItems(local.titles, remote.titles);
  const roles = mergeItems(local.roles, remote.roles);
  const kept = new Set([...titles.map((t) => t.id), ...roles.map((r) => r.id)]);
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

function mergeItemFields(a: SyncItem, b: SyncItem): SyncItem {
  const aStamp = stamp(a);
  const bStamp = stamp(b);
  const newer = bStamp >= aStamp ? b : a;
  const older = newer === b ? a : b;
  const merged: SyncItem = { ...older };
  for (const [key, value] of Object.entries(newer)) {
    if (value !== undefined) merged[key] = value;
  }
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
  merged.updatedAt = Math.max(aStamp, bStamp);
  merged.createdAt = Math.min(a.createdAt, b.createdAt);
  return merged;
}

async function readState(db: D1Database, coupleId: string): Promise<SyncState> {
  const [titleRows, roleRows, deletedRows] = await Promise.all([
    db.prepare('SELECT data FROM titles WHERE couple_id = ?').bind(coupleId).all<{ data: string }>(),
    db.prepare('SELECT data FROM roles WHERE couple_id = ?').bind(coupleId).all<{ data: string }>(),
    db
      .prepare('SELECT id, kind, deleted_at AS deletedAt FROM deleted WHERE couple_id = ?')
      .bind(coupleId)
      .all<{ id: string; kind: 'title' | 'role'; deletedAt: number }>(),
  ]);
  return {
    titles: titleRows.results.map((r) => JSON.parse(r.data) as SyncItem),
    roles: roleRows.results.map((r) => JSON.parse(r.data) as SyncItem),
    deleted: deletedRows.results,
  };
}

async function writeState(db: D1Database, coupleId: string, state: SyncState): Promise<void> {
  const stmts: D1Prepared[] = [];
  // B8: tombstones/deletes PRIMEIRO. Cada db.batch() é atômico (a doc
  // oficial da Cloudflare garante: falha num statement aborta/rollback
  // a sequência inteira), mas o estado é escrito em lotes de 50 — entre
  // lotes não há atomicidade. Com os deletes primeiro, uma falha parcial
  // só pode perder edições (o front mantém pushPending e tenta de novo),
  // nunca ressuscitar um item apagado.
  for (const d of state.deleted) {
    stmts.push(
      db
        .prepare(
          'INSERT INTO deleted (id, couple_id, kind, deleted_at) VALUES (?, ?, ?, ?) ' +
            'ON CONFLICT(id, couple_id, kind) DO UPDATE SET deleted_at = excluded.deleted_at',
        )
        .bind(d.id, coupleId, d.kind, d.deletedAt),
    );
    const table = d.kind === 'title' ? 'titles' : 'roles';
    stmts.push(db.prepare(`DELETE FROM ${table} WHERE id = ? AND couple_id = ?`).bind(d.id, coupleId));
  }
  for (const t of state.titles) {
    stmts.push(
      db
        .prepare(
          'INSERT INTO titles (id, couple_id, data, updated_at) VALUES (?, ?, ?, ?) ' +
            'ON CONFLICT(id, couple_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
        )
        .bind(t.id, coupleId, JSON.stringify(t), stamp(t)),
    );
  }
  for (const r of state.roles) {
    stmts.push(
      db
        .prepare(
          'INSERT INTO roles (id, couple_id, data, updated_at) VALUES (?, ?, ?, ?) ' +
            'ON CONFLICT(id, couple_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
        )
        .bind(r.id, coupleId, JSON.stringify(r), stamp(r)),
    );
  }
  // Em lotes de 50 (limite de queries por invocação no plano grátis).
  for (let i = 0; i < stmts.length; i += 50) {
    await db.batch(stmts.slice(i, i + 50));
  }
}

/** Resolve o casal a partir do token. Null = sem acesso. */
async function authCouple(db: D1Database, req: Request): Promise<string | null> {
  const header = req.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  const hash = await sha256Hex(token);
  const row = await db
    .prepare('SELECT couple_id FROM couple_members WHERE token_hash = ?')
    .bind(hash)
    .first<{ couple_id: string }>();
  return row?.couple_id ?? null;
}

function isPerson(value: unknown): value is Person {
  return value === 'leonardo' || value === 'julia';
}

async function handleCoupleCreate(db: D1Database, req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { person?: unknown };
  if (!isPerson(body.person)) return json({ error: 'person inválido' }, 400);
  const coupleId = crypto.randomUUID();
  const now = Date.now();
  let code = generateInviteCode();
  let created = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await db
        .prepare('INSERT INTO couples (id, code, created_at) VALUES (?, ?, ?)')
        .bind(coupleId, code, now)
        .run();
      created = true;
      break;
    } catch {
      code = generateInviteCode(); // colisão de código: tenta outro
    }
  }
  if (!created) return json({ error: 'não consegui criar a central, tente de novo' }, 500);
  const token = newToken();
  await db
    .prepare(
      'INSERT INTO couple_members (id, couple_id, person, token_hash, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(crypto.randomUUID(), coupleId, body.person, await sha256Hex(token), now)
    .run();
  return json({ coupleId, code, memberToken: token }, 201);
}

async function handleCoupleJoin(db: D1Database, req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { code?: unknown; person?: unknown };
  const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
  if (!/^[A-Z2-9]{6}$/.test(code) || !isPerson(body.person)) {
    return json({ error: 'código ou person inválido' }, 400);
  }
  // Rate limit: 10 falhas por código E IP em 10 minutos. A chave inclui o IP
  // para um atacante não conseguir travar o código do casal errando de propósito.
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  const attemptKey = `${code}|${ip}`;
  const now = Date.now();
  const attempt = await db
    .prepare('SELECT failures, window_start AS windowStart FROM join_attempts WHERE code = ?')
    .bind(attemptKey)
    .first<{ failures: number; windowStart: number }>();
  if (attempt && attempt.failures >= MAX_JOIN_FAILURES && now - attempt.windowStart < JOIN_WINDOW_MS) {
    return json({ error: 'muitas tentativas, tente mais tarde' }, 429);
  }
  const fail = async () => {
    if (!attempt || now - attempt.windowStart >= JOIN_WINDOW_MS) {
      await db
        .prepare(
          'INSERT INTO join_attempts (code, failures, window_start) VALUES (?, 1, ?) ' +
            'ON CONFLICT(code) DO UPDATE SET failures = 1, window_start = excluded.window_start',
        )
        .bind(attemptKey, now)
        .run();
    } else {
      await db
        .prepare('UPDATE join_attempts SET failures = failures + 1 WHERE code = ?')
        .bind(attemptKey)
        .run();
    }
  };
  const couple = await db
    .prepare('SELECT id FROM couples WHERE code = ?')
    .bind(code)
    .first<{ id: string }>();
  if (!couple) {
    await fail();
    return json({ error: 'central não encontrada' }, 404);
  }
  const token = newToken();
  // B5: INSERT simples, sem ON CONFLICT(couple_id, person) — cada join
  // gera um token próprio e os tokens antigos da mesma pessoa continuam
  // válidos (vários aparelhos com a mesma person). Depende da migração
  // 0002, que remove o UNIQUE(couple_id, person). PENDENTE DE DEPLOY.
  await db
    .prepare(
      'INSERT INTO couple_members (id, couple_id, person, token_hash, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(crypto.randomUUID(), couple.id, body.person, await sha256Hex(token), now)
    .run();
  await db.prepare('DELETE FROM join_attempts WHERE code = ?').bind(attemptKey).run();
  return json({ coupleId: couple.id, memberToken: token });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') {
      return withCors(new Response(null, { status: 204 }), req);
    }
    try {
      if (url.pathname === '/api/health' && req.method === 'GET') {
        return withCors(json({ ok: true }), req);
      }
      if (url.pathname === '/api/couple' && req.method === 'POST') {
        return withCors(await handleCoupleCreate(env.DB, req), req);
      }
      if (url.pathname === '/api/couple/join' && req.method === 'POST') {
        return withCors(await handleCoupleJoin(env.DB, req), req);
      }
      // A partir daqui, tudo exige token válido — antes de tocar o D1.
      const coupleId = await authCouple(env.DB, req);
      if (!coupleId) return withCors(json({ error: 'não autorizado' }, 401), req);

      if (url.pathname === '/api/sync' && req.method === 'GET') {
        return withCors(json(await readState(env.DB, coupleId)), req);
      }
      if (url.pathname === '/api/sync' && req.method === 'PUT') {
        const incoming = (await req.json().catch(() => null)) as SyncState | null;
        const validItems = (xs: unknown): xs is SyncItem[] =>
          Array.isArray(xs) && xs.every((x) => x && typeof (x as SyncItem).id === 'string');
        const validDeleted = (xs: unknown): xs is SyncState['deleted'] =>
          Array.isArray(xs) &&
          xs.every(
            (d) =>
              d &&
              typeof (d as { id: string }).id === 'string' &&
              ((d as { kind: string }).kind === 'title' || (d as { kind: string }).kind === 'role'),
          );
        if (
          !incoming ||
          !validItems(incoming.titles) ||
          !validItems(incoming.roles) ||
          !validDeleted(incoming.deleted)
        ) {
          return withCors(json({ error: 'estado inválido' }, 400), req);
        }
        const remote = await readState(env.DB, coupleId);
        const merged = mergeStates(incoming, remote);
        await writeState(env.DB, coupleId, merged);
        return withCors(json(merged), req);
      }
      return withCors(json({ error: 'não encontrado' }, 404), req);
    } catch (err) {
      return withCors(json({ error: 'erro interno' }, 500), req);
    }
  },
};
