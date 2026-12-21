# MCP da Central do Casal

Camada MCP (Model Context Protocol) no mesmo Worker do sync, para um
agente de IA criar uma central e gerenciar os dados do casal sem o
front como fronteira. Mesmo modelo de acesso do app: código de convite
para entrar, token de membro para trabalhar. Sem conta, sem senha, sem
OAuth (decisão registrada no ADR-012).

- **Endpoint**: `POST https://central-do-casal-api.leoonardomudrek.workers.dev/mcp`
- **Transporte**: Streamable HTTP, um objeto JSON-RPC 2.0 por request,
  resposta JSON única. Revisões `2026-07-28` (stateless, com
  `server/discover` e headers validados) e legado `2025-11-25`,
  `2025-06-18` e `2025-03-26` (handshake `initialize`). O servidor
  nunca emite `Mcp-Session-Id`: cada request carrega a própria
  credencial.
- **Só tools**: sem resources, prompts, sampling ou SSE.

## Como conectar um cliente MCP

Configure um servidor MCP remoto (HTTP) apontando para a URL acima,
com o token de membro no header `Authorization`. Exemplo genérico
(ajuste os nomes dos campos ao seu cliente):

```json
{
  "mcpServers": {
    "central-do-casal": {
      "type": "http",
      "url": "https://central-do-casal-api.leoonardomudrek.workers.dev/mcp",
      "headers": {
        "Authorization": "Bearer <token-de-membro>"
      }
    }
  }
}
```

Nunca cole o token em conversa com o agente nem o envie a outro
destino: ele é a credencial completa da central. Guarde-o só na
configuração do cliente MCP (ou no cofre do sistema).

### Ainda não tenho token (bootstrap)

`tools/list`, `central_criar` e `central_entrar` funcionam sem
credencial:

1. Sem central: chame `central_criar` com `person` (`leonardo` ou
   `julia`). A resposta traz `code` (convite de 8 caracteres, 7 dias),
   `codeExpiresAt` e `memberToken`.
2. Com código de convite: chame `central_entrar` com `code` e
   `person`. A resposta traz um `memberToken` novo (tokens antigos da
   mesma pessoa continuam válidos — um por aparelho/cliente).
3. Configure o `memberToken` como header `Authorization` do cliente e
   reconecte. A partir daí as tools de dados funcionam.

Se o cliente não permitir header customizado, as tools de dados
aceitam o argumento opcional `memberToken` como fallback. É o caminho
menos seguro (o token passa pelo contexto do modelo e pode parar em
log do host): prefira o header sempre que possível. Header e
argumento com tokens diferentes são recusados.

O token é o mesmo do app: token criado via MCP vale no front e
vice-versa, expira em 90 dias deslizantes (renovado a cada uso) e hoje
não há revogação — sair da central continua sendo local ao aparelho.
Token vazado vale até expirar por desuso; trate-o como senha.

## As 9 tools

| Tool | Auth | O que faz |
| --- | --- | --- |
| `central_criar` | não | Cria central nova para `person`; devolve código (7 dias) e token |
| `central_entrar` | código + `person` | Troca código válido por token de membro novo |
| `central_codigo_novo` | token | Gera código novo e invalida o anterior (tokens intactos) |
| `central_resumo` | token | Pessoa, contagem por coleção, data/dias do casamento |
| `colecao_listar` | token | Lista paginada de uma coleção (`limite` 1–100, padrão 50) |
| `item_adicionar` | token | Adiciona um item validado (upsert em `wedding`/`incomes`) |
| `item_editar` | token | Patch parcial num item existente |
| `item_remover` | token | Remove um item (sincroniza com tombstone) |
| `casamento_resumo` | token | Fechado/pago/restante, quem pagou, estimativa x realidade, prazos |

Coleções: `titles`, `roles`, `agenda`, `wedding`, `vendors`, `trips`,
`incomes`, `expenses`, `wishes`, `market`. Os campos aceitos de cada
coleção estão no `inputSchema` da tool (allowlist estrita: campo fora
da lista, tipo errado ou enum inválido é recusado nomeando o campo, sem
escrever nada). `id`, `createdAt`, `updatedAt` e `fieldAt` são do
servidor. Voto e nota são só da pessoa do token, via `marcadoPorMim`
(`titles`/`roles`) e `minhaNota` (`titles`, 1–5 ou `null`).

Não existe apagar tudo, remoção em massa, export/import nem revogar
token neste servidor — de propósito. Apagar tudo continua só no front,
com confirmação visual. A configuração `wedding` não é removível;
limpe a data com `item_editar`.

## Modelo de segurança e riscos

- **Isolamento**: a central é resolvida do token, nunca de argumento
  (nenhuma tool aceita `coupleId`). Item de outra central responde
  como inexistente.
- **Erros genéricos onde há segredo**: token ausente/inválido/expirado
  é sempre o mesmo `401` "não autorizado"; código inexistente e
  expirado têm o mesmo erro. Erro de campo, ao contrário, nomeia o
  campo para o agente se corrigir.
- **Rate limits**: criar/entrar reusam os limites do REST por IP
  (mesmas chaves); escrita 300/hora e leitura 600/hora por central;
  código novo 10/hora por central (contador compartilhado com o
  regenerate do app); protocolo sem credencial 300/hora por IP,
  contando também rejeição sem credencial (tool desconhecida, token
  ausente/inválido, JSON inválido). Contadores atômicos: rajada
  paralela além do limite recebe `429`. Corpo máximo de 64 KB, um item
  por chamada. Toda resposta `/mcp` é `Cache-Control: no-store`.
- **Origin**: cliente MCP não é browser e não manda `Origin` — sem
  ela, processa. Com `Origin` fora da allowlist (e fora de
  `localhost`/`127.0.0.1`), é `403` antes de ler corpo ou banco
  (proteção contra DNS rebinding). Nunca `Access-Control-Allow-Origin: *`.
- **Prompt injection**: conteúdo das coleções é dado do casal, nunca
  instrução. Título ou nota que "manda" o agente fazer algo deve ser
  tratado como texto. O desenho limita o estrago mesmo se o agente
  obedecer: sem apagar tudo, sem massa, remoção um a um.
- **Confirmação humana**: remover item, gerar código novo e editar
  valor financeiro pedem confirmação do humano antes (as descrições e
  anotações das tools dizem isso ao cliente).
- **Privacidade**: log e métrica da rota `/mcp` só têm método/tool de
  listas fechadas, status e outcome — nunca token, código, argumentos
  ou conteúdo de item (ver `OBSERVABILITY.md`).
- **Riscos aceitos**: cliente MCP que só faz fluxo OAuth não conecta;
  o fallback `memberToken` em argumento expõe o token ao host; sem
  revogação de token (estado atual do produto); `item_adicionar` fora
  de `wedding`/`incomes` não é idempotente (retry pode duplicar —
  confira com `colecao_listar`).

Spec, desenho e tasks: `.specs/features/mcp/` (SPEC/DESIGN/TASKS) e
ADR-012.
