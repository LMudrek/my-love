// Harness compartilhado pelos testes unitários do motor de sync e pelos
// passos BDD: timer falso (tempo virtual), servidor falso (merge como o
// Worker) e "aparelhos" (um SyncEngine + um store em memória cada).
// O `effect()` do aparelho simula o effect() do SyncService: dispara
// notifyLocalChange() depois que o estado muda — inclusive quando a
// mudança veio do próprio sync (é esse eco que alimentava o loop H1).
import { emptySyncState, mergeSyncStates } from '../../out-tsc/tests/domain/sync/merge.js';
import { clearAllState } from '../../out-tsc/tests/domain/sync/tombstones.js';
import { HttpError } from '../../out-tsc/tests/domain/sync/join-flow.js';
import { SyncEngine } from '../../out-tsc/tests/application/sync/sync-engine.js';

export { HttpError };

export function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

export async function flushAll(times = 5) {
  for (let i = 0; i < times; i++) await flush();
}

export class FakeTimer {
  constructor() {
    this.now = 0;
    this.timers = new Map();
    this.nextId = 1;
  }
  setTimeout(fn, ms) {
    const id = this.nextId++;
    this.timers.set(id, { fn, at: this.now + ms });
    return id;
  }
  clearTimeout(id) {
    this.timers.delete(id);
  }
  /** Avança o relógio virtual, disparando os timers vencidos em ordem. */
  advance(ms) {
    const end = this.now + ms;
    for (;;) {
      let next = null;
      for (const [id, t] of this.timers) {
        if (t.at <= end && (!next || t.at < next.at)) next = { id, ...t };
      }
      if (!next) break;
      this.now = next.at;
      this.timers.delete(next.id);
      next.fn();
    }
    this.now = end;
  }
  get pending() {
    return this.timers.size;
  }
}

export class FakeServer {
  constructor() {
    this.couples = new Map(); // code -> { state, version, members }
    this.puts = 0;
    this.gets = 0;
    this.unchangedGets = 0; // pulls condicionais respondidos 304
    this.failNext = null; // erro a lançar na próxima chamada (ex.: HttpError 500)
    this.offline = false; // quando true, tudo falha com TypeError (rede)
    this.delayPut = null; // { promise, resolve } — PUT em voo até release()
    this.delayGet = null; // idem para o GET
  }

  /** Arma um PUT em voo: a próxima chamada fica esperando até release(). */
  armDelayPut() {
    let resolve;
    const promise = new Promise((r) => {
      resolve = r;
    });
    this.delayPut = { promise, resolve };
    return () => resolve();
  }

  /** Arma um GET em voo: a próxima chamada fica esperando até release(). */
  armDelayGet() {
    let resolve;
    const promise = new Promise((r) => {
      resolve = r;
    });
    this.delayGet = { promise, resolve };
    return () => resolve();
  }

  create(person) {
    // Um código distinto por central criada neste servidor.
    const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const code = `K7M2Q${alphabet[this.couples.size % alphabet.length]}`;
    const token = `token-${person}-${this.couples.size + 1}`;
    const coupleId = `couple-${this.couples.size + 1}`;
    this.couples.set(code, {
      id: coupleId,
      state: emptySyncState(),
      version: 0,
      members: new Map([[person, token]]),
    });
    return { code, token, coupleId };
  }

  join(code, person) {
    this.maybeFail();
    const couple = this.couples.get(code);
    if (!couple) throw new HttpError(404, 'central não encontrada');
    const token = `token-${person}-${couple.members.size + 1}`;
    couple.members.set(person, token);
    return { token, coupleId: couple.id };
  }

  tokenOwner(token) {
    for (const couple of this.couples.values()) {
      for (const [person, t] of couple.members) {
        if (t === token) return { couple, person };
      }
    }
    return null;
  }

  async get(token, version = null) {
    this.gets++;
    this.maybeFail();
    const found = this.tokenOwner(token);
    if (!found) throw new HttpError(401, 'não autorizado');
    if (this.delayGet) {
      const gate = this.delayGet;
      this.delayGet = null;
      await gate.promise;
    }
    // Pull condicional (performance/quota), espelho do Worker:
    // versão igual à atual = unchanged, sem mandar o estado.
    if (version !== null && version === found.couple.version) {
      this.unchangedGets++;
      return { kind: 'unchanged', version: found.couple.version };
    }
    return {
      kind: 'state',
      state: structuredClone(found.couple.state),
      version: found.couple.version,
    };
  }

  async put(token, state) {
    this.puts++;
    this.maybeFail();
    const found = this.tokenOwner(token);
    if (!found) throw new HttpError(401, 'não autorizado');
    if (this.delayPut) {
      const gate = this.delayPut;
      this.delayPut = null;
      await gate.promise;
    }
    const before = JSON.stringify(found.couple.state);
    found.couple.state = mergeSyncStates(state, found.couple.state);
    // Versão sobe só se o push mudou o estado (espelho do Worker).
    if (JSON.stringify(found.couple.state) !== before) found.couple.version++;
    return { state: structuredClone(found.couple.state), version: found.couple.version };
  }

  maybeFail() {
    if (this.offline) throw new TypeError('Failed to fetch');
    if (this.failNext) {
      const err = this.failNext;
      this.failNext = null;
      throw err;
    }
  }
}

let nextId = 1;

export function makeDevice(server, timer, person) {
  const store = emptySyncState();
  const device = {
    person,
    store,
    online: true,
    session: null,
    sessionExpired: false,
    engine: null,
    effect() {
      device.engine.notifyLocalChange();
    },
    create() {
      const { code, token, coupleId } = server.create(device.person);
      device.session = { code, token, person: device.person, coupleId };
      return code;
    },
    join(code) {
      const { token, coupleId } = server.join(code, device.person);
      device.session = { code, token, person: device.person, coupleId };
      return device.session;
    },
    addTitle(titleText) {
      const item = {
        id: `id-${nextId++}`,
        title: titleText,
        kind: 'filme',
        source: 'manual',
        wantedBy: [],
        status: 'quero',
        createdAt: timer.now,
      };
      store.titles = [item, ...store.titles];
      device.effect();
      return item;
    },
    toggleWanted(id) {
      store.titles = store.titles.map((t) =>
        t.id === id
          ? {
              ...t,
              wantedBy: t.wantedBy.includes(device.person)
                ? t.wantedBy.filter((p) => p !== device.person)
                : [...t.wantedBy, device.person],
              wantedAt: { ...(t.wantedAt ?? {}), [device.person]: timer.now },
              updatedAt: timer.now,
            }
          : t,
      );
      device.effect();
    },
    addAgenda(titleText, date) {
      const item = {
        id: `id-${nextId++}`,
        title: titleText,
        date,
        time: null,
        type: 'compromisso',
        createdAt: timer.now,
        updatedAt: timer.now,
        fieldAt: { title: timer.now, date: timer.now, time: timer.now, type: timer.now },
      };
      store.agenda = [item, ...store.agenda];
      device.effect();
      return item;
    },
    removeTitle(id) {
      store.titles = store.titles.filter((t) => t.id !== id);
      store.deleted = [...store.deleted, { id, kind: 'title', deletedAt: timer.now }];
      device.effect();
    },
    clearAll() {
      Object.assign(store, clearAllState(store, timer.now));
      device.effect();
    },
    leave() {
      device.engine.reset();
      device.session = null;
    },
  };
  device.engine = new SyncEngine({
    getState: () => ({ ...store }),
    applyState: (s) => {
      Object.assign(store, s);
    },
    transport: {
      // A sessão do aparelho usa `token`; a do attemptJoin (formato do
      // app/Worker) usa `memberToken` — o transporte aceita os dois.
      get: (version) =>
        server.get(device.session?.token ?? device.session?.memberToken, version),
      put: (state) => server.put(device.session?.token ?? device.session?.memberToken, state),
    },
    timer,
    now: () => timer.now,
    isOnline: () => device.online,
    onSessionInvalid: () => {
      device.sessionExpired = true;
      device.session = null;
    },
  });
  return device;
}

/** Avança o tempo virtual e deixa as promises do motor assentarem. */
export async function advanceAndFlush(timer, ms) {
  timer.advance(ms);
  await flushAll();
}
