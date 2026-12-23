// Testes de contrato do RATE LIMIT do Worker (T23 — REQ-SEC-01, REQ-SEC-03).
// RODA POR ÚLTIMO: o nome `zz-` + `--test-concurrency=1` no script
// `test:contract` garantem que este arquivo é o último da suíte, porque
// ele consome o orçamento de creates/joins do IP (localhost ou o IP da
// máquina do CI). Ordem alfabética dos arquivos: smoke < worker-merge <
// worker-security < worker < zz-rate-limit.
//
// Limites (AD-015): 50 creates/hora/IP e 30 joins/10 min/IP (global,
// independente do código), além do limite atual de 10 falhas por
// (código, IP) em 10 min. O limite de creates é 50 — NÃO 5: a própria
// suíte cria ~20 centrais por execução; com 5/hora ela quebraria a si
// mesma no 6º create.
//
// Como verificar as contagens EXATAS: na suíte completa o consumo prévio
// varia, então aqui só se afirma que o 429 APARECE dentro do teto. As
// contagens exatas (51º create no total → 429; 31º join → 429) são provadas
// com o arquivo SOZINHO contra um D1 local zerado:
//   WORKER_URL=http://localhost:8787 RATE_LIMIT_EXACT=1 node --test test/contract/zz-rate-limit.test.mjs
// (zerar o D1 local antes: apagar worker/.wrangler/state/v3/d1 e aplicar
// as migrações de novo — ver worker/README.md).
// Atenção: o probe do topo deste arquivo já consome 1 create do orçamento
// de 50/hora, então no modo EXACT o 429 chega no 50º create DO LOOP
// (51º no total). O limite de joins não é afetado pelo probe.
// Contra o Worker live ANTIGO (sem rate limit) os dois testes são pulados
// pelo probe e se ativam sozinhos no próximo run do CI após o deploy.
// Da VM de desenvolvimento o IP de saída rotaciona e o 429 por IP nunca
// acumula contra produção (ver TESTING.md): aqui ele prova no CI e, com
// contagem exata, contra o Worker local de test/support/local-worker.ts.
// WORKER_URL pode ser sobrescrito por env.
import { after, describe, test  } from 'node:test';
import { resolveContractTarget } from '../support/contract-target.mjs';
import assert from 'node:assert/strict';
import { SKIP_OLD_WORKER } from './probe-worker.mjs';

const target = await resolveContractTarget({ probe: true });
const WORKER_URL = target.url;
after(() => target.close());
// Local (padrão): banco novo por arquivo e sem probe consumindo
// orçamento — contagem exata por construção (51º create, 31º join).
// Live: só afirma que o 429 aparece dentro do teto, salvo
// RATE_LIMIT_EXACT=1 com orçamento conhecido.
const EXACT = !target.live || process.env.RATE_LIMIT_EXACT === '1';

// Probe (1 create descartável): detecta Worker novo x antigo.
const IS_NEW_WORKER = target.isNewWorker;

const INVITE_CHARSET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Código inexistente e distinto a cada n (n < 31^8), no charset válido. */
function distinctCode(n) {
  let s = '';
  let x = n;
  for (let k = 0; k < 8; k++) {
    s = INVITE_CHARSET[x % INVITE_CHARSET.length] + s;
    x = Math.floor(x / INVITE_CHARSET.length);
  }
  return s;
}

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

describe('rate limit do Worker (T23)', () => {
  test('POST /api/couple: 51º create na mesma hora/IP → 429', { skip: !IS_NEW_WORKER ? SKIP_OLD_WORKER : false }, async () => {
    let first429At = null;
    for (let attempt = 1; attempt <= 60; attempt++) {
      const { status } = await call('/api/couple', { method: 'POST', body: { person: 'leonardo' } });
      assert.ok(
        status === 201 || status === 429,
        `create #${attempt} deveria dar 201 ou 429, deu ${status}`,
      );
      if (status === 429) {
        first429At = attempt;
        break;
      }
    }
    assert.notEqual(first429At, null, 'o loop de 60 creates não devolveu nenhum 429');
    if (EXACT) {
      // Local: nenhum create prévio neste arquivo/banco, então o 429
      // é o 51º create do loop. Live com probe: o probe consumiu 1,
      // então o 429 chega no 50º do loop (51º no total).
      const expected = target.live ? 50 : 51;
      assert.equal(first429At, expected, `o 429 deveria vir no ${expected}º create do loop, veio no ${first429At}º`);
    }
  });

  test('POST /api/couple/join: 31º join no mesmo IP em 10 min → 429 (independente do código)', { skip: !IS_NEW_WORKER ? SKIP_OLD_WORKER : false }, async () => {
    let first429At = null;
    for (let attempt = 1; attempt <= 45; attempt++) {
      // Códigos inexistentes e DISTINTOS: o limite por (código, IP) nunca
      // dispara — só o limite global por IP pode dar 429 aqui.
      const { status } = await call('/api/couple/join', {
        method: 'POST',
        body: { code: distinctCode(attempt), person: 'julia' },
      });
      assert.ok(
        status === 404 || status === 429,
        `join #${attempt} deveria dar 404 ou 429, deu ${status}`,
      );
      if (status === 429) {
        first429At = attempt;
        break;
      }
    }
    assert.notEqual(first429At, null, 'o loop de 45 joins não devolveu nenhum 429');
    if (EXACT) {
      assert.equal(first429At, 31, `o 429 deveria vir no 31º join, veio no ${first429At}º`);
    }
  });
});
