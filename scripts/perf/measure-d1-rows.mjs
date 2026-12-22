// Medição de custo D1 por operação (fase performance/quota).
//
// Worker REAL local + D1 falso sobre node:sqlite com as migrações
// reais, semeado com uma central "real" plausível e centrais
// descartáveis acumuladas (CI/contrato/E2E/sintético nunca apagam as
// deles — é esse acúmulo que encarece scan sem índice).
//
// Cada query executada é registrada. Linhas varridas são ESTIMADAS
// via EXPLAIN QUERY PLAN: SCAN de tabela/índice = linhas da tabela;
// SEARCH indexado = linhas devolvidas/afetadas (mínimo 1). Não é o
// contador da Cloudflare — é a mesma régua para comparar antes/depois
// (ver .specs/features/performance-quota/MEDICAO.md).
//
// Uso: node scripts/perf/measure-d1-rows.mjs [--json]
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../../worker/src/index.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIGRATIONS_DIR = path.join(ROOT, 'worker/migrations');

// Massa semeada (documentada no MEDICAO.md; mudar aqui muda a régua).
const REAL = { titles: 180, roles: 40, items: 260, deleted: 150 };
const DISPOSABLE_COUPLES = 800;
const DISPOSABLE = { titles: 2, items: 2, deleted: 12 };
const STALE_RATE_ROWS = 5000;

const db = new DatabaseSync(':memory:');
for (const file of readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()) {
  db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
}

const tableRows = () => {
  const counts = {};
  for (const table of [
    'couples',
    'couple_members',
    'titles',
    'roles',
    'items',
    'deleted',
    'join_attempts',
    'mcp_tokens',
  ]) {
    counts[table] = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  }
  return counts;
};

/** Linhas varridas estimadas de uma query pelo plano de execução. */
function estimateScanned(sql, bound, rowsReturned, changes, counts) {
  if (/^\s*SELECT 1\b/i.test(sql)) return 0;
  if (
    /^\s*INSERT INTO/i.test(sql) &&
    !/SELECT/i.test(sql.replace(/^\s*INSERT INTO \w+ \([^)]*\)/i, ''))
  ) {
    // INSERT puro (com ou sem ON CONFLICT): lê no máximo a linha do
    // conflito pelo índice/PK.
    return /ON CONFLICT/i.test(sql) ? 1 : 0;
  }
  let plan;
  try {
    plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...bound);
  } catch {
    return rowsReturned;
  }
  let scanned = 0;
  for (const step of plan) {
    const detail = String(step.detail);
    const scan = /^SCAN (\w+)/.exec(detail);
    const search = /^SEARCH (\w+)/.exec(detail);
    if (scan) scanned += counts[scan[1]] ?? rowsReturned;
    else if (search) scanned += Math.max(rowsReturned, changes, 1);
  }
  return scanned;
}

let recording = null;
function record(sql, bound, rowsReturned, changes) {
  if (!recording) return;
  recording.queries += 1;
  recording.rowsReturned += rowsReturned;
  recording.rowsWritten += changes;
  recording.rowsScanned += estimateScanned(sql, bound, rowsReturned, changes, recording.counts);
  recording.sql.push(sql.replace(/\s+/g, ' ').slice(0, 110));
  if (/^\s*SELECT/i.test(sql)) recording.selects += 1;
  else recording.writes += 1;
}

function toSqlValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  throw new Error(`valor não ligável: ${typeof value}`);
}

function prepare(sql) {
  let bound = [];
  const statement = {
    bind(...args) {
      bound = args.map(toSqlValue);
      return statement;
    },
    async first() {
      const row = db.prepare(sql).get(...bound);
      // INSERT/UPDATE ... RETURNING via first() também escreve
      // (upsert do rate limit): conta a linha devolvida como escrita.
      const written = /^\s*(INSERT|UPDATE|DELETE)/i.test(sql) && row ? 1 : 0;
      record(sql, bound, row ? 1 : 0, written);
      return row ? { ...row } : null;
    },
    async all() {
      const rows = db.prepare(sql).all(...bound);
      const written = /^\s*(INSERT|UPDATE|DELETE)/i.test(sql) ? rows.length : 0;
      record(sql, bound, rows.length, written);
      return { results: rows.map((row) => ({ ...row })) };
    },
    async run() {
      if (/\breturning\b/i.test(sql)) {
        const rows = db.prepare(sql).all(...bound);
        record(sql, bound, rows.length, rows.length);
        return { success: true, meta: { changes: rows.length } };
      }
      const result = db.prepare(sql).run(...bound);
      record(sql, bound, 0, Number(result.changes));
      return { success: true, meta: { changes: Number(result.changes) } };
    },
  };
  return statement;
}

const fakeD1 = {
  prepare,
  async batch(statements) {
    db.exec('BEGIN');
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      db.exec('COMMIT');
      return results;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },
};

// ---- Semeadura -------------------------------------------------------
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const NOW = Date.now();
const REAL_COUPLE = 'couple-real';
const REAL_TOKEN = 'token-real-medicao';
const MCP_TOKEN = `mcp_${'a'.repeat(43)}`;

function titleJson(id, i) {
  return JSON.stringify({
    id,
    title: `Título ${i}`,
    kind: 'filme',
    source: 'manual',
    wantedBy: ['leonardo'],
    status: 'quero',
    createdAt: NOW - 86400000 + i,
    updatedAt: NOW - 3600000 + i,
  });
}
function roleJson(id, i) {
  return JSON.stringify({
    id,
    title: `Rolê ${i}`,
    type: 'jantar',
    wantedBy: [],
    status: 'ideia',
    createdAt: NOW - 86400000 + i,
    updatedAt: NOW - 3600000 + i,
  });
}
function marketJson(id, i) {
  return JSON.stringify({
    id,
    title: `Item ${i}`,
    quantity: '',
    note: '',
    status: 'para-comprar',
    createdAt: NOW - 86400000 + i,
    updatedAt: NOW - 3600000 + i,
  });
}

async function seed() {
  const hasVersion = db
    .prepare("SELECT COUNT(*) AS n FROM pragma_table_info('couples') WHERE name = 'sync_version'")
    .get().n;
  const insertCouple = db.prepare(
    hasVersion
      ? 'INSERT INTO couples (id, code, created_at, code_expires_at, sync_version) VALUES (?, ?, ?, ?, 0)'
      : 'INSERT INTO couples (id, code, created_at, code_expires_at) VALUES (?, ?, ?, ?)',
  );
  const insertMember = db.prepare(
    'INSERT INTO couple_members (id, couple_id, person, token_hash, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const insertTitle = db.prepare(
    'INSERT INTO titles (id, couple_id, data, updated_at) VALUES (?, ?, ?, ?)',
  );
  const insertRole = db.prepare(
    'INSERT INTO roles (id, couple_id, data, updated_at) VALUES (?, ?, ?, ?)',
  );
  const insertItem = db.prepare(
    'INSERT INTO items (id, couple_id, area, data, updated_at) VALUES (?, ?, ?, ?, ?)',
  );
  const insertDeleted = db.prepare(
    'INSERT INTO deleted (id, couple_id, kind, deleted_at) VALUES (?, ?, ?, ?)',
  );
  db.exec('BEGIN');
  insertCouple.run(REAL_COUPLE, 'REALCODE', NOW - 86400000 * 30, NOW + 86400000);
  insertMember.run(
    'member-real',
    REAL_COUPLE,
    'leonardo',
    await sha256Hex(REAL_TOKEN),
    NOW - 86400000 * 30,
    NOW + 86400000 * 90,
    NOW - 3600000,
  );
  for (let i = 0; i < REAL.titles; i++) {
    insertTitle.run(`t-${i}`, REAL_COUPLE, titleJson(`t-${i}`, i), NOW - 3600000 + i);
  }
  for (let i = 0; i < REAL.roles; i++) {
    insertRole.run(`r-${i}`, REAL_COUPLE, roleJson(`r-${i}`, i), NOW - 3600000 + i);
  }
  for (let i = 0; i < REAL.items; i++) {
    insertItem.run(`m-${i}`, REAL_COUPLE, 'market', marketJson(`m-${i}`, i), NOW - 3600000 + i);
  }
  for (let i = 0; i < REAL.deleted; i++) {
    insertDeleted.run(`d-${i}`, REAL_COUPLE, 'title', NOW - 86400000 + i);
  }
  for (let c = 0; c < DISPOSABLE_COUPLES; c++) {
    const coupleId = `couple-desc-${c}`;
    insertCouple.run(coupleId, `DESC${String(c).padStart(4, '0')}`, NOW - 86400000, NOW - 1000);
    insertMember.run(
      `member-desc-${c}`,
      coupleId,
      'leonardo',
      `hash-desc-${c}`,
      NOW - 86400000,
      NOW + 86400000,
      NOW - 86400000,
    );
    for (let i = 0; i < DISPOSABLE.titles; i++) {
      insertTitle.run(`t-${i}`, coupleId, titleJson(`t-${i}`, i), NOW - 3600000);
    }
    for (let i = 0; i < DISPOSABLE.items; i++) {
      insertItem.run(`m-${i}`, coupleId, 'market', marketJson(`m-${i}`, i), NOW - 3600000);
    }
    for (let i = 0; i < DISPOSABLE.deleted; i++) {
      insertDeleted.run(`d-${i}`, coupleId, 'title', NOW - 86400000 + i);
    }
  }
  const insertAttempt = db.prepare(
    'INSERT INTO join_attempts (code, failures, window_start) VALUES (?, 1, ?)',
  );
  for (let i = 0; i < STALE_RATE_ROWS; i++) {
    insertAttempt.run(`create|10.0.${Math.floor(i / 250)}.${i % 250}`, NOW - 86400000);
  }
  db.prepare(
    'INSERT INTO mcp_tokens (id, couple_id, person, label, token_hash, scopes, created_at, expires_at, revoked_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)',
  ).run(
    'mcp-token-real',
    REAL_COUPLE,
    'leonardo',
    'medicao',
    await sha256Hex(MCP_TOKEN),
    'leitura,escrita',
    NOW - 86400000,
    NOW + 86400000 * 30,
    NOW - 3600000,
  );
  db.exec('COMMIT');
}

// ---- Chamadas medidas -------------------------------------------------
const originalLog = console.log;
const originalWarn = console.warn;
function silenceWorkerLogs() {
  const filter =
    (orig) =>
    (...args) => {
      if (!(
        args.length === 1 &&
        typeof args[0] === 'string' &&
        args[0].includes('"correlationId"')
      )) {
        orig(...args);
      }
    };
  console.log = filter(originalLog);
  console.warn = filter(originalWarn);
}
function restoreLogs() {
  console.log = originalLog;
  console.warn = originalWarn;
}

async function call(
  pathname,
  { method = 'GET', token, body, headers = {}, ip = '203.0.113.7' } = {},
) {
  const request = new Request(`http://127.0.0.1${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'CF-Connecting-IP': ip,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  silenceWorkerLogs();
  try {
    const response = await worker.fetch(request, { DB: fakeD1 });
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: response.status, headers: response.headers, json, bytes: text.length };
  } finally {
    restoreLogs();
  }
}

async function measure(name, fn) {
  recording = {
    queries: 0,
    selects: 0,
    writes: 0,
    rowsReturned: 0,
    rowsWritten: 0,
    rowsScanned: 0,
    counts: tableRows(),
    sql: [],
  };
  const result = await fn();
  const stats = { ...recording, counts: undefined };
  recording = null;
  return { name, status: result?.status ?? null, bytes: result?.bytes ?? null, ...stats, result };
}

function mcpCall(tool, args, token = MCP_TOKEN) {
  return call('/mcp', {
    method: 'POST',
    token,
    headers: { 'MCP-Protocol-Version': '2025-06-18' },
    body: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: tool, arguments: args },
    },
  });
}

await seed();
const seeded = tableRows();

// Aquecimento não medido: normaliza o estado semeado pela sanitização
// do PUT, para o "push sem mudança" ser de fato sem mudança.
const warmPull = await call('/api/sync', { token: REAL_TOKEN });
await call('/api/sync', { method: 'PUT', token: REAL_TOKEN, body: warmPull.json });

const results = [];
results.push(await measure('health', () => call('/api/health')));
const pull = await measure('pull completo', () => call('/api/sync', { token: REAL_TOKEN }));
results.push(pull);
const etag = pull.result.headers.get('etag');
results.push(
  await measure('pull condicional (If-None-Match)', () =>
    call('/api/sync', {
      token: REAL_TOKEN,
      headers: etag ? { 'If-None-Match': etag } : {},
    }),
  ),
);
const state = pull.result.json;
results.push(
  await measure('push sem mudança', () =>
    call('/api/sync', { method: 'PUT', token: REAL_TOKEN, body: state }),
  ),
);
const changedState = structuredClone(state);
changedState.titles = [
  {
    id: 't-novo-medicao',
    title: 'Novo',
    kind: 'filme',
    source: 'manual',
    wantedBy: ['leonardo'],
    status: 'quero',
    createdAt: NOW,
    updatedAt: NOW,
  },
  ...changedState.titles,
];
results.push(
  await measure('push 1 item novo', () =>
    call('/api/sync', { method: 'PUT', token: REAL_TOKEN, body: changedState }),
  ),
);
results.push(
  await measure('auth inválida (pull)', () => call('/api/sync', { token: 'token-errado' })),
);
const created = await measure('criar central (rate limit)', () =>
  call('/api/couple', { method: 'POST', body: { person: 'leonardo' }, ip: '203.0.113.8' }),
);
results.push(created);
results.push(
  await measure('join válido (rate limit)', () =>
    call('/api/couple/join', {
      method: 'POST',
      body: { code: created.result.json.code, person: 'julia' },
      ip: '203.0.113.9',
    }),
  ),
);
results.push(
  await measure('telemetria (lote 1 evento)', () =>
    call('/api/telemetry', {
      method: 'POST',
      token: REAL_TOKEN,
      body: { events: [{ type: 'sync_error', message: 'medicao', at: NOW }] },
    }),
  ),
);
results.push(
  await measure('MCP tools/list (sem auth)', () =>
    call('/mcp', {
      method: 'POST',
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    }),
  ),
);
results.push(await measure('MCP central_resumo', () => mcpCall('central_resumo', {})));
results.push(
  await measure('MCP colecao_listar titles (limite 5)', () =>
    mcpCall('colecao_listar', { collection: 'titles', limite: 5 }),
  ),
);
results.push(
  await measure('MCP item_adicionar market', () =>
    mcpCall('item_adicionar', {
      collection: 'market',
      campos: { title: 'Leite medição', status: 'para-comprar' },
    }),
  ),
);
results.push(
  await measure('sintético API (health+criar+join+push+pull)', async () => {
    await call('/api/health');
    const c = await call('/api/couple', {
      method: 'POST',
      body: { person: 'leonardo' },
      ip: '203.0.113.10',
    });
    const j = await call('/api/couple/join', {
      method: 'POST',
      body: { code: c.json.code, person: 'julia' },
      ip: '203.0.113.10',
    });
    const empty = {
      titles: [
        {
          id: 'synthetic-1',
          title: 'Sintético',
          kind: 'filme',
          source: 'manual',
          wantedBy: [],
          status: 'quero',
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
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
    await call('/api/sync', { method: 'PUT', token: c.json.memberToken, body: empty });
    const p = await call('/api/sync', { token: j.json.memberToken });
    return { status: p.status, bytes: p.bytes };
  }),
);

const summary = results.map(({ result: _result, sql, ...rest }) =>
  process.argv.includes('--queries') ? { ...rest, sql } : rest,
);
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ seeded, etag, results: summary }, null, 2));
} else {
  console.log('Massa semeada:', JSON.stringify(seeded));
  console.log(`ETag do pull: ${etag ?? '(sem ETag)'}`);
  console.table(
    summary.map((r) => ({
      operação: r.name,
      HTTP: r.status,
      queries: r.queries,
      'linhas varridas~': r.rowsScanned,
      'linhas devolvidas': r.rowsReturned,
      'linhas escritas': r.rowsWritten,
      bytes: r.bytes,
    })),
  );
}
