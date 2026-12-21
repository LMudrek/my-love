// Usuário sintético de API (fase Observability, REQ-OBS-07).
//
// Exercita o caminho real do sync numa central DESCARTÁVEL criada só
// para o teste — nunca toca a central do casal. Fluxo: health rico →
// criar central → join do segundo membro → push de um título → pull e
// confere o título → correlation id presente nas respostas.
// Frequência: sintético agendado a cada 6 h (4 creates + 4 joins/dia,
// desprezível no rate limit). Pós-deploy NÃO roda isto (só o site).
//
// A função runApiCheck é pura em relação ao fetch (injetável), para o
// teste unitário provar o alerta em falha simulada sem rede.

export async function runApiCheck({ baseUrl, fetchFn }) {
  const problems = [];
  const call = async (path, { method = 'GET', token, body } = {}) => {
    const correlationId = crypto.randomUUID();
    const res = await fetchFn(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Correlation-Id': correlationId,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const echoed = res.headers.get('x-correlation-id');
    if (echoed !== correlationId) {
      problems.push(`${method} ${path}: correlation id não ecoado (veio ${echoed ?? 'nada'})`);
    }
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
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
    console.log('[sintético-api] OK: health + criar + join + push + pull + correlation id.');
    process.exit(0);
  }
  console.error(formatApiFailure(problems));
  process.exit(1);
}
