// H1 — loop infinito de push (REQ-10, P0-1): após o sync inicial, com o
// app parado, nenhum PUT pode acontecer. O teste dispara o effect() após
// cada aplicação do sync (como o Angular faz) e avança o relógio virtual.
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
  // O effect do Angular roda depois que o estado muda; aqui disparamos
  // explicitamente após cada operação do motor assentar.
  await flushAll();
  device.effect();
  await flushAll();
}

describe('H1: sem loop infinito de push (REQ-10)', () => {
  it('P0-1: após o sync inicial, 10 s parado → 0 PUTs novos', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const code = leo.create();
    leo.join(code);

    await leo.engine.pullThenPush();
    await settle(leo);
    const putsAfterSync = server.puts;

    for (let i = 0; i < 10; i++) {
      timer.advance(1000);
      await settle(leo);
    }

    assert.equal(
      server.puts,
      putsAfterSync,
      `app parado fez ${server.puts - putsAfterSync} PUT(s) em 10 s (loop H1)`,
    );
    assert.equal(timer.pending, 0, 'nenhum push deveria estar agendado com o app parado');
  });

  it('uma mudança local real continua gerando exatamente um push', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const code = leo.create();
    leo.join(code);

    await leo.engine.pullThenPush();
    await settle(leo);
    const putsBefore = server.puts;

    leo.addTitle('Duna 2');
    await advanceAndFlush(timer, 1000);
    await settle(leo);

    assert.equal(server.puts, putsBefore + 1, 'a marcação deveria gerar exatamente 1 PUT');
    assert.deepEqual(
      server.couples.get(code).state.titles.map((t) => t.title),
      ['Duna 2'],
    );

    // E depois dele, o app volta a ficar quieto.
    for (let i = 0; i < 5; i++) {
      timer.advance(1000);
      await settle(leo);
    }
    assert.equal(server.puts, putsBefore + 1);
  });

  it('pull que traz novidade remota não dispara push-eco', async () => {
    const server = new FakeServer();
    const timer = new FakeTimer();
    const leo = makeDevice(server, timer, 'leonardo');
    const julia = makeDevice(server, timer, 'julia');
    const code = leo.create();
    leo.join(code);
    julia.join(code);

    await leo.engine.pullThenPush();
    await settle(leo);

    // Júlia adiciona um título e faz push; Leonardo faz pull e recebe.
    julia.addTitle('Duna 2');
    await advanceAndFlush(timer, 1000);
    await settle(julia);
    const putsBefore = server.puts;

    await leo.engine.pull();
    await settle(leo);
    await advanceAndFlush(timer, 2000);
    await settle(leo);

    assert.equal(server.puts, putsBefore, 'o pull não deveria gerar push-eco');
    assert.deepEqual(
      leo.store.titles.map((t) => t.title),
      ['Duna 2'],
    );
  });
});
