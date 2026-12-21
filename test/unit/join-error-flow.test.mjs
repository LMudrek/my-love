// Fluxo de entrar na central (REQ-08, REQ-09, H3): o teste dirige a
// orquestração pura `attemptJoin` com um FakeServer + SyncEngine de
// verdade — o join em si e o sync depois dele são estágios distintos, e
// a falha de um não pode ser relatada como falha do outro.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { attemptJoin, isJoinFailure } from '../../out-tsc/tests/domain/sync/join-flow.js';
import { hasLocalData } from '../../out-tsc/tests/domain/sync/sync-decision.js';
import {
  FakeServer,
  FakeTimer,
  HttpError,
  flushAll,
  makeDevice,
} from '../support/sync-harness.mjs';

async function settle(device) {
  await flushAll();
  device.effect();
  await flushAll();
}

/** Monta o fluxo como o SyncService monta: join → salva sessão → sync. */
function makeFlow(server, timer, device) {
  let saved = null;
  return {
    get saved() {
      return saved;
    },
    async run(code, person) {
      return attemptJoin(
        {
          // O Worker real devolve { coupleId, memberToken }; o fake
          // devolve { coupleId, token } — o mapeamento é do transporte.
          callJoin: async () => {
            const { coupleId, token } = server.join(code, person);
            return { coupleId, memberToken: token };
          },
          saveSession: (session) => {
            saved = session;
            device.session = session;
          },
          onJoined: () => device.engine.reset(),
          syncAfterJoin: () => device.engine.pullThenPush(),
          lastSyncError: () => device.engine.lastError,
        },
        code,
        person,
      );
    },
  };
}

describe('attemptJoin — estágio join', () => {
  it('código inexistente → not-found, sem sessão salva', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const julia = makeDevice(server, timer, 'julia');
    const flow = makeFlow(server, timer, julia);
    const result = await flow.run('ZZZZZZ', 'julia');
    assert.equal(result.ok, false);
    assert.equal(result.failure.kind, 'not-found');
    assert.match(result.failure.message, /Não encontrei essa central/);
    assert.equal(result.failure.keepSession, false);
    assert.equal(flow.saved, null);
    assert.equal(julia.session, null);
  });

  it('offline durante o join → offline, sem sessão salva', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const julia = makeDevice(server, timer, 'julia');
    const code = leo.create();
    server.offline = true;
    const flow = makeFlow(server, timer, julia);
    const result = await flow.run(code, 'julia');
    assert.equal(result.ok, false);
    assert.equal(result.failure.kind, 'offline');
    assert.equal(flow.saved, null);
  });

  it('código válido → ok, sessão salva', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const julia = makeDevice(server, timer, 'julia');
    const code = leo.create();
    const flow = makeFlow(server, timer, julia);
    const result = await flow.run(code, 'julia');
    await settle(julia);
    assert.equal(result.ok, true);
    assert.notEqual(flow.saved, null);
    assert.equal(flow.saved.code, code);
  });
});

describe('attemptJoin — estágio sync (join OK, sync falhou)', () => {
  it('pull falha após join OK → sync-failed, sessão MANTIDA, nunca "não encontrei"', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const julia = makeDevice(server, timer, 'julia');
    const code = leo.create();
    // A falha (500) é armada para o pull seguinte, não para o join.
    const realJoin = server.join.bind(server);
    server.join = (c, person) => {
      const session = realJoin(c, person);
      server.failNext = new HttpError(500, 'erro interno');
      return session;
    };
    const flow = makeFlow(server, timer, julia);
    const result = await flow.run(code, 'julia');
    assert.equal(result.ok, false);
    assert.equal(result.failure.kind, 'sync-failed');
    assert.equal(result.failure.keepSession, true);
    assert.doesNotMatch(result.failure.message, /não encontrei essa central/);
    assert.match(result.failure.message, /sincronização falhou/);
    // A sessão ficou salva: a próxima tentativa de sync usa o token.
    assert.notEqual(flow.saved, null);
    assert.notEqual(julia.session, null);
  });

  it('401 no pull após join OK → sync-failed com sessão mantida (o 401 não apaga o join)', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const julia = makeDevice(server, timer, 'julia');
    const code = leo.create();
    // Simula o token recém-criado sendo rejeitado no pull (B5 no Worker
    // antigo, quando outra entrada com a mesma person troca o token).
    const realJoin = server.join.bind(server);
    server.join = (c, person) => {
      const session = realJoin(c, person);
      server.failNext = new HttpError(401, 'não autorizado');
      return session;
    };
    const flow = makeFlow(server, timer, julia);
    const result = await flow.run(code, 'julia');
    assert.equal(result.ok, false);
    assert.equal(result.failure.kind, 'sync-failed');
    assert.notEqual(flow.saved, null);
  });
});

describe('isJoinFailure / hasLocalData (B7)', () => {
  it('reconhece um JoinFailure e rejeita erro comum', () => {
    assert.equal(isJoinFailure({ kind: 'not-found', message: 'x', keepSession: false }), true);
    assert.equal(isJoinFailure(new Error('x')), false);
    assert.equal(isJoinFailure({ message: 'x' }), false);
  });
  it('hasLocalData: true com itens, false vazio', () => {
    assert.equal(hasLocalData({ titles: [], roles: [], deleted: [] }), false);
    assert.equal(
      hasLocalData({ titles: [{ id: 'a' }], roles: [], deleted: [] }),
      true,
    );
    assert.equal(
      hasLocalData({ titles: [], roles: [{ id: 'r' }], deleted: [] }),
      true,
    );
    // Só tombstones não é "dado local" a migrar.
    assert.equal(
      hasLocalData({ titles: [], roles: [], deleted: [{ id: 'a', kind: 'title', deletedAt: 1 }] }),
      false,
    );
  });
});
