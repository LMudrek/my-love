// Portas + adaptadores da F1 hexagonal (T10–T13): storage em memória,
// HTTP do Worker com fetch mockado (timeout, 401 tipado, base URL,
// correlation id, telemetria) e busca com fallback real.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LocalStorageTitleRepository } from '../../out-tsc/tests/infrastructure/storage/local-storage-title.repository.js';
import { LocalStorageSessionStore } from '../../out-tsc/tests/infrastructure/storage/local-storage-session.store.js';
import { CryptoIdGenerator } from '../../out-tsc/tests/infrastructure/system/crypto-id.generator.js';
import { WorkerHttpClient } from '../../out-tsc/tests/infrastructure/http/worker-http-client.js';
import { WorkerSyncAdapter } from '../../out-tsc/tests/infrastructure/http/worker-sync.adapter.js';
import { WorkerCoupleAdapter } from '../../out-tsc/tests/infrastructure/http/worker-couple.adapter.js';
import { HttpError } from '../../out-tsc/tests/infrastructure/http/http-errors.js';
import { FallbackSearchAdapter } from '../../out-tsc/tests/infrastructure/search/fallback-search.adapter.js';

function memoryStorage() {
  const map = new Map();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

describe('adaptadores de storage (T11)', () => {
  it('estado salva e carrega na mesma chave de sempre', () => {
    const storage = memoryStorage();
    const repo = new LocalStorageTitleRepository(storage);
    assert.deepEqual(repo.loadState(), { titles: [], roles: [], agenda: [], wedding: [], vendors: [], trips: [], incomes: [], expenses: [], wishes: [], market: [], deleted: [] });
    const state = {
      titles: [
        {
          id: 't1', title: 'Duna 2', kind: 'filme', source: 'manual',
          wantedBy: ['leonardo'], status: 'quero', createdAt: 1,
        },
      ],
      roles: [],
      deleted: [{ id: 't0', kind: 'title', deletedAt: 2 }],
    };
    repo.saveState(state);
    assert.ok(storage.map.has('central-do-casal-mvp1-v1'));
    // Estado no formato antigo carrega como V2, coleções novas vazias.
    assert.deepEqual(repo.loadState(), {
      ...state,
      agenda: [], wedding: [], vendors: [], trips: [],
      incomes: [], expenses: [], wishes: [], market: [],
    });
  });

  it('sessão salva, carrega e limpa; corrompida vira null', () => {
    const storage = memoryStorage();
    const store = new LocalStorageSessionStore(storage);
    assert.equal(store.load(), null);
    const session = { coupleId: 'c', memberToken: 't', person: 'julia', code: 'ABCD2345' };
    store.save(session);
    assert.deepEqual(store.load(), session);
    store.clear();
    assert.equal(store.load(), null);
    storage.setItem('central-do-casal-couple-v1', 'lixo');
    assert.equal(store.load(), null);
  });

  it('storage que lança não quebra leitura nem escrita', () => {
    const broken = {
      getItem: () => { throw new Error('sem storage'); },
      setItem: () => { throw new Error('cheio'); },
      removeItem: () => { throw new Error('sem storage'); },
    };
    const repo = new LocalStorageTitleRepository(broken);
    assert.deepEqual(repo.loadState(), { titles: [], roles: [], agenda: [], wedding: [], vendors: [], trips: [], incomes: [], expenses: [], wishes: [], market: [], deleted: [] });
    repo.saveState({ titles: [], roles: [], agenda: [], wedding: [], vendors: [], trips: [], incomes: [], expenses: [], wishes: [], market: [], deleted: [] });
    const store = new LocalStorageSessionStore(broken);
    assert.equal(store.load(), null);
    store.save({ coupleId: 'c', memberToken: 't', person: 'julia', code: 'ABCD2345' });
    store.clear();
  });

  it('ids são únicos e não-vazios', () => {
    const ids = new CryptoIdGenerator();
    const a = ids.newId();
    const b = ids.newId();
    assert.ok(a.length > 0);
    assert.notEqual(a, b);
  });
});

describe('adaptadores HTTP do Worker (T12)', () => {
  function fakeResponse(status, json) {
    return { ok: status >= 200 && status < 300, status, json: async () => json };
  }

  it('sync pull/push e couple create/join/regenerate nas rotas certas', async () => {
    const calls = [];
    const http = new WorkerHttpClient({
      baseUrl: 'https://worker.test/',
      getToken: () => 'token-1',
      newCorrelationId: () => 'cid-1',
      fetchFn: async (url, opts) => {
        calls.push({ url, method: opts.method, auth: opts.headers.Authorization, body: opts.body });
        return fakeResponse(200, { ok: true });
      },
    });
    await new WorkerSyncAdapter(http).pull(null);
    await new WorkerSyncAdapter(http).push({ titles: [], roles: [], deleted: [] });
    await new WorkerCoupleAdapter(http).create('leonardo');
    await new WorkerCoupleAdapter(http).join('ABCD2345', 'julia');
    await new WorkerCoupleAdapter(http).regenerateCode();
    assert.deepEqual(
      calls.map((c) => `${c.method} ${c.url}`),
      [
        'GET https://worker.test/api/sync?cid=cid-1',
        'PUT https://worker.test/api/sync?cid=cid-1',
        'POST https://worker.test/api/couple?cid=cid-1',
        'POST https://worker.test/api/couple/join?cid=cid-1',
        'POST https://worker.test/api/couple/regenerate-code?cid=cid-1',
      ],
    );
    assert.ok(calls.every((c) => c.auth === 'Bearer token-1'));
    assert.equal(calls[3].body, JSON.stringify({ code: 'ABCD2345', person: 'julia' }));
  });

  it('tokens MCP: emitir/listar/revogar nas rotas certas, 204 sem corpo', async () => {
    const calls = [];
    const http = new WorkerHttpClient({
      baseUrl: 'https://worker.test',
      getToken: () => 'token-1',
      newCorrelationId: () => 'cid-mcp',
      fetchFn: async (url, opts) => {
        calls.push({ url, method: opts.method, body: opts.body });
        if (opts.method === 'DELETE') {
          return {
            ok: true,
            status: 204,
            json: async () => {
              throw new Error('204 não tem corpo');
            },
          };
        }
        if (opts.method === 'GET') return fakeResponse(200, { tokens: [{ id: 't1' }] });
        return fakeResponse(201, { id: 't1', token: 'mcp_x' });
      },
    });
    const adapter = new WorkerCoupleAdapter(http);
    const created = await adapter.createMcpToken({
      label: 'Muse do Leo',
      scopes: ['leitura'],
      validityDays: 30,
    });
    assert.equal(created.token, 'mcp_x');
    assert.deepEqual(await adapter.listMcpTokens(), [{ id: 't1' }]);
    await adapter.revokeMcpToken('t1');
    assert.deepEqual(
      calls.map((c) => `${c.method} ${c.url}`),
      [
        'POST https://worker.test/api/mcp-tokens?cid=cid-mcp',
        'GET https://worker.test/api/mcp-tokens?cid=cid-mcp',
        'DELETE https://worker.test/api/mcp-tokens/t1?cid=cid-mcp',
      ],
    );
    assert.equal(
      calls[0].body,
      JSON.stringify({ label: 'Muse do Leo', scopes: ['leitura'], validityDays: 30 }),
    );
  });

  it('401 vira HttpError com status e registra telemetria de falha', async () => {
    const failures = [];
    const http = new WorkerHttpClient({
      baseUrl: 'https://worker.test',
      getToken: () => null,
      newCorrelationId: () => 'cid-2',
      onFailure: (method, path, detail, cid) => failures.push({ method, path, detail, cid }),
      fetchFn: async () => fakeResponse(401, { error: 'não autorizado' }),
    });
    await assert.rejects(
      () => new WorkerSyncAdapter(http).pull(null),
      (err) => err instanceof HttpError && err.status === 401,
    );
    assert.deepEqual(failures, [
      { method: 'GET', path: '/api/sync', detail: 'HTTP 401', cid: 'cid-2' },
    ]);
  });

  it('timeout aborta e propaga AbortError', async () => {
    const http = new WorkerHttpClient({
      baseUrl: 'https://worker.test',
      getToken: () => null,
      timeoutMs: 10,
      fetchFn: (url, opts) =>
        new Promise((_, reject) => {
          opts.signal.addEventListener('abort', () => {
            const err = new Error('abortado');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    });
    await assert.rejects(
      () => new WorkerSyncAdapter(http).pull(null),
      (err) => err.name === 'AbortError',
    );
  });

  it('sucesso com sessão dispara onSuccess (flush de telemetria)', async () => {
    const successes = [];
    const http = new WorkerHttpClient({
      baseUrl: 'https://worker.test',
      getToken: () => 'token-9',
      onSuccess: (token) => successes.push(token),
      fetchFn: async () => fakeResponse(200, { titles: [], roles: [], deleted: [] }),
    });
    await new WorkerSyncAdapter(http).pull(null);
    assert.deepEqual(successes, ['token-9']);
  });
});

describe('busca com fallback (T13)', () => {
  const provider = (name, kinds, impl) => ({ name, kinds, search: impl });
  const result = [{ externalId: 'x:1', title: 'Série', kind: 'serie', source: 'tvmaze' }];

  it('primeiro provedor falha, segundo responde e vale', async () => {
    const fallback = new FallbackSearchAdapter([
      provider('a', ['serie'], async () => { throw new Error('a fora'); }),
      provider('b', ['serie'], async () => result),
    ]);
    assert.deepEqual(await fallback.search('serie', 'serie'), result);
  });

  it('resultado vazio não é falha: não tenta o próximo', async () => {
    let triedSecond = false;
    const fallback = new FallbackSearchAdapter([
      provider('a', ['serie'], async () => []),
      provider('b', ['serie'], async () => { triedSecond = true; return result; }),
    ]);
    assert.deepEqual(await fallback.search('nada', 'serie'), []);
    assert.equal(triedSecond, false);
  });

  it('todos falham: relança o último erro (UI mostra alerta)', async () => {
    const fallback = new FallbackSearchAdapter([
      provider('a', ['serie'], async () => { throw new Error('a fora'); }),
      provider('b', ['serie'], async () => { throw new Error('b fora'); }),
    ]);
    await assert.rejects(() => fallback.search('serie', 'serie'), /b fora/);
  });

  it('sem provedor para o tipo devolve [] (filme sem TMDB)', async () => {
    const fallback = new FallbackSearchAdapter([
      provider('tvmaze', ['serie'], async () => result),
    ]);
    assert.deepEqual(await fallback.search('filme', 'filme'), []);
  });
});
