// Smoke MCP de produção (fase Test as Code): o ciclo de vida mínimo
// do agente contra o Worker PUBLICADO, numa central descartável —
// nunca a central do casal. Roda pós-deploy (push na main, junto do
// sintético de site) e no agendado de 6 h.
//
// Fluxo enxuto (~12 chamadas, 1 create): discover + tools/list →
// criar central via MCP → resumo com o mcpToken → adicionar título →
// listar → remover com confirmado → humano emite leitura → leitura
// lê e não escreve → revogar → 401. Credenciais vivem só neste
// processo e são descartadas no fim; nada sensível é impresso.
//
// Pós-deploy o Worker publica em paralelo (deploy.yml): a sonda
// inicial (tools/list) repete por até ~1 min antes de desistir, para
// não reprovar por propagação. Depois que a sonda passa, o fluxo
// roda uma vez só — falha no meio é falha de verdade, sem retry que
// mascare. A suíte profunda é o E2E local (test/e2e-mcp/); aqui é só
// a prova de que o publicado responde como agente espera.
import { McpClient, expectStructured, expectToolError } from '../support/mcp-client.ts';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runMcpSmoke({ baseUrl, attempts = 6, intervalMs = 10_000 }) {
  const problems = [];
  const client = new McpClient(baseUrl, { userAgent: 'central-do-casal-synthetic/1.0' });
  const check = (condition, message) => {
    if (!condition) problems.push(message);
    return condition;
  };

  try {
    // Sonda de propagação: tools/list aberto com as 9 tools.
    let tools = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const list = await client.listTools({ modern: true });
        tools = list.json?.result?.tools ?? null;
        if (list.status === 200 && tools?.length === 9) break;
        tools = null;
      } catch {
        tools = null;
      }
      if (attempt < attempts) await sleep(intervalMs);
    }
    if (!check(tools !== null, 'tools/list de produção não devolveu as 9 tools')) {
      return problems;
    }

    const discover = await client.discover();
    check(
      discover.status === 200 &&
        (discover.json?.result?.supportedVersions ?? []).includes('2026-07-28'),
      `server/discover falhou: HTTP ${discover.status}`,
    );

    const central = expectStructured(
      await client.callTool('central_criar', { person: 'leonardo' }),
    );
    check(/^mcp_/.test(central.mcpToken ?? ''), 'central_criar sem mcpToken');

    const resumo = expectStructured(
      await client.callTool('central_resumo', {}, { token: central.mcpToken }),
    );
    check(resumo.person === 'leonardo', 'central_resumo com mcpToken não leu');

    const added = expectStructured(
      await client.callTool(
        'item_adicionar',
        { collection: 'titles', campos: { title: 'Smoke MCP (descartável)' } },
        { token: central.mcpToken },
      ),
    );
    const list = expectStructured(
      await client.callTool(
        'colecao_listar',
        { collection: 'titles' },
        { token: central.mcpToken },
      ),
    );
    check(
      list.items.some((i) => i.id === added.item.id),
      'título do smoke não apareceu na listagem',
    );

    const removed = expectStructured(
      await client.callTool(
        'item_remover',
        { collection: 'titles', id: added.item.id, confirmado: true },
        { token: central.mcpToken },
      ),
    );
    check(removed.removed === true, 'item_remover confirmado não removeu');

    // Humano emite leitura, agente lê e não escreve, humano revoga.
    const issued = await client.rest('/api/mcp-tokens', {
      method: 'POST',
      token: central.memberToken,
      body: { label: 'smoke-mcp', scopes: ['leitura'], validityDays: 1 },
    });
    if (
      check(
        issued.status === 201 && /^mcp_/.test(issued.json.token ?? ''),
        `emitir token de leitura falhou: HTTP ${issued.status}`,
      )
    ) {
      const read = await client.callTool('central_resumo', {}, { token: issued.json.token });
      check(
        read.status === 200 && read.json?.result?.isError === false,
        'token de leitura não leu em produção',
      );
      const denied = await client.callTool(
        'item_adicionar',
        { collection: 'market', campos: { title: 'Smoke', status: 'para-comprar' } },
        { token: issued.json.token },
      );
      check(
        /escopo insuficiente/.test(expectToolError(denied)),
        'token de leitura conseguiu escrever em produção (escopo furado)',
      );
      const revoked = await client.rest(`/api/mcp-tokens/${issued.json.id}`, {
        method: 'DELETE',
        token: central.memberToken,
      });
      check(revoked.status === 204, `revogar token falhou: HTTP ${revoked.status}`);
      const after = await client.callTool('central_resumo', {}, { token: issued.json.token });
      check(after.status === 401, `token revogado continuou valendo: HTTP ${after.status}`);
    }
  } catch (err) {
    problems.push(`exceção: ${err.message}`);
  }
  return problems;
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  const baseUrl =
    process.env.WORKER_URL ?? 'https://central-do-casal-api.leoonardomudrek.workers.dev';
  const problems = await runMcpSmoke({ baseUrl });
  if (problems.length === 0) {
    console.log(
      '[smoke-mcp] OK: discover + 9 tools + criar + resumo + adicionar/listar/remover + leitura negando escrita + revogar → 401 (central descartável).',
    );
    process.exit(0);
  }
  console.error(
    [
      '',
      '::error::Smoke MCP REPROVOU a produção.',
      'Problemas:',
      ...problems.map((p) => ` - ${p}`),
      '',
      'Runbook curto (detalhe em OBSERVABILITY.md e TESTING.md):',
      ' 1. GET /api/health — se d1=error, é D1/Cloudflare; aguardar e re-disparar.',
      ' 2. Workers Logs no dashboard, filtrar outcome=error na última hora.',
      ' 3. Se começou após um deploy: PR de revert do merge suspeito;',
      '    o sintético pós-deploy confirma a volta.',
    ].join('\n'),
  );
  process.exit(1);
}
