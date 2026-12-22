// Fase performance/quota (incidente D1 21/12/2026): pull condicional
// por versão/ETag, polling adaptativo com backoff, índice em deleted
// e auth sem escrita por request. Camadas: motor/scheduler/adapter
// puros + Worker local real (SQL e migrações reais, central
// descartável) — o contrato live prova o publicado, com sonda de
// transição (test/contract/worker-performance.test.mjs).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PollScheduler } from '../../out-tsc/tests/application/sync/poll-scheduler.js';
import { WorkerHttpClient } from '../../out-tsc/tests/infrastructure/http/worker-http-client.js';
import { WorkerSyncAdapter } from '../../out-tsc/tests/infrastructure/http/worker-sync.adapter.js';
import {
  FakeServer,
  FakeTimer,
  advanceAndFlush,
  flushAll,
  makeDevice,
} from '../support/sync-harness.mjs';
import { startLocalWorker } from '../support/local-worker.ts';

describe('polling adaptativo (backoff 15→30→60, pausa, gatilhos)', () => {
  function setup(pullResults) {
    const timer = new FakeTimer();
    const pulls = [];
    let next = 0;
    const scheduler = new PollScheduler({
      timer,
      pull: async () => {
        pulls.push(timer.now);
        return pullResults[Math.min(next++, pullResults.length - 1)];
      },
    });
    return { timer, pulls, scheduler };
  }

  it('sem mudança: 15s, depois 30s, depois 60s (teto)', async () => {
    const { timer, pulls, scheduler } = setup([false]);
    scheduler.start();
    await advanceAndFlush(timer, 15_000);
    await advanceAndFlush(timer, 30_000);
    await advanceAndFlush(timer, 60_000);
    await advanceAndFlush(timer, 60_000);
    assert.deepEqual(pulls, [15_000, 45_000, 105_000, 165_000]);
    scheduler.stop();
  });

  it('pull com mudança volta ao ritmo de 15s', async () => {
    const { timer, pulls, scheduler } = setup([false, false, true, false]);
    scheduler.start();
    await advanceAndFlush(timer, 15_000); // sem mudança → próximo 30s
    await advanceAndFlush(timer, 30_000); // sem mudança → próximo 60s
    await advanceAndFlush(timer, 60_000); // com mudança → próximo 15s
    await advanceAndFlush(timer, 15_000);
    assert.deepEqual(pulls, [15_000, 45_000, 105_000, 120_000]);
    scheduler.stop();
  });

  it('background pausa sem pull; voltar puxa na hora e reseta', async () => {
    const { timer, pulls, scheduler } = setup([false]);
    scheduler.start();
    scheduler.setVisible(false);
    await advanceAndFlush(timer, 300_000);
    assert.deepEqual(pulls, []);
    scheduler.setVisible(true);
    await flushAll();
    assert.deepEqual(pulls, [300_000]);
    await advanceAndFlush(timer, 15_000);
    assert.deepEqual(pulls, [300_000, 315_000]);
    scheduler.stop();
  });

  it('foco/online (triggerNow) puxa na hora; atividade local só acelera', async () => {
    const { timer, pulls, scheduler } = setup([false]);
    scheduler.start();
    await advanceAndFlush(timer, 15_000); // sem mudança → backoff 30s
    scheduler.notifyActivity();
    assert.equal(scheduler.currentIntervalMs, 15_000);
    await advanceAndFlush(timer, 15_000);
    assert.deepEqual(pulls, [15_000, 30_000]);
    scheduler.triggerNow();
    await flushAll();
    assert.deepEqual(pulls, [15_000, 30_000, 30_000]);
    scheduler.stop();
  });

  it('gatilhos durante um pull em voo coalescem num pull só depois', async () => {
    const timer = new FakeTimer();
    let release;
    let calls = 0;
    const scheduler = new PollScheduler({
      timer,
      pull: () => {
        calls++;
        if (calls === 1) {
          return new Promise((resolve) => {
            release = () => resolve(false);
          });
        }
        return Promise.resolve(false);
      },
    });
    scheduler.start();
    scheduler.triggerNow();
    scheduler.triggerNow();
    scheduler.triggerNow();
    assert.equal(calls, 1);
    release();
    await flushAll();
    assert.equal(calls, 2);
    scheduler.stop();
  });

  it('erro de pull conta como sem mudança (backoff, sem martelada)', async () => {
    const timer = new FakeTimer();
    const pulls = [];
    const scheduler = new PollScheduler({
      timer,
      pull: async () => {
        pulls.push(timer.now);
        throw new Error('rede caiu');
      },
    });
    scheduler.start();
    await advanceAndFlush(timer, 15_000);
    await advanceAndFlush(timer, 30_000);
    assert.deepEqual(pulls, [15_000, 45_000]);
    scheduler.stop();
  });

  it('stop cancela o timer e nenhum pull acontece depois', async () => {
    const { timer, pulls, scheduler } = setup([false]);
    scheduler.start();
    scheduler.stop();
    await advanceAndFlush(timer, 300_000);
    assert.deepEqual(pulls, []);
    assert.equal(timer.pending, 0);
  });
});

describe('motor de sync condicional (versão/304)', () => {
  async function twoDevices() {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const julia = makeDevice(server, timer, 'julia');
    const code = leo.create();
    julia.join(code);
    await leo.engine.pullThenPush();
    await julia.engine.pullThenPush();
    await flushAll();
    return { server, timer, leo, julia };
  }

  it('pull repetido sem mudança é 304 e não reaplica estado', async () => {
    const { server, leo } = await twoDevices();
    const unchangedBefore = server.unchangedGets;
    await leo.engine.pull();
    assert.equal(server.unchangedGets, unchangedBefore + 1);
    assert.equal(leo.engine.lastPullChanged, false);
  });

  it('não repuxa o que escreveu: pull após push próprio é 304', async () => {
    const { server, timer, leo } = await twoDevices();
    leo.addTitle('Duna 2');
    await advanceAndFlush(timer, 1000); // debounce → push
    await flushAll();
    const unchangedBefore = server.unchangedGets;
    await leo.engine.pull();
    assert.equal(server.unchangedGets, unchangedBefore + 1);
    assert.equal(leo.engine.lastPullChanged, false);
  });

  it('escrita do outro aparelho quebra o 304 e chega no pull', async () => {
    const { timer, leo, julia } = await twoDevices();
    julia.addTitle('Duna 2');
    await advanceAndFlush(timer, 1000);
    await flushAll();
    await leo.engine.pull();
    assert.equal(leo.engine.lastPullChanged, true);
    assert.deepEqual(
      leo.store.titles.map((t) => t.title),
      ['Duna 2'],
    );
    // E o pull seguinte já volta a ser 304.
    await leo.engine.pull();
    assert.equal(leo.engine.lastPullChanged, false);
  });

  it('reset (troca de central) esquece a versão: próximo pull é completo', async () => {
    const { server, leo } = await twoDevices();
    leo.engine.reset();
    assert.equal(leo.engine.serverVersion, null);
    const unchangedBefore = server.unchangedGets;
    await leo.engine.pull();
    assert.equal(server.unchangedGets, unchangedBefore);
    assert.equal(leo.engine.lastPullChanged, true);
  });

  it('rajada de edição coalesce num PUT só (debounce)', async () => {
    const { server, timer, leo } = await twoDevices();
    const putsBefore = server.puts;
    for (let i = 0; i < 5; i++) leo.addTitle(`Filme ${i}`);
    await advanceAndFlush(timer, 1000);
    await flushAll();
    assert.equal(server.puts, putsBefore + 1);
    assert.equal(leo.store.titles.length, 5);
  });
});

describe('adaptador HTTP condicional (ETag/If-None-Match)', () => {
  function adapterWith(fetchFn, calls) {
    const http = new WorkerHttpClient({
      baseUrl: 'https://worker.test',
      getToken: () => 'token-1',
      newCorrelationId: () => 'cid-perf',
      fetchFn: async (url, opts) => {
        calls.push({ url, method: opts.method, headers: opts.headers });
        return fetchFn(url, opts);
      },
    });
    return new WorkerSyncAdapter(http);
  }
  const response = (status, json, etag) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (name.toLowerCase() === 'etag' ? etag : null) },
    json: async () => json,
  });

  it('pull com versão manda If-None-Match e 304 vira unchanged', async () => {
    const calls = [];
    const adapter = adapterWith(() => response(304, null, '"v7"'), calls);
    const result = await adapter.pull(7);
    assert.deepEqual(result, { kind: 'unchanged', version: 7 });
    assert.equal(calls[0].headers['If-None-Match'], '"v7"');
  });

  it('pull sem versão não manda header e aprende a versão do ETag', async () => {
    const calls = [];
    const adapter = adapterWith(
      () => response(200, { titles: [], roles: [], deleted: [] }, '"v3"'),
      calls,
    );
    const result = await adapter.pull(null);
    assert.equal(calls[0].headers['If-None-Match'], undefined);
    assert.equal(result.kind, 'state');
    assert.equal(result.version, 3);
  });

  it('Worker antigo sem ETag: versão nula (pull completo sempre)', async () => {
    const calls = [];
    const adapter = adapterWith(
      () => response(200, { titles: [], roles: [], deleted: [] }, null),
      calls,
    );
    const result = await adapter.pull(7);
    assert.equal(result.kind, 'state');
    assert.equal(result.version, null);
  });

  it('ETag fraco da borda (W/"v<n>") também vira versão', async () => {
    const calls = [];
    const adapter = adapterWith(
      () => response(200, { titles: [], roles: [], deleted: [] }, 'W/"v9"'),
      calls,
    );
    const result = await adapter.pull(null);
    assert.equal(result.kind, 'state');
    assert.equal(result.version, 9);
  });

  it('push devolve a versão do ETag da resposta', async () => {
    const calls = [];
    const adapter = adapterWith(
      () => response(200, { titles: [], roles: [], deleted: [] }, '"v8"'),
      calls,
    );
    const result = await adapter.push({ titles: [], roles: [], deleted: [] });
    assert.equal(result.version, 8);
  });
});

describe('Worker local: índice, ETag/304, auth sem escrita por request', () => {
  let worker;
  let token;
  let etag;

  const call = async (pathname, { method = 'GET', auth, body, headers = {} } = {}) => {
    const res = await fetch(`${worker.url}${pathname}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, json: text ? JSON.parse(text) : null };
  };

  before(async () => {
    worker = await startLocalWorker();
    const created = await call('/api/couple', { method: 'POST', body: { person: 'leonardo' } });
    assert.equal(created.status, 201);
    token = created.json.memberToken;
  });

  after(async () => {
    await worker.close();
  });

  it('deleted por couple_id usa o índice novo (sem SCAN)', () => {
    const plan = worker.db
      .prepare(
        'EXPLAIN QUERY PLAN SELECT id, kind, deleted_at AS deletedAt FROM deleted WHERE couple_id = ?',
      )
      .all('qualquer');
    const detail = plan.map((row) => String(row.detail)).join(' | ');
    assert.match(detail, /SEARCH deleted USING (COVERING )?INDEX idx_deleted_couple/);
    assert.doesNotMatch(detail, /SCAN deleted(?! USING)/);
  });

  it('pull completo devolve ETag; condicional igual é 304 sem corpo', async () => {
    const pull = await call('/api/sync', { auth: token });
    assert.equal(pull.status, 200);
    etag = pull.headers.get('etag');
    assert.match(etag, /^"v\d+"$/);
    const conditional = await call('/api/sync', {
      auth: token,
      headers: { 'If-None-Match': etag },
    });
    assert.equal(conditional.status, 304);
    assert.equal(conditional.text, '');
    assert.equal(conditional.headers.get('etag'), etag);
    // Forma fraca W/"v<n>" (borda Cloudflare comprime e enfraquece):
    // o cliente devolve como recebeu e também tem que dar 304.
    const weak = await call('/api/sync', {
      auth: token,
      headers: { 'If-None-Match': `W/${etag}` },
    });
    assert.equal(weak.status, 304);
  });

  it('cliente antigo (sem header) e header malformado: pull completo', async () => {
    const old = await call('/api/sync', { auth: token });
    assert.equal(old.status, 200);
    const malformed = await call('/api/sync', {
      auth: token,
      headers: { 'If-None-Match': 'lixo' },
    });
    assert.equal(malformed.status, 200);
  });

  it('push que muda sobe a versão; push sem mudança mantém', async () => {
    const state = (await call('/api/sync', { auth: token })).json;
    const noop = await call('/api/sync', { method: 'PUT', auth: token, body: state });
    assert.equal(noop.status, 200);
    assert.equal(noop.headers.get('etag'), etag);
    const changed = structuredClone(state);
    changed.titles = [
      {
        id: 'perf-1',
        title: 'Duna 2',
        kind: 'filme',
        source: 'manual',
        wantedBy: ['leonardo'],
        status: 'quero',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ];
    const pushed = await call('/api/sync', { method: 'PUT', auth: token, body: changed });
    assert.equal(pushed.status, 200);
    const newEtag = pushed.headers.get('etag');
    assert.notEqual(newEtag, etag);
    // Quem escreveu não repuxa: condicional com a versão nova é 304.
    const conditional = await call('/api/sync', {
      auth: token,
      headers: { 'If-None-Match': newEtag },
    });
    assert.equal(conditional.status, 304);
    // Quem ficou na versão velha recebe o estado completo.
    const stale = await call('/api/sync', { auth: token, headers: { 'If-None-Match': etag } });
    assert.equal(stale.status, 200);
    assert.equal(stale.json.titles.length, 1);
    etag = newEtag;
  });

  it('auth não escreve a cada request (renovação no máximo 1x/hora)', async () => {
    const seen = () =>
      worker.db.prepare('SELECT last_seen_at AS v FROM couple_members LIMIT 1').get().v;
    await call('/api/sync', { auth: token });
    const first = seen();
    assert.ok(first !== null);
    await call('/api/sync', { auth: token });
    await call('/api/sync', { auth: token });
    assert.equal(seen(), first);
  });

  it('criar central limpa contador de rate limit vencido (limitado)', async () => {
    const insert = worker.db.prepare(
      'INSERT INTO join_attempts (code, failures, window_start) VALUES (?, 1, ?)',
    );
    insert.run('create|192.0.2.1', Date.now() - 3 * 3600 * 1000);
    insert.run('create|192.0.2.2', Date.now());
    const created = await call('/api/couple', { method: 'POST', body: { person: 'julia' } });
    assert.equal(created.status, 201);
    const rows = worker.db
      .prepare("SELECT code FROM join_attempts WHERE code LIKE 'create|192.0.2.%'")
      .all()
      .map((row) => row.code);
    assert.deepEqual(rows, ['create|192.0.2.2']);
  });
});
