// H2 — item apagado não ressuscita (REQ-06): simulação de dois aparelhos
// (A apaga → push com tombstones → B pull → B push → A pull) e o item
// continua ausente nos dois lados. O teste-controle prova que a simulação
// detecta o bug: com o clearAll antigo (sem tombstones), o item volta.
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

async function syncBoth(w) {
  await w.leo.engine.pullThenPush();
  await settle(w.leo);
  await w.julia.engine.pullThenPush();
  await settle(w.julia);
}

describe('H2: item apagado não ressuscita (REQ-06)', () => {
  it('A apaga → B pull → B push → A pull: o título some dos dois lados', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const julia = makeDevice(server, timer, 'julia');
    const code = leo.create();
    leo.join(code);
    julia.join(code);

    leo.addTitle('Duna 2');
    await advanceAndFlush(timer, 1000);
    await syncBoth({ leo, julia });
    assert.equal(julia.store.titles.length, 1);

    leo.removeTitle(leo.store.titles[0].id);
    await advanceAndFlush(timer, 1000);
    await settle(leo);
    // O push de A levou o tombstone.
    assert.equal(server.couples.get(code).state.titles.length, 0);
    assert.equal(server.couples.get(code).state.deleted.length, 1);

    await julia.engine.pull();
    await settle(julia);
    assert.deepEqual(julia.store.titles, []);

    // B faz push do que leu e A faz pull: nada volta.
    await julia.engine.push();
    await settle(julia);
    await leo.engine.pull();
    await settle(leo);
    assert.deepEqual(leo.store.titles, []);
    assert.deepEqual(julia.store.titles, []);
  });

  it('"Apagar tudo" esvazia a central nos dois lados e nada volta', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const julia = makeDevice(server, timer, 'julia');
    const code = leo.create();
    leo.join(code);
    julia.join(code);

    leo.addTitle('Duna 2');
    leo.addTitle('Interestelar');
    leo.addTitle('Oppenheimer');
    await advanceAndFlush(timer, 1000);
    await syncBoth({ leo, julia });
    assert.equal(julia.store.titles.length, 3);

    leo.clearAll();
    await advanceAndFlush(timer, 1000);
    await settle(leo);
    assert.equal(server.couples.get(code).state.deleted.length, 3);

    await julia.engine.pull();
    await settle(julia);
    assert.deepEqual(julia.store.titles, []);

    await julia.engine.push();
    await settle(julia);
    await leo.engine.pull();
    await settle(leo);
    assert.deepEqual(leo.store.titles, []);
    assert.deepEqual(julia.store.titles, []);
  });

  it('controle: com o clearAll antigo (sem tombstones) o item ressuscita — a simulação detecta H2', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const julia = makeDevice(server, timer, 'julia');
    const code = leo.create();
    leo.join(code);
    julia.join(code);

    leo.addTitle('Duna 2');
    await advanceAndFlush(timer, 1000);
    await syncBoth({ leo, julia });
    assert.equal(julia.store.titles.length, 1);

    // clearAll LEGADO: zera sem tombstone e sem push de tombstones.
    leo.store.titles = [];
    leo.store.roles = [];
    leo.store.deleted = [];
    leo.effect();
    await advanceAndFlush(timer, 1000);
    await settle(leo);

    // O servidor ainda tem o item (o push levou estado vazio sem
    // tombstone e o merge manteve o remoto) e ele volta no pull.
    await julia.engine.pull();
    await settle(julia);
    assert.equal(julia.store.titles.length, 1, 'sem tombstone, o item ressuscita');
  });
});
