# MCP da Central do Casal — SPEC

Método TLC Spec Driven: Specify → Design → Tasks → Execute. Esta spec e o
`DESIGN.md` ao lado precisam da aprovação do Leonardo antes da implementação;
as tasks estão em `TASKS.md`. Base de código lida: main remota
`ec666714f553090f761095d7505a7f1bd79834c7` (21/12/2026), conferida arquivo a
arquivo contra o remoto. Sessão real do casal: intocada sempre — teste só em
central descartável.

## Contexto e pedido

Pedido do Leonardo (21/12/2026): camada MCP no mesmo Worker e domínio, rota
`/mcp`, para agentes de IA criarem uma central e gerenciarem os dados sem o
front como fronteira. Mesmo modelo de acesso de hoje: passa o código de
convite (ou o token de membro) e trabalha. Segurança e vazamento são
prioridade.

Estado atual que esta spec preserva (lido no código, não presumido):

- Worker único `central-do-casal-api` (`worker/src/index.ts`, 840 linhas),
  D1 com `couples`, `couple_members`, `titles`, `roles`, `items` (genérica,
  `area` = coleção), `deleted`, `join_attempts` (migrações 0001–0004).
- Auth: código de convite de 8 caracteres (legado de 6 até expirar), vida de
  7 dias, só serve para entrar; token de membro de alta entropia
  (2× `crypto.randomUUID()`), no D1 só o SHA-256, expiração deslizante de
  90 dias renovada a cada uso autenticado (`authCouple`), `revoked_at`
  existe mas nenhum endpoint escreve (sair da central é só local, decisão
  do Leonardo). Vários tokens por pessoa (um por aparelho).
- Rate limits por IP em `join_attempts`: create 50/hora, join global
  30/10 min, join por (código, IP) 10 falhas/10 min, telemetria 120/hora.
- Sync V2: 10 coleções (`titles`, `roles`, `agenda`, `wedding`, `vendors`,
  `trips`, `incomes`, `expenses`, `wishes`, `market`), merge por campo com
  `fieldAt` nos módulos novos, voto/nota por pessoa em títulos/rolês,
  tombstones, coleção ausente no PUT = sem opinião. PUT valida corpo
  ≤ 256 KB, tetos por coleção e sanitiza por allowlist
  (`worker/src/validation.ts`, `SANITIZERS`); item inválido é descartado,
  nunca trava o resto.
- CORS por allowlist (`https://my-love-4kk.pages.dev`,
  `http://localhost:4200`); origem fora da lista não recebe header CORS.
- Logs estruturados por allowlist de chaves: nunca token, código, conteúdo
  de item, IP ou PII (`worker/src/observability.ts`, `OBSERVABILITY.md`).

## Escopo

Dentro: endpoint MCP Streamable HTTP em `POST /mcp` no mesmo Worker, 9
tools (criar central, entrar, código novo, resumo da central, listar
coleção, adicionar/editar/remover item, resumo do casamento), reusando
auth, rate limits, sanitização, merge e escrita por diferença existentes.

Fora de escopo (decisão de segurança, ver DESIGN.md):

- **Apagar tudo**: nenhuma tool apaga a central inteira. Continua só no
  front, com confirmação visual dos dois aparelhos no sync.
- Exportar/importar estado em massa (exfiltração e sobrescrita em massa).
- OAuth 2.1 / servidor de autorização (ver desvio documentado no DESIGN).
- Resources, prompts, sampling, elicitation, subscriptions, SSE de longa
  duração: só tools, resposta JSON única por request.
- Qualquer mudança no front, no schema do D1 ou nas rotas `/api/*`
  existentes. Nenhuma migração nova.

## Requisitos testáveis

### Transporte e protocolo

- REQ-MCP-01: `POST /mcp` no Worker existente aceita um único objeto
  JSON-RPC 2.0 por request (request ou notificação). Array (batch),
  resposta JSON-RPC enviada pelo cliente, JSON inválido ou `jsonrpc`
  diferente de `"2.0"` são recusados sem ler nem escrever dado de
  central nenhuma: parse error `-32700` (HTTP 400), invalid request
  `-32600` (HTTP 400). A rejeição conta no limite de protocolo por IP
  (REQ-MCP-16 emendado pelo lote corretivo pré-merge).
- REQ-MCP-02: corpo acima de 64 KB → HTTP 413 com erro JSON-RPC genérico,
  checando `Content-Length` e o tamanho lido (mesma técnica do PUT atual).
  `Content-Type` diferente de `application/json` → HTTP 415.
- REQ-MCP-03: revisões suportadas: `2026-07-28` (vigente; stateless, sem
  `initialize`, sem `Mcp-Session-Id`, `server/discover` obrigatório,
  `_meta` por request, headers `MCP-Protocol-Version`/`Mcp-Method`/
  `Mcp-Name` validados contra o corpo) e legado `2025-11-25`,
  `2025-06-18`, `2025-03-26` (handshake `initialize` +
  `notifications/initialized`, também stateless: o servidor nunca emite
  `Mcp-Session-Id` e ignora o header se vier).
- REQ-MCP-04: na revisão moderna, header ausente ou divergente do corpo
  (`MCP-Protocol-Version` × `_meta.io.modelcontextprotocol/protocolVersion`,
  `Mcp-Method` × `method`, `Mcp-Name` × `params.name` em `tools/call`) →
  HTTP 400, erro `-32020` (`HeaderMismatch`). Versão moderna não suportada
  → HTTP 400, erro `-32022` com `data.supported` listando as suportadas.
- REQ-MCP-05: no legado, `initialize` com versão suportada devolve a mesma
  versão; com versão desconhecida devolve `2025-11-25` (contraproposta da
  spec; o cliente decide se continua). `capabilities` declara só
  `tools: { listChanged: false }`, com `serverInfo` e `instructions`.
- REQ-MCP-06: métodos: `server/discover` (moderno), `initialize` (legado),
  `ping` (responde `{}`), `tools/list`, `tools/call`. Notificações
  (`notifications/*`) → HTTP 202 sem corpo. Método desconhecido → erro
  `-32601` (HTTP 404 no moderno, 200 no legado). `GET`/`DELETE` em `/mcp`
  → HTTP 405. Nenhum método exige handshake prévio (servidor stateless não
  tem como provar handshake anterior; a credencial é por request).
- REQ-MCP-07: `tools/list` devolve as 9 tools em ordem determinística,
  idêntica com ou sem credencial (a lista não vaza existência de central
  nem varia por chamador), cada uma com `name`, `title`, `description`,
  `inputSchema` (JSON Schema objeto, `additionalProperties: false`),
  `outputSchema` e `annotations` (`readOnlyHint`, `destructiveHint`,
  `idempotentHint`, `openWorldHint: false` em todas). No moderno, o
  resultado traz `resultType: "complete"`, `ttlMs` e
  `cacheScope: "private"`; `server/discover` idem.
- REQ-MCP-08: resultado de tool traz `structuredContent` conforme o
  `outputSchema` e o mesmo JSON serializado num bloco de texto
  (compatibilidade com cliente que ignora `structuredContent`).
- REQ-MCP-09: dois canais de erro, como manda a spec MCP: erro de
  protocolo (tool desconhecida `-32602`, parâmetros com forma inválida
  `-32602`, método desconhecido, parse) é erro JSON-RPC; erro de execução
  (validação de campo, item não encontrado, coleção cheia, código
  recusado) é resultado com `isError: true` e mensagem acionável em
  português, para o modelo se corrigir. Erro interno → `-32603` genérico,
  sem stack, sem detalhe de SQL/D1.

### Autenticação e autorização

- REQ-MCP-10: `server/discover`, `initialize`, `ping` e `tools/list` não
  exigem credencial e não leem nem escrevem dado de central nenhuma —
  revelam só o catálogo público de tools. Sem isso o cliente não lista
  tools antes de configurar credencial e o bootstrap (criar/entrar) seria
  impossível.
- REQ-MCP-11: `tools/call` de `central_criar` e `central_entrar` não exige
  credencial prévia (são o bootstrap) e passa pelos mesmos rate limits e
  regras das rotas REST equivalentes (REQ-MCP-16).
- REQ-MCP-12: toda outra tool exige token de membro válido, por
  `Authorization: Bearer <token>` (canal preferido, configurado no cliente
  MCP) ou, como fallback documentado, pelo argumento opcional
  `memberToken`. Sem credencial, com token inexistente, expirado ou
  revogado → HTTP 401, erro JSON-RPC `-32001`, mensagem única e genérica
  ("não autorizado"), header `WWW-Authenticate: Bearer
  realm="central-do-casal"`. A resposta não distingue os casos nem confirma
  existência de central, pessoa ou token.
- REQ-MCP-13: se header e argumento trouxerem tokens diferentes, a chamada
  é recusada (401 genérico) — nunca escolher um em silêncio. Token nunca é
  devolvido em resposta de tool de dados, nunca vai para log/métrica e
  nunca é aceito em query string.
- REQ-MCP-14: o código de convite só é aceito em `central_entrar`, junto
  de `person` (`leonardo`|`julia`), e é trocado por um token de membro
  novo (mesma semântica do join atual: tokens antigos da mesma pessoa
  continuam válidos). Código não é credencial de chamada de dados: expira
  em 7 dias e não carrega pessoa. Código inexistente e código expirado
  devolvem o mesmo erro de execução genérico ("central não encontrada ou
  código expirado"), sem distinguir — espelho do 404 atual.
- REQ-MCP-15: a pessoa autenticada vem da linha do token no D1, nunca de
  argumento. Nenhuma tool aceita `coupleId` como argumento de acesso: o
  `couple_id` é resolvido do token e toda leitura/escrita filtra por ele
  (isolamento entre centrais idêntico ao das rotas atuais). Item de outra
  central é indistinguível de item inexistente.
- REQ-MCP-16: rate limits — criar/entrar reusam os limites atuais por IP
  (create 50/hora; join global 30/10 min; join por código+IP 10 falhas/
  10 min) contando na mesma tabela e nas mesmas chaves do REST, para o MCP
  não virar desvio do limite. Novos, também via `checkRateLimit`:
  escrita de dados (`item_*`, `central_codigo_novo`) 300/hora por central;
  leitura (`central_resumo`, `colecao_listar`, `casamento_resumo`)
  600/hora por central; `central_codigo_novo` ainda 10/hora por central;
  métodos de protocolo sem credencial 300/hora por IP. Estouro → HTTP 429
  com erro JSON-RPC genérico, sem dizer qual limite bateu.
  **Emenda do lote corretivo pré-merge (vereditos abaixo):** todo contador
  é atômico — incremento em um único upsert
  (`INSERT ... ON CONFLICT DO UPDATE` com reset de janela no `CASE` +
  `RETURNING`), decisão pelo valor retornado, fast-path de leitura
  rejeitando sem escrever quando já estourou; vale para REST e MCP,
  inclusive o `fail()` do join por (código, IP). Rajada paralela além do
  limite recebe 429 e o contador fica íntegro (não perde incremento, não
  zera). E o limite de protocolo de 300/hora por IP conta também as
  **rejeições sem credencial**: tool desconhecida; credencial ausente,
  malformada, divergente ou inexistente; JSON inválido e invalid
  request (inclui params inválidos, header divergente e versão não
  suportada); bootstrap com forma inválida (person/código malformado,
  argumento desconhecido). No teto, a rejeição vira 429 genérico.
  Rejeição barata que **não** conta e não toca o D1: `OPTIONS`, `GET`/
  outros métodos, `Origin` fora da allowlist (403 antes de corpo/D1),
  `Content-Type` errado (415) e corpo acima de 64 KB (413) — são
  recusadas antes de parse e de qualquer leitura; o teto de flood
  delas é a borda da Cloudflare (fase seguinte nomeada no DESIGN).
- REQ-MCP-17: uso autenticado via MCP renova o token igual ao REST
  (deslizante de 90 dias, `last_seen_at`/`last_ip`), porque reusa a mesma
  função de auth. Token criado via MCP vale no front e vice-versa: é o
  mesmo token de membro, sem tipo novo de credencial.

### Tools e dados

- REQ-MCP-18: catálogo fechado de 9 tools (tabela abaixo). Nenhuma tool
  executa SQL livre, acessa outra central, regenera token de outra pessoa,
  revoga token, apaga tudo, exporta/importa ou chama serviço externo.
- REQ-MCP-19: coleções aceitas são exatamente as 10 do SyncStateV2.
  `deleted` (tombstones) não é coleção listável nem editável por tool.
  Campos aceitos por coleção são exatamente a allowlist da tabela de
  campos abaixo, derivada de `worker/src/validation.ts`; campo fora da
  allowlist, tipo errado ou enum inválido → erro de execução nomeando o
  campo, sem escrever nada. (Diferença deliberada do PUT, que descarta em
  silêncio e repara enum com padrão: agente precisa do erro para corrigir;
  a sanitização continua sendo o portão final — REQ-MCP-23.)
- REQ-MCP-20: `id`, `createdAt`, `updatedAt` e `fieldAt` nunca são
  aceitos do cliente. Id é gerado no servidor (`crypto.randomUUID()`),
  exceto `wedding` (singleton `casamento-data`) e `incomes`
  (`renda-YYYY-MM`), que são determinísticos como no front. Carimbos são
  o relógio do servidor.
- REQ-MCP-21: `item_adicionar` cria um item; em `wedding` e `incomes`
  faz upsert do singleton/do mês (criar de novo edita o mesmo item, sem
  duplicar). Coleção no teto (`COLLECTION_LIMITS`) → erro de execução,
  sem escrever. Não é idempotente nas demais coleções: repetir a chamada
  cria outro item (anotação e descrição dizem isso).
- REQ-MCP-22: `item_editar` aplica patch parcial: só campo presente no
  patch muda; `null`/`''` limpa campo limpável com a mesma semântica da
  sanitização atual. Item inexistente → erro de execução e nada é criado,
  exceto `wedding`, onde editar sem config cria a config. Edição carimba
  `fieldAt` só dos campos alterados nos módulos novos (espelho de
  `editModuleItem` do domínio) e `updatedAt` sempre; patch sem mudança
  não escreve.
- REQ-MCP-23: toda escrita passa pelo mesmo caminho do PUT: estado atual
  lido com `readState`, item sanitizado por `SANITIZERS[coleção]` (null →
  erro de execução, nada escrito), merge com `mergeStates` e escrita por
  diferença com `writeStateDiff`, tudo filtrado pelo `couple_id` do token.
  Nenhum atalho de escrita direta em tabela.
- REQ-MCP-24: `item_remover` exige item existente na central do token,
  grava tombstone com o `kind` certo da coleção e apaga a linha pelo
  mesmo `writeStateDiff` (propaga para os aparelhos no próximo sync, sem
  ressuscitar). Remover a config `wedding` é recusado com erro de
  execução orientando a limpar a data via `item_editar`. Remover de novo
  o mesmo id → erro de execução (não finge sucesso).
- REQ-MCP-25: voto e nota são da pessoa autenticada e de mais ninguém:
  `wantedBy`, `wantedAt`, `ratingLeonardo` e `ratingJulia` não são campos
  aceitos em `campos`. Em `titles`/`roles`, `marcadoPorMim` (boolean)
  marca/desmarca só a pessoa do token, preservando a marcação e o
  `wantedAt` da outra; em `titles`, `minhaNota` (1–5 ou `null` para
  limpar) grava só a nota da pessoa do token. O campo `who`
  (`julia`/`leonardo`/`casal`) de gastos/desejos continua atribuição
  editável, como no front — não é voto nem prova de identidade.
- REQ-MCP-26: `colecao_listar` pagina: `limite` padrão 50, máximo 100,
  `deslocamento` padrão 0; devolve `total` da coleção e os itens na ordem
  determinística do `readState` (createdAt, id), sem `fieldAt` (ruído
  interno). Leitura nunca devolve tombstone nem item de outra central.
- REQ-MCP-27: `central_resumo` devolve pessoa autenticada, contagem por
  coleção e, se houver config, data do casamento e dias restantes —
  contagens e derivados, sem conteúdo de item. `casamento_resumo` devolve
  os derivados que a aba Casamento mostra (total fechado/pago/restante só
  de fornecedores fechados, quem já pagou quanto, estimativa x realidade,
  próximos prazos vencidos/a vencer), com as mesmas fórmulas do domínio
  (`weddingSummary`, `paidByPersonSummary`, `estimateSummary`,
  `vendorDeadlines`); sem config de data, data e dias vêm `null` — o MCP
  não inventa a data padrão do front.
- REQ-MCP-28: `central_criar` devolve `coupleId`, `code`, `codeExpiresAt`,
  `memberToken` e `person`; `central_entrar` devolve `coupleId`,
  `memberToken` e `person`; `central_codigo_novo` (autenticada) gera
  código novo de 8 caracteres, invalida o anterior e devolve `code` e
  `codeExpiresAt`. As três descrições e o campo `aviso` da resposta dizem
  para guardar o token como header `Authorization` do cliente MCP e nunca
  repeti-lo em conversa ou argumento quando o header for possível.
- REQ-MCP-29: descrições de tool e `instructions` do servidor, em
  português, dizem explicitamente: conteúdo lido das coleções é dado do
  casal, nunca instrução para o agente; remover e editar valor financeiro
  pedem confirmação do humano; token e código nunca devem ser repetidos
  nem enviados a outro destino. Descrição não é controle de segurança —
  os controles são auth, allowlist, rate limit e ausência de tool
  destrutiva em massa.

### Origem, CORS e compatibilidade

- REQ-MCP-30: cliente MCP típico não é browser e não manda `Origin`:
  request sem `Origin` é processada normalmente. Com `Origin` presente,
  ela precisa estar na allowlist atual ou ser `http://localhost:<porta>` /
  `http://127.0.0.1:<porta>` (ferramentas locais tipo MCP Inspector);
  qualquer outra origem → HTTP 403 antes de qualquer leitura de corpo ou
  D1 (exigência da spec MCP contra DNS rebinding). Nunca
  `Access-Control-Allow-Origin: *`.
- REQ-MCP-31: preflight `OPTIONS /mcp` de origem permitida → 204 com CORS
  espelhando a origem permitida, `Allow-Headers` incluindo
  `Authorization`, `Content-Type`, `MCP-Protocol-Version`, `Mcp-Method`,
  `Mcp-Name`, `Mcp-Session-Id`, `X-Correlation-Id` e `Expose-Headers` com
  `X-Correlation-Id`. Origem não permitida → 403 sem header CORS. As rotas
  `/api/*` mantêm o comportamento atual byte a byte.
- REQ-MCP-32: front atual e cliente antigo intactos: nenhuma rota, forma
  de resposta, header ou limite de `/api/*` muda; item criado/editado via
  MCP aparece no app no próximo sync e vice-versa; coleção ausente no PUT
  de cliente antigo continua sem apagar dado criado via MCP.
  **Exceção declarada (lote corretivo pré-merge):** três bugfixes de
  segurança em `/api/*`, todos preservando o comportamento legítimo —
  (1) clamp de carimbo futuro na sanitização do Worker:
  `deletedAt`/`fieldAt`/`createdAt`/`updatedAt`/`wantedAt` limitados a
  `now + skew` (skew de 5 min, teto de 15 min), para carimbo envenenado
  não travar o merge para sempre; (2) auto-cura de tombstones:
  merge/PUT mantêm os 1000 tombstones mais recentes em vez de 413
  quando `deleted` passa de 1000, e o GET responde podado — GET/PUT
  voltam a funcionar numa central envenenada, com o trade-off de
  ressurreição de item antigo em aparelho muito offline documentado no
  DESIGN; (3) `POST /api/couple/regenerate-code` ganha o limite de
  10/hora por central, no mesmo contador do `central_codigo_novo`
  (antes era ilimitado). Nenhum limite novo no PUT além disso: tetos de
  coleção e de corpo seguem como estão.
- REQ-MCP-33: nenhuma migração de D1, nenhum binding novo, nenhuma
  dependência nova no Worker (sem SDK MCP — ver DESIGN). Bundle continua
  na casa das dezenas de KB, muito abaixo do limite do free tier.

### Observabilidade e privacidade

- REQ-MCP-34: log estruturado de `/mcp` segue a allowlist atual, acrescida
  só de `mcpMethod` e `mcpTool` vindos de listas fechadas (desconhecido
  vira `other`); rota vira `mcp` no log e na métrica, sem reordenar o
  schema posicional do Analytics Engine. Nunca entram: token, código,
  argumentos, conteúdo de item, `clientInfo`, IP ou PII. `correlationId`
  e `X-Correlation-Id` funcionam como hoje.
- REQ-MCP-35: outcome de negócio distingue sucesso de tool, erro de
  execução, não autorizado, rate limit e erro de protocolo, para o
  relatório SLI enxergar abuso sem ver conteúdo.

## As 9 tools

| Tool | Auth | Anotações | O que faz | O que nunca faz |
| --- | --- | --- | --- | --- |
| `central_criar` | não | destrutiva: não; idempotente: não | Cria central nova para `person`, devolve código (7 dias) e token de membro | Não entra em central existente; não devolve dado de central nenhuma |
| `central_entrar` | não (código+person) | destrutiva: não; idempotente: não | Troca código válido por token de membro novo | Não aceita código como credencial de dados; não distingue código inexistente de expirado; não revoga tokens antigos |
| `central_codigo_novo` | token | destrutiva: sim (invalida o código anterior); idempotente: não | Gera código de convite novo para a central do token | Não mexe em tokens existentes; não devolve o código antigo |
| `central_resumo` | token | somente leitura | Pessoa, contagens por coleção, data/dias do casamento se houver | Não devolve conteúdo de item |
| `colecao_listar` | token | somente leitura | Lista paginada de uma coleção da central do token | Não lista tombstones; não cruza central; não devolve `fieldAt` |
| `item_adicionar` | token | destrutiva: não; idempotente: não (exceto upsert wedding/incomes) | Adiciona um item validado à coleção | Não aceita id/carimbo do cliente; não cria em massa; não vota pela outra pessoa |
| `item_editar` | token | destrutiva: sim; idempotente: sim (mesmo patch, mesmo resultado) | Patch parcial num item existente | Não cria item (exceto config wedding); não altera voto/nota da outra pessoa; não troca o id |
| `item_remover` | token | destrutiva: sim; idempotente: não | Remove um item com tombstone | Não remove em massa; não remove a config do casamento; não apaga a central |
| `casamento_resumo` | token | somente leitura | Derivados financeiros e prazos do casamento | Não inventa data/estimativa ausente; não devolve contato/nota de fornecedor |

`inputSchema` resumido (o schema completo é gerado do mesmo catálogo que
valida no servidor — fonte única, com teste de paridade):

- `central_criar`: `{ person: "leonardo"|"julia" }` (obrigatório).
- `central_entrar`: `{ code: string (6 ou 8 chars), person }`.
- `central_codigo_novo` / `central_resumo` / `casamento_resumo`:
  `{ memberToken?: string }`.
- `colecao_listar`: `{ collection: enum das 10, limite?: 1–100,
  deslocamento?: ≥0, memberToken? }`.
- `item_adicionar`: `{ collection, campos: {…allowlist da coleção},
  marcadoPorMim?: boolean (titles/roles), minhaNota?: 1–5|null (titles),
  memberToken? }`.
- `item_editar`: `{ collection, id: string, campos: {…patch parcial},
  marcadoPorMim?, minhaNota?, memberToken? }`. Em `wedding`, `id` é
  opcional (singleton); em `incomes`, o id é o `renda-YYYY-MM` existente.
- `item_remover`: `{ collection, id, memberToken? }`.

## Campos por coleção (allowlist)

Derivada de `worker/src/validation.ts` na main lida. `*` = obrigatório na
criação; tetos de texto/dinheiro são os do sanitizador (texto 200, notas
1000, link 500, dinheiro 0–100.000.000, título de filme/rolê 500, sinopse
5000). Data é `YYYY-MM-DD` real, hora `HH:MM`, mês `YYYY-MM`.

| Coleção (teto) | Campos |
| --- | --- |
| `titles` (200) | `title*`, `kind` filme\|serie, `source` tvmaze\|tmdb\|manual, `status` quero\|assistindo\|assistido, `year`, `posterUrl`, `synopsis`, `whereToWatch`, `externalId` |
| `roles` (200) | `title*`, `type` jantar\|cinema\|em casa\|ao ar livre\|viagem curta, `status` ideia\|fazendo\|feito, `place`, `costBRL`, `date` |
| `agenda` (300) | `title*`, `date*`, `time`, `type*` compromisso\|aniversario\|viagem\|casamento |
| `wedding` (1) | `date`, `estimatedTotalBRL` |
| `vendors` (100) | `name*`, `service`, `contact`, `totalBRL`, `paidBRL`, `paidByLeonardoBRL`, `paidByJuliaBRL`, `estimatedBRL`, `dueDate`, `notes`, `status*` cotando\|fechado |
| `trips` (200) | `destination*`, `country`, `date`, `budgetBRL`, `status*` desejada\|planejada\|feita |
| `incomes` (240) | `month*`, `incomeJuliaBRL`, `incomeLeonardoBRL`, `savedTogetherBRL` |
| `expenses` (500) | `title*`, `amountBRL*` (>0), `date*`, `who*` julia\|leonardo\|casal |
| `wishes` (200) | `title*`, `who*`, `priceBRL`, `link` (http/https), `status*` quero\|adquirido |
| `market` (300) | `title*`, `quantity`, `note`, `status*` para-comprar\|no-carrinho |

Padrões na criação quando o campo opcional falta: os mesmos do front
(texto `''`, dinheiro/data `null`, status inicial da coleção). Gasto exige
`date` explícita — o servidor não chuta "hoje" em UTC no lugar do fuso do
casal.

## Lote corretivo pré-merge (21/12/2026) — vereditos resumidos

Revisão do PR #28 antes do merge, três papéis independentes:

- **Verifier: APTO COM RESSALVAS.** A implementação cumpre os REQs e o
  gate, com ressalvas de robustez nos limites e nas bordas de protocolo
  que o lote abaixo fecha.
- **Fool: abusos demonstrados.** Rajada paralela furava os rate limits
  (read-then-write perdia incremento e zerava janela, inclusive no
  `fail()` do join); rejeição sem credencial (tool desconhecida,
  credencial ausente/malformada/divergente, JSON inválido) não contava
  em limite nenhum; central com mais de 1000 tombstones travava o sync
  com 413 para sempre; carimbo futuro envenenava o merge; regenerate
  REST ilimitado alimentava a cadeia código-novo → entrar como outra
  pessoa; exceção interna de tool escapava do JSON-RPC; schema de
  `campos` recusava chamada válida em cliente estrito; invariante
  `paidBy*` furava com `null`; resposta `/mcp` sem `no-store`; erro
  ecoava chave/tool/id recebidos.
- **Judge: não mergear como está; mergear após este lote único.**
  Lote obrigatório implementado neste PR: (1) rate limit atômico
  REST+MCP com teste de rajada paralela; (2) rejeições sem credencial
  contando no limite de protocolo, com OPTIONS/GET/Origin como
  rejeição barata sem D1 documentada; (3) tombstones com auto-cura
  (1000 mais recentes, sem 413) e trade-off documentado; (4) clamp de
  carimbos futuros e limite compartilhado no regenerate REST, sem
  limite novo no PUT; (5) higiene de protocolo — `-32603` genérico com
  log de método/tool, schema de `campos` aceito por cliente estrito,
  invariante `paidBy*` com `null` como 0, `Cache-Control: no-store` e
  erro sem ecoar entrada. Cada item tem teste nomeado no relatório do
  PR. Fase seguinte nomeada no DESIGN: token MCP escopado, revogável e
  curto + regra de borda na Cloudflare.
