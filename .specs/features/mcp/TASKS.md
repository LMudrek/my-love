# MCP da Central do Casal — TASKS

Ordem de execução da SPEC/DESIGN ao lado. Regras da casa (validadas com o
Leonardo): acumular local, gate completo antes de qualquer push, um push
por fase já esperado verde, CI é confirmação final e não sonda, sessão
real intocada (teste só em central descartável), deploy provado como
usuário sintético. Cada task tem gate próprio: só avança com o gate verde.

Gate local padrão (todas as tasks de código):
`npm run lint` (0 warnings) + `npm run test:unit` + `npm run test:bdd` +
typecheck do Worker (`cd worker && npm run typecheck`) + build do front
quando a task tocar algo compartilhado. Contrato contra Worker local
(`WORKER_URL=http://localhost:<porta>`) nas tasks que mudam comportamento
observável; contrato contra produção só depois do deploy, pelo probe.

## T1 — Extrair núcleos do Worker sem mudar comportamento

Extrair de `worker/src/index.ts`, devolvendo resultado estruturado em vez
de `Response`: criar central, entrar, regenerar código; e `authMember`
(token → `{ coupleId, person }`, com `authCouple` virando casca fina).
Rotas REST passam a montar a `Response` a partir do núcleo, byte a byte
iguais (status, corpo, headers).

- Arquivos: `worker/src/index.ts` (só ele).
- Gate: gate padrão + contrato local inteiro verde + diff revisado
  provando que nenhuma forma de resposta mudou. Nenhum teste novo
  enfraquecido; se algum teste precisar mudar, parar e registrar por quê.

## T2 — Catálogo MCP (fonte única de coleções, campos e kinds)

`worker/src/mcp-catalog.ts`: as 10 coleções com teto, kind de tombstone,
campos aceitos (tipo, enum, obrigatório, limpável), padrões de criação e
a geração dos `inputSchema`/`outputSchema` e descrições das 9 tools a
partir do catálogo.

- Arquivos: `worker/src/mcp-catalog.ts` (novo),
  `test/unit/mcp-catalog.test.mjs` (novo).
- Gate: gate padrão + teste de paridade catálogo × `SANITIZERS`/
  `COLLECTION_LIMITS`/`TOMBSTONE_KINDS` de `validation.ts` e ×
  `COLLECTIONS` do domínio (import direto dos dois lados): campo que o
  catálogo aceita o sanitizador preserva; enum do catálogo é o enum do
  sanitizador; teto e kind batem. Schema gerado é JSON Schema válido com
  `additionalProperties: false`.

## T3 — Protocolo JSON-RPC das duas eras (módulo puro)

`worker/src/mcp-protocol.ts`: parse e forma da mensagem, detecção de era,
`server/discover`, `initialize`, `ping`, `tools/list` (a partir do
catálogo), notificações → 202, erros `-32700`/`-32600`/`-32601`/`-32602`/
`-32020`/`-32022`, validação de headers modernos contra o corpo, teto de
64 KB e `Content-Type`. Sem D1, sem auth: recebe um despachante de
`tools/call` injetado.

- Arquivos: `worker/src/mcp-protocol.ts` (novo),
  `test/unit/mcp-protocol.test.mjs` (novo).
- Gate: gate padrão + unit cobrindo cada REQ-MCP-01..09 com request/
  response exatos das duas eras (inclui batch recusado, header divergente,
  versão desconhecida moderna e legada, notificação, GET/DELETE 405 via
  handler de rota na T5).

## T4 — Handlers das tools (auth, rate limit, leitura, escrita)

`worker/src/mcp-tools.ts` com dependências injetadas (núcleos da T1,
`readState`/`mergeStates`/`writeStateDiff`, `SANITIZERS`, rate limit,
relógio, gerador de id): as 9 tools com REQ-MCP-10..29 — credencial
header/argumento e divergência, pessoa do token, patch com `fieldAt`,
voto/nota só da pessoa, upsert wedding/incomes, tombstone, paginação,
resumos (fórmulas do casamento espelhadas) e erros genéricos × acionáveis.

- Arquivos: `worker/src/mcp-tools.ts` (novo),
  `test/unit/mcp-tools.test.mjs` (novo, fakes de D1/deps),
  `test/unit/mcp-wedding-summary.test.mjs` (novo, paridade com
  `domain/modules/wedding.ts` em fixtures).
- Gate: gate padrão + unit provando: sem credencial nada lê/escreve;
  código só entra via `central_entrar`; campo fora da allowlist não
  escreve; sanitizador null não escreve; voto da outra pessoa preservado;
  remover grava tombstone do kind certo; wedding não remove; coleção
  cheia recusa; resumo bate com o domínio número a número.

## T5 — Rota `/mcp`, Origin/CORS e observabilidade

Ligar no `route()` antes do funil de auth das `/api/*`: `POST /mcp`,
`OPTIONS /mcp`, `GET`/`DELETE` 405, validação de `Origin` (REQ-MCP-30/31)
em `cors.ts` sem tocar a allowlist das `/api/*`, constantes de rate limit
novas em `rate-limit.ts`, rota `mcp` + `mcpMethod`/`mcpTool` + outcomes em
`observability.ts` mantendo a allowlist do log e o schema posicional da
métrica.

- Arquivos: `worker/src/index.ts`, `worker/src/cors.ts`,
  `worker/src/rate-limit.ts`, `worker/src/observability.ts`,
  `test/unit/observability.test.mjs` (estender),
  `test/unit/mcp-origin.test.mjs` (novo).
- Gate: gate padrão + unit de log provando que argumento/token/código/
  `clientInfo` não entram no evento + contrato local das rotas `/api/*`
  verde sem alteração (compatibilidade REQ-MCP-31/32).

## T6 — Contrato MCP contra Worker local

`test/contract/worker-mcp.test.mjs` no padrão da casa: probe que pula
sozinho contra Worker sem `/mcp` (antes do deploy) e ativa depois;
centrais descartáveis; orçamento de creates respeitado (reusar centrais
entre testes do arquivo). Cobre: descobrir/listar sem credencial, criar →
adicionar → listar → editar → remover → resumo, entrar com código e
trabalhar com o token devolvido, token no header e no argumento,
divergência recusada, sem credencial 401 genérico, código errado e
expirado indistinguíveis, isolamento entre duas centrais nos dois
sentidos, voto só da própria pessoa, item via MCP visível no `GET
/api/sync` e item do PUT visível via MCP, Origin estranha 403 e ausente
ok, eras moderna e legada ponta a ponta.

- Arquivos: `test/contract/worker-mcp.test.mjs` (novo).
- Gate: contrato local verde (`wrangler dev` + D1 local migrado) +
  gate padrão. Rate limit de escrita/leitura provado em unit (T4), não
  estourando limite em contrato contra produção.

## T7 — BDD e docs

Cenários BDD pt-BR do fluxo do agente (criar, entrar, gerenciar, recusas)
no padrão de `test/bdd/`; atualizar `CONTEXT.md` (termos: tool MCP,
credencial do agente), `OBSERVABILITY.md` (rota `mcp`, outcomes, query de
abuso), `README.md` (como conectar um cliente MCP: URL, header, bootstrap
por código, aviso do token) e ADR novo em `docs/adr/` registrando D1–D3
(handler próprio, stateless, sem OAuth) com o desvio consciente.

- Arquivos: `test/bdd/features/mcp.feature` + steps (novos), `CONTEXT.md`,
  `OBSERVABILITY.md`, `README.md`, `docs/adr/ADR-0xx-mcp.md` (novo).
- Gate: gate padrão com BDD verde + leitura de revisão dos docs (nenhum
  exemplo com token/código real, nenhum passo que mande colar segredo em
  chat).

## T8 — Gate final, push único, PR, deploy e sintético

Revisão do diff inteiro, gate local completo (lint, unit, BDD, contrato
local, typecheck Worker, build), um push na branch da fase, PR para a
main protegida, CI verde (E2E é confirmação final), merge, deploy do
Worker pelo workflow existente (sem migração nova), sintético pós-deploy
verde e conferência manual: `tools/list` e um fluxo criar→adicionar→
listar numa central descartável em produção, site 200 e `/api/health` ok,
sessão real intocada. Falha no sintético = alerta com rollback manual
documentado, como hoje.

- Arquivos: nenhum novo (só o que as tasks anteriores produziram).
- Gate: tudo acima verde e relatado com números (unit/BDD/E2E/contrato),
  incluindo o que só rodou no CI. Sem push extra de sonda: se o CI
  reprovar, corrigir em lote com gate local antes do próximo push.

## Estimativa de arquivos tocados

Novos: 3 módulos do Worker (`mcp-catalog`, `mcp-protocol`, `mcp-tools`),
5 arquivos de teste (4 unit + 1 contrato), 2 de BDD, 1 ADR.
Alterados: `worker/src/index.ts`, `cors.ts`, `rate-limit.ts`,
`observability.ts`, `test/unit/observability.test.mjs`, `CONTEXT.md`,
`OBSERVABILITY.md`, `README.md`. Nenhum arquivo do front, nenhuma
migração, nenhuma dependência nova.

## T9 — Lote corretivo pré-merge (Judge, 21/12/2026)

Após Verifier (apto com ressalvas), Fool (abusos demonstrados) e Judge
(não mergear como está): rate limit atômico REST+MCP, rejeições sem
credencial contando no limite de protocolo, tombstones com auto-cura,
clamp de carimbos futuros, limite compartilhado no regenerate REST e
higiene de protocolo (-32603 genérico, schema de `campos` estrito,
invariante `paidBy*` com null, `no-store`, erro sem eco). Spec emendada
(REQ-MCP-16/32, riscos do DESIGN, vereditos resumidos). Gate local
completo e um push na branch do PR #28; merge é do coordenador.
