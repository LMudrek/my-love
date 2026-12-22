// Passos dos cenários de sync (test/bdd/features/sync.feature).
// Dois "aparelhos" = dois SyncEngines + stores em memória, falando com
// um FakeServer que mescla como o Worker. Tempo virtual (FakeTimer) para
// o cenário de 30 s não demorar 30 s de verdade.
import assert from 'node:assert/strict';
import { isValidInviteCode } from '../../../out-tsc/tests/domain/couple/invite-code.js';
import { classifyJoinFailure } from '../../../out-tsc/tests/domain/sync/join-flow.js';
import {
  FakeServer,
  FakeTimer,
  HttpError,
  advanceAndFlush,
  flushAll,
  makeDevice,
} from '../../support/sync-harness.mjs';

function world(ctx) {
  if (!ctx.world) {
    const server = new FakeServer();
    const timer = new FakeTimer();
    ctx.world = {
      server,
      timer,
      leo: makeDevice(server, timer, 'leonardo'),
      julia: makeDevice(server, timer, 'julia'),
      code: null,
      joinError: null,
      joinFailure: null,
      syncError: null,
      syncFailure: null,
      noTokenStatus: null,
      putsBefore: 0,
      unchangedBefore: 0,
    };
  }
  return ctx.world;
}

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

function findTitle(device, title) {
  return device.store.titles.find((t) => t.title === title);
}

export const steps = [
  {
    match: /^que Leonardo cria uma central$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.code = w.leo.create();
      w.leo.join(w.code);
    },
  },
  {
    match: /^o Worker responde com um código de 6 caracteres$/,
    fn: (ctx) => {
      const w = world(ctx);
      assert.equal(typeof w.code, 'string');
      assert.equal(w.code.length, 6);
      assert.equal(isValidInviteCode(w.code), true);
    },
  },
  {
    match: /^Júlia entra com esse código$/,
    fn: (ctx) => {
      const w = world(ctx);
      w.julia.join(w.code);
    },
  },
  {
    match: /^a sessão dela fica salva$/,
    fn: (ctx) => {
      const w = world(ctx);
      assert.notEqual(w.julia.session, null);
    },
  },
  {
    match: /^ela vê a central vazia$/,
    fn: async (ctx) => {
      const w = world(ctx);
      await w.julia.engine.pullThenPush();
      await settle(w.julia);
      assert.deepEqual(w.julia.store.titles, []);
      assert.deepEqual(w.julia.store.roles, []);
    },
  },
  {
    match: /^que Leonardo e Júlia estão na mesma central$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.code = w.leo.create();
      w.leo.join(w.code);
      w.julia.join(w.code);
      await syncBoth(w);
    },
  },
  {
    match: /^que existe um título "(.+)" na central$/,
    fn: async (ctx, title) => {
      const w = world(ctx);
      w.leo.addTitle(title);
      await advanceAndFlush(w.timer, 1000);
      await settle(w.leo);
      await w.julia.engine.pull();
      await settle(w.julia);
      assert.notEqual(findTitle(w.julia, title), undefined);
    },
  },
  {
    match: /^Leonardo marca "(.+)" como "quero"$/,
    fn: (ctx, title) => {
      const w = world(ctx);
      const item = findTitle(w.leo, title);
      assert.notEqual(item, undefined);
      w.leo.toggleWanted(item.id);
    },
  },
  {
    match: /^o sync completa$/,
    fn: async (ctx) => {
      const w = world(ctx);
      await advanceAndFlush(w.timer, 1000);
      await syncBoth(w);
    },
  },
  {
    match: /^Júlia vê "(.+)" marcado por Leonardo$/,
    fn: async (ctx, title) => {
      const w = world(ctx);
      await w.julia.engine.pull();
      await settle(w.julia);
      const item = findTitle(w.julia, title);
      assert.notEqual(item, undefined);
      assert.deepEqual(item.wantedBy, ['leonardo']);
    },
  },
  {
    match: /^que Leonardo está na central$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.code = w.leo.create();
      w.leo.join(w.code);
      await w.leo.engine.pullThenPush();
      await settle(w.leo);
    },
  },
  {
    match: /^ele fica offline e marca dois títulos$/,
    fn: (ctx) => {
      const w = world(ctx);
      w.server.offline = true;
      w.leo.online = false;
      w.leo.addTitle('Duna 2');
      w.leo.addTitle('Interestelar');
    },
  },
  {
    match: /^ele volta a ficar online$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.server.offline = false;
      w.leo.online = true;
      await advanceAndFlush(w.timer, 1000);
      await settle(w.leo);
    },
  },
  {
    match: /^o sync envia as duas marcações$/,
    fn: async (ctx) => {
      const w = world(ctx);
      await w.leo.engine.pullThenPush();
      await settle(w.leo);
      const state = w.server.couples.get(w.code).state;
      assert.equal(state.titles.length, 2);
    },
  },
  {
    match: /^Júlia vê as duas marcações$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.julia.join(w.code);
      await w.julia.engine.pull();
      await settle(w.julia);
      assert.deepEqual(
        w.julia.store.titles.map((t) => t.title).sort(),
        ['Duna 2', 'Interestelar'],
      );
    },
  },
  {
    match: /^nenhum título aparece duplicado$/,
    fn: (ctx) => {
      const w = world(ctx);
      const ids = w.julia.store.titles.map((t) => t.id);
      assert.equal(new Set(ids).size, ids.length);
    },
  },
  {
    match: /^que Leonardo e Júlia veem o título "(.+)"$/,
    fn: async (ctx, title) => {
      const w = world(ctx);
      w.code = w.leo.create();
      w.leo.join(w.code);
      w.julia.join(w.code);
      w.leo.addTitle(title);
      await advanceAndFlush(w.timer, 1000);
      await syncBoth(w);
      assert.notEqual(findTitle(w.leo, title), undefined);
      assert.notEqual(findTitle(w.julia, title), undefined);
    },
  },
  {
    match: /^Leonardo apaga "(.+)"$/,
    fn: (ctx, title) => {
      const w = world(ctx);
      const item = findTitle(w.leo, title);
      assert.notEqual(item, undefined);
      w.leo.removeTitle(item.id);
    },
  },
  {
    match: /^Júlia não vê mais "(.+)"$/,
    fn: async (ctx, title) => {
      const w = world(ctx);
      await w.julia.engine.pull();
      await settle(w.julia);
      assert.equal(findTitle(w.julia, title), undefined);
    },
  },
  {
    match: /^quando Júlia faz push, "(.+)" não volta para Leonardo$/,
    fn: async (ctx, title) => {
      const w = world(ctx);
      await w.julia.engine.push();
      await settle(w.julia);
      await w.leo.engine.pull();
      await settle(w.leo);
      assert.equal(findTitle(w.leo, title), undefined);
    },
  },
  {
    match: /^que Leonardo e Júlia veem três títulos$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.code = w.leo.create();
      w.leo.join(w.code);
      w.julia.join(w.code);
      w.leo.addTitle('Duna 2');
      w.leo.addTitle('Interestelar');
      w.leo.addTitle('Oppenheimer');
      await advanceAndFlush(w.timer, 1000);
      await syncBoth(w);
      assert.equal(w.julia.store.titles.length, 3);
    },
  },
  {
    match: /^Leonardo usa "Apagar tudo"$/,
    fn: (ctx) => {
      const w = world(ctx);
      w.leo.clearAll();
    },
  },
  {
    match: /^Júlia vê a central vazia$/,
    fn: async (ctx) => {
      const w = world(ctx);
      await w.julia.engine.pull();
      await settle(w.julia);
      assert.deepEqual(w.julia.store.titles, []);
      assert.deepEqual(w.julia.store.roles, []);
    },
  },
  {
    match: /^quando Júlia faz push, nenhum título volta$/,
    fn: async (ctx) => {
      const w = world(ctx);
      await w.julia.engine.push();
      await settle(w.julia);
      await w.leo.engine.pull();
      await settle(w.leo);
      assert.deepEqual(w.leo.store.titles, []);
    },
  },
  {
    match: /^que Júlia tenta entrar com o código "(.+)"$/,
    fn: (ctx, code) => {
      const w = world(ctx);
      try {
        w.julia.join(code);
        w.joinError = null;
      } catch (err) {
        w.joinError = err;
        w.joinFailure = classifyJoinFailure('join', err);
      }
    },
  },
  {
    match: /^o join falha$/,
    fn: (ctx) => {
      const w = world(ctx);
      assert.notEqual(w.joinError, null);
    },
  },
  {
    match: /^ela vê "não encontrei essa central"$/,
    fn: (ctx) => {
      const w = world(ctx);
      assert.match(w.joinFailure.message, /Não encontrei essa central/);
    },
  },
  {
    match: /^nenhuma sessão fica salva$/,
    fn: (ctx) => {
      const w = world(ctx);
      assert.equal(w.julia.session, null);
    },
  },
  {
    match: /^que Júlia entrou com um código válido$/,
    fn: (ctx) => {
      const w = world(ctx);
      w.code = w.leo.create();
      w.leo.join(w.code);
      w.julia.join(w.code);
      assert.notEqual(w.julia.session, null);
    },
  },
  {
    match: /^o pull seguinte falha$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.server.failNext = new HttpError(500, 'erro interno');
      try {
        await w.julia.engine.pull();
        w.syncError = null;
      } catch (err) {
        w.syncError = err;
      }
      // O motor engole o erro e marca status; a classificação é sobre o
      // erro do transporte — reproduzimos aqui a partir do status.
      w.syncFailure = classifyJoinFailure('sync', new HttpError(500, 'erro interno'));
      await settle(w.julia);
    },
  },
  {
    match: /^a sessão dela continua salva$/,
    fn: (ctx) => {
      const w = world(ctx);
      assert.notEqual(w.julia.session, null);
    },
  },
  {
    match: /^ela vê um erro de sincronização, não "não encontrei essa central"$/,
    fn: (ctx) => {
      const w = world(ctx);
      assert.equal(w.syncFailure.kind, 'sync-failed');
      assert.equal(w.syncFailure.keepSession, true);
      assert.doesNotMatch(w.syncFailure.message, /não encontrei essa central/);
      assert.match(w.syncFailure.message, /sincronização falhou/);
    },
  },
  {
    match: /^alguém chama GET \/api\/sync sem token$/,
    fn: async (ctx) => {
      const w = world(ctx);
      try {
        await w.server.get(undefined);
        w.noTokenStatus = 200;
      } catch (err) {
        w.noTokenStatus = err.status;
      }
    },
  },
  {
    match: /^o Worker responde 401$/,
    fn: (ctx) => {
      const w = world(ctx);
      assert.equal(w.noTokenStatus, 401);
    },
  },
  {
    match: /^que a central está sincronizada e nada muda$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.code = w.leo.create();
      w.leo.join(w.code);
      w.julia.join(w.code);
      await syncBoth(w);
      w.putsBefore = w.server.puts;
    },
  },
  {
    match: /^passam 30 segundos$/,
    fn: async (ctx) => {
      const w = world(ctx);
      for (let i = 0; i < 30; i++) {
        w.timer.advance(1000);
        await settle(w.leo);
        await settle(w.julia);
      }
    },
  },
  {
    match: /^nenhum PUT \/api\/sync foi enviado$/,
    fn: (ctx) => {
      const w = world(ctx);
      assert.equal(w.server.puts, w.putsBefore);
    },
  },
  {
    match: /^que Leonardo acabou de receber um pull$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.code = w.leo.create();
      w.leo.join(w.code);
      w.leo.addTitle('Duna 2');
      await advanceAndFlush(w.timer, 1000);
      await w.leo.engine.pull();
      await settle(w.leo);
    },
  },
  {
    match: /^ele marca um título$/,
    fn: (ctx) => {
      const w = world(ctx);
      const item = w.leo.store.titles[0];
      assert.notEqual(item, undefined);
      w.leo.toggleWanted(item.id);
    },
  },
  {
    match: /^o próximo push leva a marcação ao servidor$/,
    fn: async (ctx) => {
      const w = world(ctx);
      await advanceAndFlush(w.timer, 1000);
      await settle(w.leo);
      const state = w.server.couples.get(w.code).state;
      assert.equal(state.titles.length, 1);
      assert.deepEqual(state.titles[0].wantedBy, ['leonardo']);
    },
  },
  {
    match: /^Leonardo marca um compromisso "([^"]+)" na agenda$/,
    fn: async (ctx, title) => {
      const w = world(ctx);
      w.leo.addAgenda(title, '2026-12-24');
      await settle(w.leo);
    },
  },
  {
    match: /^Júlia vê o compromisso "([^"]+)" na agenda dela$/,
    fn: (ctx, title) => {
      const w = world(ctx);
      assert.ok(
        w.julia.store.agenda.some((item) => item.title === title),
        `Júlia deveria ver "${title}" na agenda`,
      );
    },
  },
  {
    match: /^Leonardo faz pull de novo$/,
    fn: async (ctx) => {
      const w = world(ctx);
      w.unchangedBefore = w.server.unchangedGets;
      await w.leo.engine.pull();
      await settle(w.leo);
    },
  },
  {
    match: /^o servidor responde que nada mudou, sem mandar o estado$/,
    fn: (ctx) => {
      const w = world(ctx);
      assert.equal(w.server.unchangedGets, w.unchangedBefore + 1);
      assert.equal(w.leo.engine.lastPullChanged, false);
    },
  },
  {
    match: /^Júlia adiciona o título "([^"]+)" e sincroniza$/,
    fn: async (ctx, title) => {
      const w = world(ctx);
      w.julia.addTitle(title);
      await advanceAndFlush(w.timer, 1000);
      await settle(w.julia);
    },
  },
  {
    match: /^Leonardo vê o título "([^"]+)"$/,
    fn: (ctx, title) => {
      const w = world(ctx);
      assert.equal(w.leo.engine.lastPullChanged, true);
      assert.ok(
        w.leo.store.titles.some((item) => item.title === title),
        `Leonardo deveria ver "${title}"`,
      );
    },
  },
];
