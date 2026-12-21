# Endurecimento do MCP — TASKS

Ordem de execução da SPEC/DESIGN ao lado. Regras da casa (validadas com o
Leonardo): acumular local, gate completo antes de qualquer push, um push
por fase já esperado verde, CI é confirmação final e não sonda, sessão
real intocada (teste só em central descartável), deploy provado como
usuário sintético. Cada task tem gate próprio: só avança com o gate verde.
Spec e tasks precisam da aprovação do Leonardo antes da T1.

Gate local padrão (todas as tasks de código): `npm run lint`
(0 warnings) + `npm run test:unit` + `npm run test:bdd` + typecheck do
Worker (`cd worker && npm run typecheck`) + build do front quando a task
tocar algo compartilhado. Contrato contra Worker local
(`WORKER_URL=http://localhost:<porta>`) nas tasks que mudam comportamento
observável; contrato contra produção só depois do deploy, pelo probe.

## T1 — Módulo puro do token MCP (formato, escopos, matriz)

`worker/src/mcp-token.ts`: geração/validação de formato `mcp_`+base64url,
parse de escopos fail-closed, matriz tool × escopo (incl.
`central_codigo_novo` fora de qualquer escopo MCP), lista fechada de
campos financeiros por coleção, decisão de confirmação exigida.

- Arquivos: `worker/src/mcp-token.ts` (novo),
  `test/unit/mcp-token.test.mjs` (novo).
- Gate: gate padrão + unit cobrindo REQ-HARD-01/03/12/13/23 (matriz
  inteira, escopo desconhecido, implicação escrita→leitura).

## T2 — Migração 0005 + rotas de gestão (emitir/listar/revogar)

Migração aditiva `mcp_tokens`; `POST/GET/DELETE /api/mcp-tokens*` no
funil de token de membro, teto de 10 ativos/pessoa, limites próprios,
limpeza oportunista, `no-store` na emissão, rota `mcp_tokens` no log.

- Arquivos: `worker/migrations/0005_mcp-tokens.sql` (novo),
  `worker/src/index.ts`, `worker/src/observability.ts`,
  `test/contract/worker-mcp-tokens.test.mjs` (novo).
- Gate: gate padrão + contrato local provando REQ-HARD-02/04..11
  (emissão com token MCP/código/sem credencial → 401 sem criar; listagem
  sem valor/hash e só da central; revogação imediata e idempotente; 404
  genérico para id alheio; teto e rajada de emissão).

## T3 — Auth do /mcp com token MCP e escopo por tool

Roteamento por prefixo em `authenticate`, `authMcpToken` (casal, pessoa,
escopos da linha; expirado/revogado → 401 genérico), gate de escopo com
`isError` nomeando o escopo, argumento `mcpToken` + divergência
header/argumentos, limites por token além dos por central,
`last_used_at` estrangulado, `authKind` e outcome `mcp_scope_denied` no
log. Token de membro continua aceito (janela, REQ-HARD-19).

- Arquivos: `worker/src/mcp-tools.ts`, `worker/src/mcp-catalog.ts`
  (schemas/descrições), `worker/src/index.ts`,
  `worker/src/observability.ts`, unit + contrato MCP existentes
  estendidos.
- Gate: gate padrão + testes nomeados de escalada de escopo por tool,
  revogado/expirado indistinguíveis, pessoa vinculada (voto/nota),
  token MCP em rota REST → 401, limite por token e por central.

## T4 — Bootstrap devolvendo mcpToken

`central_criar`/`central_entrar` emitem token MCP
(leitura+escrita, 30 dias, label `bootstrap-mcp`) respeitando o teto por
pessoa; `memberToken` permanece na janela; `aviso` e descrições
atualizados; `outputSchema` das duas tools ganha `mcpToken`.

- Arquivos: `worker/src/mcp-tools.ts`, `worker/src/mcp-catalog.ts`,
  `worker/src/index.ts` (núcleos), contrato MCP.
- Gate: gate padrão + contrato: bootstrap → `mcpToken` funciona no
  header; teto estourado no entrar não emite nada; cliente legado com
  `memberToken` segue chamando tool de dados.

## T5 — Confirmação server-side e concorrência otimista

`confirmado`/`simular` em `item_remover`, `item_editar` (financeiro ou
limpar campo) e `central_codigo_novo`, com preview a partir do estado
lido; `esperadoAtualizadoEm` em editar/remover com snapshot em conflito;
`atualizadoEm` nas respostas de escrita; descrições honestas
(REQ-HARD-25).

- Arquivos: `worker/src/mcp-catalog.ts`, `worker/src/mcp-tools.ts`,
  unit + contrato MCP, BDD `mcp.feature` estendido.
- Gate: gate padrão + testes nomeados: sem confirmação não escreve e
  preview confere; simular nunca escreve; financeiro sem confirmação
  não escreve; conflito otimista não escreve e devolve snapshot; sem o
  parâmetro, LWW atual preservado.

## T6 — UI mínima atrás da faixa Central

Seção "Agentes (MCP)" no painel Central: emitir (label/escopos/validade),
token uma única vez com copiar, listar e revogar com diálogo próprio;
métodos novos em `CouplePort` + adaptador; faixa compacta sem crescer;
label escapado; valor nunca persistido.

- Arquivos: `src/app/presentation/couple/*`,
  `src/app/domain/ports/couple.port.ts`,
  `src/app/infrastructure/http/worker-couple.adapter.ts`, facades/casos
  de uso conforme o padrão hexagonal, E2E novo.
- Gate: gate padrão + build + E2E (CI) do ciclo emitir → copiar →
  listar → revogar em central descartável, layout desktop/mobile sem
  sobreposição, screenshots para conferência visual.

## T7 — Docs, sintético e fechamento

`MCP.md` reescrito (fluxo novo, escopos, confirmação, conflito, legado em
deprecação com janela), emenda ao ADR-012, `OBSERVABILITY.md` com
`authKind`/outcome/rota, sintético pós-deploy com ciclo
emitir → usar → revogar → 401 em central descartável, avaliação final
(Verifier/Fool/Judge) contra os critérios de aceite da SPEC.

- Arquivos: `MCP.md`, `docs/adr/ADR-012-*.md`, `OBSERVABILITY.md`,
  `test/synthetic/check-api.mjs`.
- Gate: gate padrão completo + diff inteiro revisado; um push só, já
  esperado verde; pós-deploy: site 200, health ok, sintético verde,
  sessão real intocada. Corte do token de membro no MCP **não** é esta
  fase: é PR futuro após a janela de 60 dias e decisão do Leonardo
  (REQ-HARD-20).
