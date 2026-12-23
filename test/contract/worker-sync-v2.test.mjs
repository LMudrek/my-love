// Contrato do SyncStateV2 no Worker live (F3): coleções novas,
// cliente antigo não apaga módulo novo, merge por campo com fieldAt,
// tombstones de kinds novos, validação por coleção e tetos.
//
// Contra o Worker ANTIGO (antes do deploy da F3) estes testes pulam
// sozinhos pelo probe — o CI do PR que traz o V2 roda contra o Worker
// live antigo e não pode travar o deploy que o atualiza (deadlock
// conhecido do probe-worker.mjs). Depois do deploy, ativam sozinhos.
// Cada teste cria centrais descartáveis próprias; nunca a do casal.
import { after, describe, it  } from 'node:test';
import { resolveContractTarget } from '../support/contract-target.mjs';
import assert from 'node:assert/strict';

const target = await resolveContractTarget();
const WORKER_URL = target.url;
after(() => target.close());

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

async function createCouple(person = 'leonardo') {
  const { status, json } = await call('/api/couple', { method: 'POST', body: { person } });
  assert.equal(status, 201, `criar central: ${status} ${JSON.stringify(json)}`);
  return { code: json.code, token: json.memberToken };
}

async function joinCouple(code, person) {
  const { status, json } = await call('/api/couple/join', {
    method: 'POST',
    body: { code, person },
  });
  assert.equal(status, 200, `join: ${status} ${JSON.stringify(json)}`);
  return json.memberToken;
}

async function putSync(token, state) {
  const { status, json } = await call('/api/sync', { method: 'PUT', token, body: state });
  assert.equal(status, 200, `PUT /api/sync: ${status} ${JSON.stringify(json)}`);
  return json;
}

async function getSync(token) {
  const { status, json } = await call('/api/sync', { token });
  assert.equal(status, 200, `GET /api/sync: ${status}`);
  return json;
}

function agenda(id = 'a1', partial = {}) {
  return {
    id,
    title: 'Dentista',
    date: '2026-12-24',
    time: '10:00',
    type: 'compromisso',
    createdAt: 1000,
    updatedAt: 1000,
    fieldAt: { title: 1000, date: 1000, time: 1000, type: 1000 },
    ...partial,
  };
}

function emptyV2(partial = {}) {
  return {
    titles: [],
    roles: [],
    agenda: [],
    wedding: [],
    vendors: [],
    trips: [],
    incomes: [],
    expenses: [],
    wishes: [],
    market: [],
    deleted: [],
    ...partial,
  };
}

// Probe V2: cria uma central descartável e tenta gravar agenda. Worker
// antigo ignora a coleção (GET sem agenda) → pula; 429 também prova
// Worker novo com rate limit, mas sem V2 confirmado não dá para rodar.
const probe = await (async () => {
  const { status, json } = await call('/api/couple', {
    method: 'POST',
    body: { person: 'leonardo' },
  });
  if (status !== 201) return false;
  const put = await call('/api/sync', {
    method: 'PUT',
    token: json.memberToken,
    body: emptyV2({ agenda: [agenda('probe-1')] }),
  });
  const isV2 = put.status === 200 && Array.isArray(put.json.agenda) && put.json.agenda.length === 1;
  console.log(
    `[probe] Worker ${WORKER_URL}: SyncStateV2 ${isV2 ? 'ATIVO' : 'ainda não (testes V2 pulados até o deploy)'}`,
  );
  return isV2;
})();
const SKIP = !probe ? 'Worker ainda sem SyncStateV2 — aguardando deploy da F3' : false;

describe('contrato SyncStateV2 (F3)', () => {
  it('coleções novas gravam e leem de volta nos dois membros', { skip: SKIP }, async () => {
    const a = await createCouple();
    const bToken = await joinCouple(a.code, 'julia');
    await putSync(
      a.token,
      emptyV2({
        agenda: [agenda()],
        wedding: [{ id: 'casamento-data', date: '2028-08-19', createdAt: 1000, updatedAt: 1000, fieldAt: { date: 1000 } }],
        vendors: [
          {
            id: 'v1', name: 'Foto', service: '', contact: '', totalBRL: 16000, paidBRL: 4800,
            dueDate: '2028-07-19', notes: '', status: 'fechado', createdAt: 1000, updatedAt: 1000,
          },
        ],
      }),
    );
    const read = await getSync(bToken);
    assert.equal(read.agenda[0].title, 'Dentista');
    assert.equal(read.wedding[0].date, '2028-08-19');
    assert.equal(read.vendors[0].name, 'Foto');
    assert.deepEqual(read.market, []);
  });

  it('cliente antigo (PUT sem coleções novas) NÃO apaga módulo novo', { skip: SKIP }, async () => {
    const a = await createCouple();
    const bToken = await joinCouple(a.code, 'julia');
    await putSync(a.token, emptyV2({ agenda: [agenda()] }));
    // PUT no formato do MVP 1: só titles/roles/deleted.
    const merged = await putSync(bToken, {
      titles: [
        {
          id: 't1', title: 'Duna 2', kind: 'filme', source: 'manual',
          wantedBy: [], status: 'quero', createdAt: 2000, updatedAt: 2000,
        },
      ],
      roles: [],
      deleted: [],
    });
    assert.equal(merged.agenda.length, 1, 'agenda sobrevive ao PUT antigo');
    const read = await getSync(a.token);
    assert.equal(read.agenda.length, 1);
    assert.equal(read.titles.length, 1);
  });

  it('merge concorrente por campo (fieldAt) e limpar com null propaga', { skip: SKIP }, async () => {
    const a = await createCouple();
    const bToken = await joinCouple(a.code, 'julia');
    const base = {
      id: 'renda-2026-12', month: '2026-12', incomeJuliaBRL: 100, incomeLeonardoBRL: 200,
      savedTogetherBRL: 50, createdAt: 1000, updatedAt: 1000,
      fieldAt: { month: 1000, incomeJuliaBRL: 1000, incomeLeonardoBRL: 1000, savedTogetherBRL: 1000 },
    };
    await putSync(a.token, emptyV2({ incomes: [base] }));
    // A edita só a renda dele; B (base defasada) edita só a dela e limpa o guardado.
    await putSync(
      a.token,
      emptyV2({
        incomes: [
          { ...base, incomeLeonardoBRL: 250, updatedAt: 3000, fieldAt: { ...base.fieldAt, incomeLeonardoBRL: 3000 } },
        ],
      }),
    );
    const merged = await putSync(
      bToken,
      emptyV2({
        incomes: [
          {
            ...base, incomeJuliaBRL: 150, savedTogetherBRL: null, updatedAt: 2000,
            fieldAt: { ...base.fieldAt, incomeJuliaBRL: 2000, savedTogetherBRL: 2000 },
          },
        ],
      }),
    );
    assert.equal(merged.incomes.length, 1);
    assert.equal(merged.incomes[0].incomeLeonardoBRL, 250);
    assert.equal(merged.incomes[0].incomeJuliaBRL, 150);
    assert.equal(merged.incomes[0].savedTogetherBRL, null);
  });

  it('tombstone de kind novo apaga e não ressuscita; apagar tudo propaga', { skip: SKIP }, async () => {
    const a = await createCouple();
    const bToken = await joinCouple(a.code, 'julia');
    await putSync(a.token, emptyV2({ agenda: [agenda()] }));
    await putSync(
      a.token,
      emptyV2({ deleted: [{ id: 'a1', kind: 'agenda', deletedAt: 5000 }] }),
    );
    // B reenvia a cópia antiga: continua apagado.
    const merged = await putSync(bToken, emptyV2({ agenda: [agenda()] }));
    assert.deepEqual(merged.agenda, []);
    assert.deepEqual((await getSync(a.token)).agenda, []);
  });

  it('validação por coleção: item inválido é descartado, o resto salva', { skip: SKIP }, async () => {
    const a = await createCouple();
    const merged = await putSync(
      a.token,
      emptyV2({
        agenda: [agenda(), agenda('bad', { date: '2026-02-30' }), agenda('bad2', { type: 'inventado' })],
        wedding: [{ id: 'outro', date: '2028-08-19', createdAt: 1000 }],
        wishes: [
          {
            id: 'w1', title: 'Livro', who: 'julia', priceBRL: 50,
            link: 'javascript:alert(1)', status: 'quero', createdAt: 1000,
          },
        ],
        expenses: [
          { id: 'e1', title: 'Mercado', amountBRL: -10, date: '2026-12-21', who: 'casal', createdAt: 1000 },
        ],
        deleted: [{ id: 'x', kind: 'inventado', deletedAt: 1 }],
      }),
    );
    assert.deepEqual(merged.agenda.map((i) => i.id), ['a1']);
    assert.deepEqual(merged.wedding, []);
    assert.deepEqual(merged.wishes, []);
    assert.deepEqual(merged.expenses, []);
    assert.deepEqual(merged.deleted, []);
  });

  it('teto por coleção: 301 compromissos → 413', { skip: SKIP }, async () => {
    const a = await createCouple();
    const many = Array.from({ length: 301 }, (_, i) => agenda(`a${i}`));
    const { status } = await call('/api/sync', {
      method: 'PUT',
      token: a.token,
      body: emptyV2({ agenda: many }),
    });
    assert.equal(status, 413);
  });
});
