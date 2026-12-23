// Usuário sintético de API (fase Observability, REQ-OBS-07).
//
// Exercita o caminho real do sync numa central DESCARTÁVEL criada só
// para o teste — nunca toca a central do casal. Fluxo: health rico →
// criar central → join do segundo membro → push de um título → pull e
// confere o título → ciclo do token MCP (emitir leitura → usar →
// escrita negada → revogar → 401) → correlation id nas respostas.
// Frequência: sintético agendado a cada 6 h (4 creates + 4 joins/dia,
// desprezível no rate limit). Pós-deploy NÃO roda isto (só o site).
//
// A função runApiCheck é pura em relação ao fetch (injetável), para o
// teste unitário provar o alerta em falha simulada sem rede.

export async function runApiCheck({ baseUrl, fetchFn }) {
  const problems = [];
  const call = async (path, { method = 'GET', token, body, headers: extraHeaders } = {}) => {
    const correlationId = crypto.randomUUID();
    const res = await fetchFn(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        // UA descritivo: cliente sem UA de biblioteca passa pelo
        // Browser Integrity Check da zona workers.dev (ver MCP.md).
        'User-Agent': 'central-do-casal-synthetic/1.0',
        'X-Correlation-Id': correlationId,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const echoed = res.headers.get('x-correlation-id');
    if (echoed !== correlationId) {
      problems.push(`${method} ${path}: correlation id não ecoado (veio ${echoed ?? 'nada'})`);
    }
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json, etag: res.headers.get('etag'), headers: res.headers };
  };

  try {
    const health = await call('/api/health');
    if (health.status !== 200 || health.json.ok !== true || health.json.d1 !== 'ok') {
      problems.push(`health degradado: HTTP ${health.status} ${JSON.stringify(health.json)}`);
      return problems;
    }

    const created = await call('/api/couple', { method: 'POST', body: { person: 'leonardo' } });
    if (created.status !== 201 || !created.json.code || !created.json.memberToken) {
      problems.push(`criar central descartável falhou: HTTP ${created.status}`);
      return problems;
    }

    const joined = await call('/api/couple/join', {
      method: 'POST',
      body: { code: created.json.code, person: 'julia' },
    });
    if (joined.status !== 200 || !joined.json.memberToken) {
      problems.push(`join na central descartável falhou: HTTP ${joined.status}`);
      return problems;
    }

    const titleId = `synthetic-${Date.now()}`;
    const pushed = await call('/api/sync', {
      method: 'PUT',
      token: created.json.memberToken,
      body: {
        titles: [
          {
            id: titleId,
            title: 'Sintético (descartável)',
            kind: 'filme',
            source: 'manual',
            wantedBy: ['leonardo', 'julia'],
            status: 'quero',
            createdAt: Date.now(),
          },
        ],
        roles: [],
        deleted: [],
      },
    });
    if (pushed.status !== 200) {
      problems.push(`push na central descartável falhou: HTTP ${pushed.status}`);
      return problems;
    }

    const pulled = await call('/api/sync', { token: joined.json.memberToken });
    const found = (pulled.json.titles ?? []).some((t) => t.id === titleId);
    if (pulled.status !== 200 || !found) {
      problems.push('pull do segundo membro não trouxe o título do push (propagação quebrada)');
    }

    // Pull condicional (fase performance/quota): com a versão que já
    // tem, o segundo membro recebe 304 sem estado — é o que mantém o
    // polling longe da quota do D1. Sem ETag ou sem 304, problema.
    if (!pulled.etag) {
      problems.push('pull sem ETag de versão (pull condicional quebrado)');
    } else {
      const conditional = await call('/api/sync', {
        token: joined.json.memberToken,
        headers: { 'If-None-Match': pulled.etag },
      });
      if (conditional.status !== 304) {
        problems.push(
          `pull condicional devolveu HTTP ${conditional.status}, esperado 304 (quota do D1 em risco)`,
        );
      }
      // Borda (fase CI sem consumir produção): estas provas só a
      // produção dá — a borda pode enfraquecer o ETag ao comprimir
      // (W/"v<n>") e o Worker tem de aceitar as duas formas; CORS e
      // Origin do /mcp são conferidos no Worker publicado. O resto
      // do contrato roda local no gate, sem tocar produção.
      if (!/^(?:W\/)?"v\d+"$/.test(pulled.etag)) {
        problems.push(`ETag fora do formato esperado: ${pulled.etag}`);
      } else {
        const strong = pulled.etag.replace(/^W\//, '');
        const conditionalStrong = await call('/api/sync', {
          token: joined.json.memberToken,
          headers: { 'If-None-Match': strong },
        });
        if (conditionalStrong.status !== 304) {
          problems.push(
            `pull condicional com ETag forte devolveu HTTP ${conditionalStrong.status}, esperado 304`,
          );
        }
      }
      const evilPreflight = await call('/api/sync', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://site-malicioso.example',
          'Access-Control-Request-Method': 'PUT',
          'Access-Control-Request-Headers': 'Authorization',
        },
      });
      if (evilPreflight.headers.get('access-control-allow-origin')) {
        problems.push('preflight de origem fora da allowlist recebeu Access-Control-Allow-Origin');
      }
      const goodPreflight = await call('/api/sync', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://my-love-4kk.pages.dev',
          'Access-Control-Request-Method': 'PUT',
          'Access-Control-Request-Headers': 'Authorization',
        },
      });
      if (
        goodPreflight.headers.get('access-control-allow-origin') !==
        'https://my-love-4kk.pages.dev'
      ) {
        problems.push('preflight da origem do app não ecoou Access-Control-Allow-Origin');
      }
      const evilMcp = await call('/mcp', {
        method: 'POST',
        headers: { Origin: 'https://site-malicioso.example' },
        body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
      });
      if (evilMcp.status !== 403) {
        problems.push(`Origin fora da allowlist no /mcp devolveu HTTP ${evilMcp.status}, esperado 403`);
      }
    }

    // Ciclo do token MCP (endurecimento): emitir → usar → revogar →
    // 401, na mesma central descartável. (O skip de transição para
    // Worker sem a fase saiu na fase Test as Code: o endurecimento
    // está em produção desde os PRs #29–#30.)
    const issued = await call('/api/mcp-tokens', {
      method: 'POST',
      token: created.json.memberToken,
      body: { label: 'sintetico-mcp', scopes: ['leitura'], validityDays: 1 },
    });
    if (issued.status !== 201 || !/^mcp_/.test(issued.json.token ?? '')) {
      problems.push(`emitir token MCP falhou: HTTP ${issued.status}`);
    } else {
      const mcpCall = (name, args) =>
        call('/mcp', {
          method: 'POST',
          token: issued.json.token,
          body: {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          },
        });
      const resumo = await mcpCall('central_resumo', {});
      if (resumo.status !== 200 || resumo.json.result?.isError !== false) {
        problems.push(`token MCP de leitura não leu: HTTP ${resumo.status}`);
      }
      const denied = await mcpCall('item_adicionar', {
        collection: 'market',
        campos: { title: 'Sintético', status: 'para-comprar' },
      });
      if (denied.status !== 200 || denied.json.result?.isError !== true) {
        problems.push('token MCP de leitura conseguiu escrever (escopo furado)');
      }
      const revoked = await call(`/api/mcp-tokens/${issued.json.id}`, {
        method: 'DELETE',
        token: created.json.memberToken,
      });
      if (revoked.status !== 204) {
        problems.push(`revogar token MCP falhou: HTTP ${revoked.status}`);
      }
      const afterRevoke = await mcpCall('central_resumo', {});
      if (afterRevoke.status !== 401) {
        problems.push(
          `token MCP revogado continuou valendo: HTTP ${afterRevoke.status}`,
        );
      }
    }
  } catch (err) {
    problems.push(`exceção: ${err.message}`);
  }
  return problems;
}

export function formatApiFailure(problems) {
  return [
    '',
    '::error::Usuário sintético de API REPROVOU a produção.',
    'Problemas:',
    ...problems.map((p) => ` - ${p}`),
    '',
    'Runbook curto (detalhe em OBSERVABILITY.md):',
    ' 1. GET /api/health — se d1=error, é D1/Cloudflare; aguardar e re-disparar.',
    ' 2. Workers Logs no dashboard, filtrar outcome=error na última hora',
    '    e o correlationId do log deste run.',
    ' 3. Se começou após um deploy: PR de revert do merge suspeito;',
    '    o sintético pós-deploy confirma a volta.',
  ].join('\n');
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  const baseUrl = process.env.WORKER_URL ?? 'https://central-do-casal-api.leoonardomudrek.workers.dev';
  const problems = await runApiCheck({ baseUrl, fetchFn: fetch });
  if (problems.length === 0) {
    console.log('[sintético-api] OK: health + criar + join + push + pull + pull condicional 304 + ciclo token MCP + correlation id.');
    process.exit(0);
  }
  console.error(formatApiFailure(problems));
  process.exit(1);
}
