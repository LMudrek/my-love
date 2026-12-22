// Testes de contrato HTTP contra o Worker live (node:test + fetch).
// Só endpoints públicos, sem token da Cloudflare. Cada teste cria a sua
// própria central descartável no D1 live (volume desprezível).
// Roda com `npm run test:contract` (e `npm test`).
// WORKER_URL pode ser sobrescrito por env.
import { after, describe, it, test  } from 'node:test';
import { resolveContractTarget } from '../support/contract-target.mjs';
import assert from 'node:assert/strict';
import { SKIP_OLD_WORKER } from './probe-worker.mjs';

const target = await resolveContractTarget({ probe: true });
const WORKER_URL = target.url;
after(() => target.close());

// O Worker novo gera código de 8 caracteres (REQ-SEC-03); o antigo, de 6.
// O helper createCouple aceita os dois para os testes antigos passarem
// em qualquer Worker; o tamanho 8 tem um teste dedicado, que só roda no
// Worker novo (probe do topo).
const CODE_RE = /^[A-HJ-NP-Z2-9]{6,8}$/;
const CODE_RE_8 = /^[A-HJ-NP-Z2-9]{8}$/;

// Probe (1 create descartável): detecta Worker novo x antigo.
const IS_NEW_WORKER = target.isNewWorker;

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${WORKER_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

/** Cria uma central nova e devolve { coupleId, code, token }. */
async function createCouple(person = 'leonardo') {
  const { status, json } = await call('/api/couple', { method: 'POST', body: { person } });
  assert.equal(status, 201, `criar central deveria dar 201, deu ${status}: ${JSON.stringify(json)}`);
  assert.match(json.code, CODE_RE);
  assert.equal(typeof json.coupleId, 'string');
  assert.equal(typeof json.memberToken, 'string');
  return { coupleId: json.coupleId, code: json.code, token: json.memberToken };
}

function title(id, partial = {}) {
  return {
    id,
    title: 'Duna 2',
    kind: 'filme',
    source: 'manual',
    wantedBy: [],
    status: 'quero',
    createdAt: 1000,
    ...partial,
  };
}

describe('contrato do Worker live', () => {
  it('GET /api/health responde ok + d1 ok', async () => {
    const { status, json } = await call('/api/health');
    assert.equal(status, 200);
    assert.equal(json.ok, true);
    // d1/version chegam com o deploy da fase Observability; antes dele
    // o Worker live responde só {ok:true} e o teste não pode barrar o
    // próprio PR que publica a mudança. Depois do deploy, d1 é 'ok'.
    if (json.d1 !== undefined) assert.equal(json.d1, 'ok');
  });

  it('GET /api/sync sem token responde 401 (REQ-07)', async () => {
    const { status } = await call('/api/sync');
    assert.equal(status, 401);
  });

  it('GET /api/sync com token inválido responde 401', async () => {
    const { status } = await call('/api/sync', { token: 'token-que-nao-existe' });
    assert.equal(status, 401);
  });

  // Só no Worker novo (REQ-SEC-03): no antigo o código tem 6 caracteres
  // e este teste é pulado pelo probe do topo, não falhado.
  it(
    'POST /api/couple cria central e devolve código de 8 caracteres (REQ-02, REQ-SEC-03)',
    { skip: !IS_NEW_WORKER ? SKIP_OLD_WORKER : false },
    async () => {
      const { code } = await createCouple();
      assert.match(code, CODE_RE_8);
      assert.doesNotMatch(code, /[01IOl]/);
    },
  );

  it('POST /api/couple com person inválido responde 400', async () => {
    const { status } = await call('/api/couple', { method: 'POST', body: { person: 'bob' } });
    assert.equal(status, 400);
  });

  it('POST /api/couple/join com código válido entra e GET /api/sync lê a central (REQ-03)', async () => {
    const { code } = await createCouple('leonardo');
    const joined = await call('/api/couple/join', {
      method: 'POST',
      body: { code, person: 'julia' },
    });
    assert.equal(joined.status, 200);
    assert.equal(typeof joined.json.memberToken, 'string');
    const sync = await call('/api/sync', { token: joined.json.memberToken });
    assert.equal(sync.status, 200);
    // SyncStateV2 (F3): central nova nasce com todas as coleções vazias.
    assert.deepEqual(sync.json, {
      titles: [], roles: [], agenda: [], wedding: [], vendors: [], trips: [],
      incomes: [], expenses: [], wishes: [], market: [], deleted: [],
    });
  });

  it('join normaliza código em minúsculas (REQ-03)', async () => {
    const { code } = await createCouple('leonardo');
    const { status } = await call('/api/couple/join', {
      method: 'POST',
      body: { code: code.toLowerCase(), person: 'julia' },
    });
    assert.equal(status, 200);
  });

  it('join com código inexistente responde 404 "central não encontrada" (REQ-08)', async () => {
    const { status, json } = await call('/api/couple/join', {
      method: 'POST',
      body: { code: 'ZZZZZZ', person: 'julia' },
    });
    assert.equal(status, 404);
    assert.equal(json.error, 'central não encontrada');
  });

  it('ciclo A→B: A marca um título, B vê a marcação após o pull (REQ-04)', async () => {
    const a = await createCouple('leonardo');
    const b = await call('/api/couple/join', {
      method: 'POST',
      body: { code: a.code, person: 'julia' },
    });
    assert.equal(b.status, 200);
    const put = await call('/api/sync', {
      method: 'PUT',
      token: a.token,
      body: {
        titles: [title('t1', { wantedBy: ['leonardo'], updatedAt: 2000 })],
        roles: [],
        deleted: [],
      },
    });
    assert.equal(put.status, 200);
    const read = await call('/api/sync', { token: b.json.memberToken });
    assert.equal(read.status, 200);
    assert.deepEqual(
      read.json.titles.map((t) => t.id),
      ['t1'],
    );
    assert.deepEqual(read.json.titles[0].wantedBy, ['leonardo']);
  });

  it('exclusão com tombstone: some nos dois lados e não volta no push seguinte (REQ-06)', async () => {
    const a = await createCouple('leonardo');
    const b = await call('/api/couple/join', {
      method: 'POST',
      body: { code: a.code, person: 'julia' },
    });
    const bToken = b.json.memberToken;
    // A cria o título; B lê e confirma que o vê.
    await call('/api/sync', {
      method: 'PUT',
      token: a.token,
      body: { titles: [title('t1', { updatedAt: 2000 })], roles: [], deleted: [] },
    });
    const before = await call('/api/sync', { token: bToken });
    assert.deepEqual(
      before.json.titles.map((t) => t.id),
      ['t1'],
    );
    // A apaga (tombstone) e faz push; B faz pull e não vê mais.
    const afterDelete = await call('/api/sync', {
      method: 'PUT',
      token: a.token,
      body: { titles: [], roles: [], deleted: [{ id: 't1', kind: 'title', deletedAt: 3000 }] },
    });
    assert.equal(afterDelete.status, 200);
    assert.deepEqual(afterDelete.json.titles, []);
    const bRead = await call('/api/sync', { token: bToken });
    assert.deepEqual(bRead.json.titles, []);
    // B faz push do estado que leu (sem o item, com o tombstone) e o item
    // continua ausente em A.
    await call('/api/sync', { method: 'PUT', token: bToken, body: bRead.json });
    const aRead = await call('/api/sync', { token: a.token });
    assert.deepEqual(aRead.json.titles, []);
  });

  it('PUT /api/sync com estado inválido responde 400', async () => {
    const a = await createCouple('leonardo');
    const { status } = await call('/api/sync', {
      method: 'PUT',
      token: a.token,
      body: { titles: 'não-é-um-array', roles: [], deleted: [] },
    });
    assert.equal(status, 400);
  });

  // ---- B5/B6 — habilitados após o deploy do Worker novo (06/12/2026) ----
  test(
    'B5: entrar com a mesma person num 2º aparelho NÃO invalida o token do 1º',
    async () => {
      const a = await createCouple('leonardo');
      const again = await call('/api/couple/join', {
        method: 'POST',
        body: { code: a.code, person: 'leonardo' },
      });
      assert.equal(again.status, 200);
      const stillOk = await call('/api/sync', { token: a.token });
      assert.equal(stillOk.status, 200);
    },
  );

  test(
    'B6: merge por campo no Worker — nota de A + voto de B sobrevivem',
    async () => {
      const a = await createCouple('leonardo');
      const b = await call('/api/couple/join', {
        method: 'POST',
        body: { code: a.code, person: 'julia' },
      });
      const bToken = b.json.memberToken;
      await call('/api/sync', {
        method: 'PUT',
        token: a.token,
        body: {
          titles: [title('t1', { ratingLeonardo: 5, updatedAt: 2000 })],
          roles: [],
          deleted: [],
        },
      });
      const merged = await call('/api/sync', {
        method: 'PUT',
        token: bToken,
        body: {
          titles: [title('t1', { wantedBy: ['julia'], updatedAt: 3000 })],
          roles: [],
          deleted: [],
        },
      });
      assert.equal(merged.status, 200);
      assert.equal(merged.json.titles[0].ratingLeonardo, 5);
      assert.deepEqual(merged.json.titles[0].wantedBy, ['julia']);
    },
  );
});
