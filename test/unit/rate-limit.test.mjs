// Rate limit atômico (lote corretivo pré-merge do MCP, REQ-MCP-16):
// o contador roda contra SQLite de verdade (node:sqlite, mesmo motor
// do D1) com a interface mínima do D1, para provar que o upsert
// atômico + RETURNING decide certo numa rajada paralela — o
// read-then-write anterior perdia incrementos e zerava a janela.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  checkRateLimit,
  incrementRateLimitCounter,
} from '../../worker/src/rate-limit.ts';

function makeDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(
    'CREATE TABLE join_attempts (code TEXT PRIMARY KEY, failures INTEGER NOT NULL, window_start INTEGER NOT NULL)',
  );
  const executed = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => {
              executed.push(sql);
              return sqlite.prepare(sql).get(...args) ?? null;
            },
            run: async () => {
              executed.push(sql);
              return sqlite.prepare(sql).run(...args);
            },
          };
        },
      };
    },
  };
  const counter = (key) =>
    sqlite.prepare('SELECT failures, window_start AS windowStart FROM join_attempts WHERE code = ?').get(key);
  return { db, counter, executed };
}

describe('rate limit atômico (REQ-MCP-16)', () => {
  it('sequencial: cabe até o limite, estoura depois, janela nova recomeça', async () => {
    const { db, counter } = makeDb();
    const now = 1_000_000;
    for (let i = 0; i < 10; i++) {
      assert.equal(await checkRateLimit(db, 'create|ip', 10, 60_000, now), true, `tentativa ${i + 1}`);
    }
    assert.equal(await checkRateLimit(db, 'create|ip', 10, 60_000, now), false);
    assert.equal(counter('create|ip').failures, 10);
    // Janela vencida: recomeça em 1 com window_start novo.
    assert.equal(await checkRateLimit(db, 'create|ip', 10, 60_000, now + 60_000), true);
    assert.deepEqual(
      { ...counter('create|ip') },
      { failures: 1, windowStart: now + 60_000 },
    );
  });

  it('rajada paralela de creates além do limite: exatamente o limite passa, resto 429, contador íntegro', async () => {
    const { db, counter } = makeDb();
    const now = 2_000_000;
    const results = await Promise.all(
      Array.from({ length: 80 }, () => checkRateLimit(db, 'create|ip', 50, 3_600_000, now)),
    );
    assert.equal(results.filter(Boolean).length, 50);
    assert.equal(results.filter((r) => !r).length, 30);
    // Contador íntegro: contou a rajada inteira, não zerou nem perdeu
    // incremento (read-then-write deixava o contador perto de 1).
    assert.equal(counter('create|ip').failures, 80);
    assert.equal(counter('create|ip').windowStart, now);
  });

  it('rajada paralela de palpites de código: limite global decide e fail() não perde incremento', async () => {
    const { db, counter } = makeDb();
    const now = 3_000_000;
    // Limite global do join (30/10 min) numa rajada de 45 palpites.
    const global = await Promise.all(
      Array.from({ length: 45 }, () =>
        checkRateLimit(db, 'join-global|ip', 30, 600_000, now),
      ),
    );
    assert.equal(global.filter(Boolean).length, 30);
    assert.equal(global.filter((r) => !r).length, 15);
    // fail() por (código, IP): 40 falhas paralelas no mesmo código
    // contam 40, com retornos 1..40 sem repetição.
    const failures = await Promise.all(
      Array.from({ length: 40 }, () =>
        incrementRateLimitCounter(db, 'ABCD2345|ip', 600_000, now),
      ),
    );
    assert.deepEqual(
      [...failures].sort((a, b) => a - b),
      Array.from({ length: 40 }, (_, i) => i + 1),
    );
    assert.equal(counter('ABCD2345|ip').failures, 40);
  });

  it('fast-path: já estourou rejeita sem escrever (flood custa só leitura)', async () => {
    const { db, counter, executed } = makeDb();
    const now = 4_000_000;
    for (let i = 0; i < 5; i++) await checkRateLimit(db, 'k', 5, 60_000, now);
    const writesBefore = executed.filter((sql) => sql.startsWith('INSERT')).length;
    for (let i = 0; i < 20; i++) {
      assert.equal(await checkRateLimit(db, 'k', 5, 60_000, now), false);
    }
    assert.equal(executed.filter((sql) => sql.startsWith('INSERT')).length, writesBefore);
    assert.equal(counter('k').failures, 5);
  });

  it('janela vencida em rajada: um reseta, os outros contam na janela nova', async () => {
    const { db, counter } = makeDb();
    const start = 5_000_000;
    for (let i = 0; i < 10; i++) await checkRateLimit(db, 'k', 10, 60_000, start);
    const later = start + 61_000;
    const results = await Promise.all(
      Array.from({ length: 20 }, () => checkRateLimit(db, 'k', 10, 60_000, later)),
    );
    assert.equal(results.filter(Boolean).length, 10);
    assert.equal(counter('k').failures, 20);
    assert.equal(counter('k').windowStart, later);
  });
});
