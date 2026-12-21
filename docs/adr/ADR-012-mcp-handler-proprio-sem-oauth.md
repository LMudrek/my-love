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
