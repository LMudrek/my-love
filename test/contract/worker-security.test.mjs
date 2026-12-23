// Testes de contrato de SEGURANÇA do Worker (T24 — REQ-SEC-02, REQ-SEC-04,
// REQ-SEC-06, REQ-SEC-08).
// - Token expirado → 401; renovação deslizante (expires_at avança a cada
//   uso autenticado); origem fora da allowlist não recebe o header CORS;
//   PUT com 201 títulos ou corpo > 256 KB → 413; campo fora da allowlist
//   é descartado, o resto é salvo.
// - Os testes que manipulam o D1 (token expirado, renovação) SÓ rodam
//   contra o Worker LOCAL (`wrangler d1 execute --local`): contra o
//   Worker live não há acesso ao banco — eles são pulados lá.
// - Os demais testes (CORS, 413, allowlist) só existem no Worker NOVO:
//   contra o Worker live ANTIGO (sem a T24) eles são pulados pelo probe
//   do topo (test/contract/probe-worker.mjs) e se ativam sozinhos no
//   próximo run do CI após o deploy — sem eles o `test.yml` ficaria
//   vermelho e o deploy nunca aconteceria (deadlock).
// WORKER_URL pode ser sobrescrito por env.
import { after, describe, test  } from 'node:test';
import { resolveContractTarget } from '../support/contract-target.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { SKIP_OLD_WORKER } from './probe-worker.mjs';

const target = await resolveContractTarget({ probe: true });
const WORKER_URL = target.url;
after(() => target.close());
// Manipulação direta do banco só no alvo local (target.db);
// no modo live não há acesso ao D1 e esses testes pulam.
const IS_LOCAL = !target.live;

// O Worker novo gera código de 8 caracteres; o antigo, de 6. O helper
// createCouple aceita os dois — o tamanho 8 é coberto pelo teste
// dedicado em worker.test.mjs.
const CODE_RE = /^[A-HJ-NP-Z2-9]{6,8}$/;

// Probe (1 create descartável): detecta Worker novo x antigo.
const IS_NEW_WORKER = target.isNewWorker;
const ALLOWED_ORIGIN = 'https://my-love-4kk.pages.dev';
const EVIL_ORIGIN = 'https://site-malicioso.example';

async function call(path, { method = 'GET', token, body, origin, rawBody } = {}) {
  const res = await fetch(`${WORKER_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(origin ? { Origin: origin } : {}),
    },
    body: rawBody !== undefined ? rawBody : body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json, headers: res.headers };
}

/** Cria uma central nova e devolve { coupleId, code, token }. */
async function createCouple(person = 'leonardo') {
  const { status, json } = await call('/api/couple', { method: 'POST', body: { person } });
  assert.equal(status, 201, `criar central deveria dar 201, deu ${status}: ${JSON.stringify(json)}`);
  assert.match(json.code, CODE_RE);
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

/** Roda SQL direto no banco do alvo local (só com IS_LOCAL). */
function d1(sql) {
  if (/^\s*select/i.test(sql)) return target.db.prepare(sql).all();
  target.db.prepare(sql).run();
  return [];
}

const sha256Hex = (text) => createHash('sha256').update(text).digest('hex');

describe('segurança do Worker (T24)', () => {
  test('token expirado → 401', { skip: !IS_LOCAL }, async () => {
    const { token } = await createCouple();
    // Forja a expiração: o teste controla o Worker local, então ajusta
    // expires_at no passado direto no D1 local.
    d1(`UPDATE couple_members SET expires_at = 1 WHERE token_hash = '${sha256Hex(token)}';`);
    const { status } = await call('/api/sync', { token });
    assert.equal(status, 401);
  });

  test(
    'renovação deslizante: expires_at avança no uso autenticado após 1h',
    { skip: !IS_LOCAL },
    async () => {
      const { token } = await createCouple();
      const hash = sha256Hex(token);
      await call('/api/sync', { token });
      const before = d1(
        `SELECT expires_at AS expiresAt FROM couple_members WHERE token_hash = '${hash}';`,
      )[0].expiresAt;
      // Fase performance: a renovação deslizante escreve no máximo
      // 1x/hora por token (auth não escreve por request). Forja o
      // last_seen_at velho para provar que, passado esse intervalo,
      // o uso autenticado renova o expires_at.
      d1(`UPDATE couple_members SET last_seen_at = 1 WHERE token_hash = '${hash}';`);
      await call('/api/sync', { token });
      const after = d1(
        `SELECT expires_at AS expiresAt, last_seen_at AS lastSeenAt, last_ip AS lastIp FROM couple_members WHERE token_hash = '${hash}';`,
      )[0];
      assert.ok(after.expiresAt > before, `expires_at deveria avançar: ${before} → ${after.expiresAt}`);
      assert.ok(after.lastSeenAt > 0, 'last_seen_at deveria estar preenchido');
      assert.equal(typeof after.lastIp, 'string');
    },
  );

  // Mitigações SEC (T24): só existem no Worker novo. Cada teste é pulado
  // no Worker antigo pelo probe do topo e se ativa sozinho após o deploy
  // — sem pular, o `test.yml` ficaria vermelho e o deploy nunca aconteceria
  // (deadlock). Nenhuma asserção foi afrouxada.
  test('origem fora da allowlist NÃO recebe Access-Control-Allow-Origin', { skip: !IS_NEW_WORKER ? SKIP_OLD_WORKER : false }, async () => {
    const { headers } = await call('/api/health', { origin: EVIL_ORIGIN });
    assert.equal(headers.get('access-control-allow-origin'), null);
  });

  test('origem na allowlist recebe Access-Control-Allow-Origin com a própria origem', { skip: !IS_NEW_WORKER ? SKIP_OLD_WORKER : false }, async () => {
    const { headers } = await call('/api/health', { origin: ALLOWED_ORIGIN });
    assert.equal(headers.get('access-control-allow-origin'), ALLOWED_ORIGIN);
  });

  test('preflight de origem fora da allowlist NÃO autoriza Authorization', { skip: !IS_NEW_WORKER ? SKIP_OLD_WORKER : false }, async () => {
    const res = await fetch(`${WORKER_URL}/api/sync`, {
      method: 'OPTIONS',
      headers: {
        Origin: EVIL_ORIGIN,
        'Access-Control-Request-Method': 'PUT',
        'Access-Control-Request-Headers': 'Authorization',
      },
    });
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal(res.headers.get('access-control-allow-headers'), null);
  });

  test('PUT /api/sync com 201 títulos → 413', { skip: !IS_NEW_WORKER ? SKIP_OLD_WORKER : false }, async () => {
    const { token } = await createCouple();
    const titles = Array.from({ length: 201 }, (_, i) => title(`t${i}`));
    const { status } = await call('/api/sync', {
      method: 'PUT',
      token,
      body: { titles, roles: [], deleted: [] },
    });
    assert.equal(status, 413);
  });

  test('PUT /api/sync com corpo acima de 256 KB → 413', { skip: !IS_NEW_WORKER ? SKIP_OLD_WORKER : false }, async () => {
    const { token } = await createCouple();
    const big = title('t1', { synopsis: 'x'.repeat(300 * 1024) });
    const { status } = await call('/api/sync', {
      method: 'PUT',
      token,
      body: { titles: [big], roles: [], deleted: [] },
    });
    assert.equal(status, 413);
  });

  test('PUT /api/sync com campo fora da allowlist → campo descartado, resto salvo', { skip: !IS_NEW_WORKER ? SKIP_OLD_WORKER : false }, async () => {
    const { token } = await createCouple();
    // O `__proto__` precisa vir do JSON.parse (um literal `{__proto__: ...}`
    // em JS mudaria o protótipo em vez de criar a chave).
    const body = JSON.parse(
      '{"titles":[{"id":"t1","title":"Duna 2","kind":"filme","source":"manual","wantedBy":[],"status":"quero","createdAt":1000,"campoInventado":"lixo","__proto__":{"poluido":true}}],"roles":[],"deleted":[]}',
    );
    const put = await call('/api/sync', { method: 'PUT', token, body });
    assert.equal(put.status, 200);
    assert.equal(put.json.titles[0].campoInventado, undefined);
    assert.equal(put.json.titles[0].title, 'Duna 2');
    const read = await call('/api/sync', { token });
    assert.equal(read.json.titles[0].campoInventado, undefined);
    assert.equal(read.json.titles[0].title, 'Duna 2');
    assert.equal({}.poluido, undefined);
  });
});
