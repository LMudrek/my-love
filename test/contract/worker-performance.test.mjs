// Contrato do pull condicional no Worker live (fase
// performance/quota): ETag de versão no GET/PUT, If-None-Match igual
// → 304 sem corpo, cliente antigo sem header → pull completo, push
// que muda sobe a versão e push sem mudança mantém.
//
// Sonda de transição (regra do TESTING.md): contra o Worker ANTIGO
// (sem ETag) estes testes pulam sozinhos — o CI do PR roda contra o
// Worker live antigo e não pode travar o deploy que o atualiza.
// Depois do deploy, ativam sozinhos. Remover a sonda numa fase
// futura, quando o comportamento já for o publicado há tempo.
// Central descartável reusada pelo arquivo; nunca a do casal.
import { after, describe, it  } from 'node:test';
import { resolveContractTarget } from '../support/contract-target.mjs';
import assert from 'node:assert/strict';

const target = await resolveContractTarget();
const WORKER_URL = target.url;
after(() => target.close());

async function call(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${WORKER_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'central-do-casal-contract/1.0',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }
  return { status: res.status, headers: res.headers, text, json };
}

// Sonda: cria a central descartável do arquivo e lê o ETag do pull.
// Sem ETag = Worker antigo → pula (skip nomeado, não silencioso).
const probe = await (async () => {
  const created = await call('/api/couple', { method: 'POST', body: { person: 'leonardo' } });
  if (created.status !== 201) return { ready: false, reason: `create ${created.status}` };
  const token = created.json.memberToken;
  const pull = await call('/api/sync', { token });
  const etag = pull.headers.get('etag');
  if (pull.status !== 200 || !etag) {
    return { ready: false, reason: 'Worker sem ETag de sync (anterior à fase performance/quota)' };
  }
  // A borda pode devolver ETag fraco (W/"v<n>"); o front manda a
  // forma forte ("v<n>") construída da versão, então o condicional
  // do contrato usa a forma forte — é o caminho do app. A forma
  // fraca devolvida como veio (caminho do sintético) só é assertada
  // quando o Worker publicado já a aceita (sonda: antes do hotfix
  // etag-fraco ela volta 200; depois, 304 — remover a sonda numa
  // fase futura).
  const strongEtag = etag.replace(/^W\//, '');
  const weakProbe = await call('/api/sync', {
    token,
    headers: { 'If-None-Match': etag },
  });
  return {
    ready: true,
    token,
    etag,
    strongEtag,
    weakSupported: weakProbe.status === 304,
    state: pull.json,
  };
})();

const skip = probe.ready ? false : `sonda de transição: ${probe.reason}`;

describe('pull condicional (ETag/304) no Worker live', () => {
  it('GET devolve ETag de versão e If-None-Match igual responde 304 sem corpo', { skip }, async () => {
    assert.match(probe.etag, /^(?:W\/)?"v\d+"$/); // borda pode enfraquecer (W/)
    const conditional = await call('/api/sync', {
      token: probe.token,
      headers: { 'If-None-Match': probe.strongEtag },
    });
    assert.equal(conditional.status, 304);
    assert.equal(conditional.text, '');
    // 304 sem corpo não é comprimido: o ETag pode vir forte aqui e
    // fraco no 200 — compara a versão, não a forma.
    assert.equal(
      conditional.headers.get('etag')?.replace(/^W\//, ''),
      probe.strongEtag,
    );
    if (probe.weakSupported) {
      const weak = await call('/api/sync', {
        token: probe.token,
        headers: { 'If-None-Match': probe.etag },
      });
      assert.equal(weak.status, 304);
    }
  });

  it('cliente antigo sem header e header malformado recebem pull completo', { skip }, async () => {
    const old = await call('/api/sync', { token: probe.token });
    assert.equal(old.status, 200);
    assert.ok(Array.isArray(old.json.titles));
    const malformed = await call('/api/sync', {
      token: probe.token,
      headers: { 'If-None-Match': 'lixo' },
    });
    assert.equal(malformed.status, 200);
  });

  it('push sem mudança mantém a versão; push que muda sobe', { skip }, async () => {
    const noop = await call('/api/sync', { method: 'PUT', token: probe.token, body: probe.state });
    assert.equal(noop.status, 200);
    assert.equal(noop.headers.get('etag'), probe.etag);

    const now = Date.now();
    const changed = structuredClone(probe.state);
    changed.titles = [
      {
        id: `perf-contract-${now}`,
        title: 'Contrato performance',
        kind: 'filme',
        source: 'manual',
        wantedBy: ['leonardo'],
        status: 'quero',
        createdAt: now,
        updatedAt: now,
      },
      ...changed.titles,
    ];
    const pushed = await call('/api/sync', { method: 'PUT', token: probe.token, body: changed });
    assert.equal(pushed.status, 200);
    const newEtag = pushed.headers.get('etag');
    assert.match(newEtag ?? '', /^(?:W\/)?"v\d+"$/);
    assert.notEqual(newEtag, probe.etag);

    // Quem escreveu não repuxa; quem ficou na versão velha recebe tudo.
    const fresh = await call('/api/sync', {
      token: probe.token,
      headers: { 'If-None-Match': newEtag.replace(/^W\//, '') },
    });
    assert.equal(fresh.status, 304);
    const stale = await call('/api/sync', {
      token: probe.token,
      headers: { 'If-None-Match': probe.strongEtag },
    });
    assert.equal(stale.status, 200);
    assert.ok(stale.json.titles.some((t) => t.title === 'Contrato performance'));
  });
});
