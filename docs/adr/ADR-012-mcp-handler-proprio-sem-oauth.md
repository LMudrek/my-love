# ADR-012 — MCP com handler próprio, stateless e sem OAuth

**Estado:** aceita em 21/12/2026 (pedido do Leonardo: camada MCP no
mesmo Worker, mesmo modelo de acesso de hoje). Spec em
`.specs/features/mcp/`; guia de uso em `MCP.md`.

## Contexto
Agentes de IA precisam criar uma central e gerenciar os dados sem o
front como fronteira. O app não tem contas, login nem senha por
decisão de produto: código de convite para entrar, token de membro
por aparelho para trabalhar. O Worker não tem dependência de runtime
e roda no free tier (10 ms de CPU por invocação).

## Decisão
- **Handler JSON-RPC enxuto próprio, sem SDK MCP**: a superfície é
  pequena e fechada (6 métodos, 9 tools, sem SSE/sampling/elicitation)
  e os módulos puros (`mcp-catalog`, `mcp-protocol`, `mcp-tools`)
  seguem o padrão do repo, testáveis por import direto. Zero
  dependência nova, bundle mínimo. O custo — acompanhar a spec MCP à
  mão — é mitigado por testes de contrato das duas eras. Se um dia
  entrarem resources/prompts/SSE, reavaliar SDK.
- **Stateless nas duas eras, sem `Mcp-Session-Id`**: revisão vigente
  `2026-07-28` (`server/discover`, `_meta`, headers validados) e
  legado `2025-11-25`/`2025-06-18`/`2025-03-26` (`initialize`), sem
  sessão de protocolo em nenhuma. Cada request carrega a própria
  credencial, igual às rotas REST; quem autoriza é o token, não o
  handshake.
- **Auth pelo token de membro existente; desvio consciente do OAuth
  2.1 da spec MCP**: montar um authorization server para duas pessoas
  seria a maior superfície de ataque do projeto e contraria o modelo
  sem contas. Token como Bearer no header (preferido) ou argumento
  `memberToken` (fallback para cliente sem header customizado e para
  o agente que acabou de criar/entrar). Código de convite só entra
  (`central_entrar`), nunca é credencial de dados. Cliente que só faz
  OAuth não conecta; se o app ganhar contas, OAuth vira fase própria.
- **Sem apagar tudo, sem massa, sem revogar token**: a tool mais
  perigosa seria a mais cômoda. Escrita é um item por chamada, pelo
  mesmo caminho do PUT (sanitização, merge, escrita por diferença),
  com allowlist estrita de campos e voto/nota só da pessoa do token.

## Consequências
O agente trabalha com a mesma credencial e os mesmos limites do app,
sem superfície nova de conta. Riscos aceitos e registrados na spec:
fallback de token em argumento expõe o token ao host; sem revogação
(token vazado vale até expirar por desuso, 90 dias deslizantes);
handler próprio acompanha revisões futuras da spec MCP à mão.

## Emenda — token MCP escopado (fase de endurecimento, 21/12/2026)

A credencial do agente deixa de ser o token de membro. Entra o
**token MCP** (`mcp_` + 256 bits, só SHA-256 no D1, tabela própria
`mcp_tokens` da migração 0005 aditiva): escopos `leitura`/`escrita`
(escrita implica leitura; casamento dentro dos dois, sem escopo
próprio), validade fixa padrão de 30 dias (configurável 1–90, teto do
servidor), revogação imediata, teto de 10 ativos por pessoa, emissão
só por sessão de membro na faixa Central (UI + REST, nunca por tool)
e só para a própria pessoa; listar/revogar são da central inteira.
Token MCP nunca gera código de convite, nunca emite/lista/revoga
token, nunca entra como outra pessoa e não vale em nenhuma rota
REST — a tabela separada torna a proibição estrutural. Bootstrap
(`central_criar`/`central_entrar`) passa a devolver `mcpToken`;
quem apresentou token MCP nunca recebe token de membro.

**Deprecação do token de membro no `/mcp`**: dual-accept no deploy,
janela mínima de 60 dias com `authKind` (`member|mcp|none`) no log e
na métrica para o corte ser decidido com dado. Data-alvo de revisão
do corte: 60 dias após o deploy desta fase (deploy esperado em
21/12/2026 → 19/02/2027; anda junto se o deploy atrasar). O corte é PR próprio,
após a janela, com decisão registrada do Leonardo; sem decisão, a
janela se estende. Token de membro no front e nas rotas `/api/*` não
muda; revogação de token de membro continua fora (decisão de
06/12/2026).

**Prompt injection (risco 3)**: operação destrutiva/financeira exige
`confirmado: true` com preview sem escrita na ausência, e
`simular: true` devolve o preview como sucesso — inclusive upsert
financeiro de `item_adicionar` sobre registro existente
(`wedding`/`incomes`), ressalva do lote corretivo do Judge; voto/nota
da própria pessoa (`minhaNota: null` incluído) são a exceção
registrada. Registrado com
honestidade: `confirmado` é fricção e auditoria, não prova de
humano. **Conflito aparelho × agente (risco 5)**: merge declarado no
`MCP.md` e concorrência otimista opcional via
`esperadoAtualizadoEm` com snapshot em divergência.

**OAuth (risco 4) continua fora**, agora com o token MCP entregando
o essencial do modelo (credencial escopada, curta, revogável, por
cliente) sem authorization server. Gatilho de revisão: cliente alvo
do casal passar a exigir OAuth ou o app ganhar contas de verdade;
aí OAuth vira fase própria reusando escopos e `mcp_tokens` como base
de grants. Dono do risco aceito: Leonardo.

**Borda**: o 403/1010 de User-Agent banido é Browser Integrity Check
da zona `workers.dev`, impossível desligar sem domínio próprio —
documentado no `MCP.md` (UA descritivo para cliente Python). Workers
Rate Limiting binding na entrada do `/mcp` foi avaliado e fica
**pendente nomeado**: exigiria mudança de `wrangler.jsonc`/deploy
sem prova local de que não derruba sync/sintético, e os contadores
D1 atuais já cobrem auth, escopo e protocolo; rejeição barata
(415/413/OPTIONS/Origin) não toca o D1. Revisar com domínio próprio
ou se flood real aparecer no SLI.
