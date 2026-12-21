// Worker local de teste (fase Test as Code): o Worker REAL
// (worker/src/index.ts, mesmo código que vai para a Cloudflare)
// servido em processo Node numa porta efêmera de localhost, com um D1
// falso sobre node:sqlite aplicando as migrações reais
// (worker/migrations/*.sql, em ordem) num banco em memória novo a
// cada start.
//
// Por que não wrangler dev: wrangler não é dependência da raiz, baixa
// binário e sobe workerd — pesado e fora do gate local. Aqui o que
// roda é o fetch handler real + SQL real (SQLite dos dois lados);
// o que NÃO é provado localmente é a borda Cloudflare (headers de
// borda, Browser Integrity Check, limites de CPU/batch do plano) —
// isso segue provado pelo contrato contra o Worker live e pelo smoke
// pós-deploy (ver TESTING.md).
//
// Determinismo: banco vazio a cada start, porta efêmera, e o IP do
// cliente vem do header x-test-client-ip (só este harness honra; em
// produção quem define CF-Connecting-IP é a borda) para os rate
// limits por IP não vazarem de um cenário para outro.
import { createServer, type Server } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../../worker/src/index.ts';

const MIGRATIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../worker/migrations',
);

type SqlValue = string | number | null;

interface D1Statement {
  bind(...args: unknown[]): D1Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

function toSqlValue(value: unknown): SqlValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  throw new Error(`valor não ligável no D1 falso: ${typeof value}`);
}

/** D1 falso mínimo: prepare/bind/first/all/run/batch sobre SQLite. */
export function createFakeD1(): {
  db: DatabaseSync;
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<unknown[]>;
} {
  const db = new DatabaseSync(':memory:');
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }

  function prepare(sql: string): D1Statement {
    let bound: SqlValue[] = [];
    const statement: D1Statement = {
      bind(...args: unknown[]) {
        bound = args.map(toSqlValue);
        return statement;
      },
      async first<T>() {
        const row = db.prepare(sql).get(...bound) as Record<string, unknown> | undefined;
        return row ? ({ ...row } as T) : null;
      },
      async all<T>() {
        const rows = db.prepare(sql).all(...bound) as Array<Record<string, unknown>>;
        return { results: rows.map((row) => ({ ...row }) as T) };
      },
      async run() {
        // INSERT ... RETURNING precisa ser consumido para executar no
        // node:sqlite; o resto vai pelo run() comum. O retorno espelha
        // o do D1 ({ meta: { changes } }) — issueMcpToken decide o
        // teto de tokens por meta.changes.
        if (/\breturning\b/i.test(sql)) {
          const rows = db.prepare(sql).all(...bound);
          return { success: true, meta: { changes: rows.length } };
        }
        const result = db.prepare(sql).run(...bound);
        return { success: true, meta: { changes: Number(result.changes) } };
      },
    };
    return statement;
  }

  async function batch(statements: D1Statement[]): Promise<unknown[]> {
    // D1 batch é transacional: tudo ou nada.
    db.exec('BEGIN');
    try {
      const results: unknown[] = [];
      for (const statement of statements) results.push(await statement.run());
      db.exec('COMMIT');
      return results;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  return { db, prepare, batch };
}

export interface LocalWorker {
  /** Base URL http://127.0.0.1:<porta efêmera> */
  url: string;
  /** Banco por trás do D1 falso (inspeção em teste, se precisar). */
  db: DatabaseSync;
  close(): Promise<void>;
}

// O Worker loga um JSON estruturado por request (Workers Logs em
// produção). No teste isso é ruído: suprime só durante o fetch, e só
// linhas JSON com correlationId — log de verdade do teste passa.
let suppressDepth = 0;
const originalLog = console.log;
const originalWarn = console.warn;
const originalError = console.error;
function isWorkerLogLine(args: unknown[]): boolean {
  return (
    args.length === 1 &&
    typeof args[0] === 'string' &&
    args[0].startsWith('{') &&
    args[0].includes('"correlationId"')
  );
}
function installLogFilter(): void {
  if (suppressDepth++ > 0) return;
  console.log = (...args: unknown[]) => {
    if (!isWorkerLogLine(args)) originalLog(...args);
  };
  console.warn = (...args: unknown[]) => {
    if (!isWorkerLogLine(args)) originalWarn(...args);
  };
  console.error = (...args: unknown[]) => {
    if (!isWorkerLogLine(args)) originalError(...args);
  };
}
function uninstallLogFilter(): void {
  if (--suppressDepth > 0) return;
  console.log = originalLog;
  console.warn = originalWarn;
  console.error = originalError;
}

/** Sobe o Worker real com banco novo. Feche com close() (ou unref). */
export async function startLocalWorker(): Promise<LocalWorker> {
  const d1 = createFakeD1();
  const server: Server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = Buffer.concat(chunks);
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (typeof value === 'string') headers.set(name, value);
      }
      // IP do cliente: header de teste ou o endereço real da conexão.
      headers.set(
        'CF-Connecting-IP',
        headers.get('x-test-client-ip') ?? req.socket.remoteAddress ?? '127.0.0.1',
      );
      headers.delete('x-test-client-ip');
      const request = new Request(`http://127.0.0.1${req.url ?? '/'}`, {
        method: req.method,
        headers,
        body: body.length > 0 && req.method !== 'GET' && req.method !== 'HEAD' ? body : undefined,
      });
      installLogFilter();
      try {
        const response = await worker.fetch(request, { DB: d1 });
        const responseBody = Buffer.from(await response.arrayBuffer());
        res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
        res.end(responseBody);
      } finally {
        uninstallLogFilter();
      }
    })().catch((err: unknown) => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `harness local: ${String(err)}` }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('porta local não resolvida');
  // Não segurar o processo (runner BDD não tem teardown): quem precisa
  // de fechamento explícito chama close().
  server.unref();
  return {
    url: `http://127.0.0.1:${address.port}`,
    db: d1.db,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
