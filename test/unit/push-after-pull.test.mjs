// H4 — push pulado / lost update (REQ-11): uma edição feita DURANTE um
// PUT (ou GET) em voo não pode ser descartada pelo effect nem pelo
// replaceAll do retorno. O motor enfileira a notificação e mescla o
// estado local atual no retorno antes de aplicar.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FakeServer,
  FakeTimer,
  advanceAndFlush,
  flushAll,
  makeDevice,
} from '../support/sync-harness.mjs';

async function settle(device) {
  await flushAll();
  device.effect();
  await flushAll();
}

describe('H4: mudança durante sync em voo não se perde (REQ-11)', () => {
  it('edição durante PUT em voo sobrevive ao replaceAll e chega ao servidor', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const code = leo.create();
    leo.join(code);
    leo.addTitle('Duna 2');
    await advanceAndFlush(timer, 1000);
    await settle(leo);
    assert.deepEqual(
      server.couples.get(code).state.titles.map((t) => t.title),
      ['Duna 2'],
    );

    // Edição A dispara um PUT; o PUT fica em voo (gate).
    const releasePut = server.armDelayPut();
    leo.addTitle('Interestelar');
    timer.advance(1000);
    await flushAll();
    assert.equal(leo.engine.status, 'syncing');

    // Edição B acontece DURANTE o voo: marcar "Duna 2" como "quero".
    const duna = leo.store.titles.find((t) => t.title === 'Duna 2');
    leo.toggleWanted(duna.id);

    // O PUT resolve (o servidor nunca viu a edição B) e o follow-up leva B.
    releasePut();
    await flushAll();
    await settle(leo);
    await advanceAndFlush(timer, 1000);
    await settle(leo);

    const local = leo.store.titles.find((t) => t.title === 'Duna 2');
    assert.deepEqual(local.wantedBy, ['leonardo'], 'a edição local sobreviveu ao replaceAll');
    const remote = server.couples.get(code).state.titles.find((t) => t.title === 'Duna 2');
    assert.deepEqual(remote.wantedBy, ['leonardo'], 'a edição chegou ao servidor no push seguinte');
    assert.deepEqual(
      server.couples.get(code).state.titles.map((t) => t.title).sort(),
      ['Duna 2', 'Interestelar'],
    );
  });

  it('edição durante GET em voo sobrevive ao pull e é enviada depois', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const julia = makeDevice(server, timer, 'julia');
    const code = leo.create();
    leo.join(code);
    julia.join(code);
    leo.addTitle('Duna 2');
    await advanceAndFlush(timer, 1000);
    await settle(leo);

    // Pull em voo; durante ele, Leonardo marca o título.
    const releaseGet = server.armDelayGet();
    const pullPromise = leo.engine.pull();
    await flushAll();
    assert.equal(leo.engine.status, 'syncing');
    const duna = leo.store.titles.find((t) => t.title === 'Duna 2');
    leo.toggleWanted(duna.id);

    releaseGet();
    await pullPromise;
    await settle(leo);
    await advanceAndFlush(timer, 1000);
    await settle(leo);

    const local = leo.store.titles.find((t) => t.title === 'Duna 2');
    assert.deepEqual(local.wantedBy, ['leonardo']);
    const remote = server.couples.get(code).state.titles.find((t) => t.title === 'Duna 2');
    assert.deepEqual(remote.wantedBy, ['leonardo']);
  });

  it('mudança local logo após um pull chega ao servidor no próximo push', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const julia = makeDevice(server, timer, 'julia');
    const code = leo.create();
    leo.join(code);
    julia.join(code);

    // Júlia cria o título no servidor; Leonardo recebe via pull.
    julia.addTitle('Duna 2');
    await advanceAndFlush(timer, 1000);
    await settle(julia);
    await leo.engine.pull();
    await settle(leo);
    assert.equal(leo.store.titles.length, 1);

    // Leonardo marca logo após o pull (replaceAll) — não pode ser pulada.
    const duna = leo.store.titles[0];
    leo.toggleWanted(duna.id);
    await advanceAndFlush(timer, 1000);
    await settle(leo);

    const remote = server.couples.get(code).state.titles.find((t) => t.title === 'Duna 2');
    assert.deepEqual(remote.wantedBy, ['leonardo']);
  });
});
