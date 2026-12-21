# Endurecimento do MCP — SPEC (token MCP escopado, revogável e curto)

Método TLC Spec Driven: Specify → Design → Tasks → Execute. Implementada
em 21/12/2026 (T1–T7) no worktree da fase, sem push — integração, push
único e deploy pelo coordenador após Verifier/Fool/Judge. Estado dos
riscos: 3 mitigado parcial declarado (confirmado/preview), 4 aceito com
gatilho (OAuth), 5 mitigado (merge declarado + esperadoAtualizadoEm);
borda Cloudflare (Browser Integrity Check/rate limiting) registrada
como pendente nomeado no `MCP.md` e na emenda do ADR-012. As tasks
estão em `TASKS.md`. É a "fase seguinte nomeada" no DESIGN do MCP
(`.specs/features/mcp/DESIGN.md`, risco aceito 9) e fecha os riscos 3/4/5
desta fase (prompt injection, OAuth, conflito aparelho × agente — disposição
de cada um no DESIGN).

Base lida: main remota `4d6927b` (merge do PR #28, MCP em produção),
conferida arquivo a arquivo contra o remoto (264/264 idênticos ao worktree
de referência `work-mcp`). Sessão real do casal: intocada sempre — teste só
em central descartável.

## Contexto e problema

Hoje o agente usa o **token de membro** (REQ-MCP-17): credencial total da
central, 90 dias deslizantes renovados a cada uso, sem revogação
(`revoked_at` existe e nenhum endpoint escreve), vale no front e no MCP.
Quem vaza esse token (log de host, fallback `memberToken` em argumento,
print) entrega a central inteira até ele ficar 90 dias sem uso — e pode
ainda gerar código novo e entrar como a outra pessoa (risco aceito 7 do
DESIGN do MCP).

Esta fase cria uma credencial própria para agente: **token MCP** escopado
(leitura/escrita), de vida curta e fixa, revogável na hora, emitido só a
partir de sessão autenticada por token de membro, e deprecia o token de
membro no `/mcp` sem quebrar quem conectou com ele hoje.

Estado atual que esta spec preserva (lido no código):

- `authMember` (`worker/src/index.ts`): SHA-256 hex via WebCrypto
  (`crypto.subtle.digest`), busca por `token_hash` UNIQUE em
  `couple_members`, rejeita expirado/revogado, renova deslizante e grava
  `last_seen_at`/`last_ip` a cada uso. Pessoa vem da linha do token.
- Código de convite de 8 caracteres, 7 dias, só serve para entrar.
- Rate limits atômicos em `join_attempts` via `checkRateLimit`
  (upsert + `RETURNING`); MCP: leitura 600/hora e escrita 300/hora **por
  central**, código novo 10/hora por central, protocolo sem credencial
  300/hora por IP contando rejeição (REQ-MCP-16 emendado).
- Logs por allowlist: nunca token, código, argumento, conteúdo, IP ou PII
  (`worker/src/observability.ts`, `OBSERVABILITY.md`).
- Merge por campo com `fieldAt` nos módulos novos; escalares
  last-write-wins por `updatedAt` em títulos/rolês; voto por pessoa via
  `wantedAt`, nota por pessoa preservada; tombstone vence item com
  `deletedAt >= updatedAt`.
- Worker sem cron trigger, sem dependência de runtime, free tier
  (10 ms CPU/invocação). Migrações D1 0001–0004 aplicadas pelo job de
  deploy antes do `wrangler deploy`.

## Escopo

Dentro: tabela nova `mcp_tokens` (migração 0005 aditiva); emissão, listagem
e revogação por REST autenticado por token de membro; UI mínima atrás da
faixa Central; auth do `/mcp` aceitando token MCP com escopo por tool;
confirmação server-side para operação destrutiva/financeira; concorrência
otimista opcional em editar/remover; janela de deprecação do token de
membro no MCP com métrica de uso; atualização de `MCP.md`, ADR-012 (emenda)
e `OBSERVABILITY.md`.

Fora de escopo (decisão registrada no DESIGN):

- OAuth 2.1 / authorization server (risco 4: aceitar nesta fase).
- Tools de gestão de token no MCP (emitir/listar/revogar via tool) — a
  gestão é UI + REST; token MCP nunca gere token.
- Escopo por coleção (inclusive escopo próprio de casamento — decisão e
  justificativa no DESIGN, D2).
- Revogação de token de membro / "sair da central" no servidor (decisão
  do Leonardo de 06/12/2026 continua valendo; esta fase revoga só token
  MCP).
- Regra de borda na Cloudflare (rate limiting/WAF) para flood de rejeição
  barata: continua nomeada como fase própria, dono Leonardo (exige acesso
  ao dashboard/token com escopo que o CI não tem).
- Qualquer mudança em forma de resposta das rotas `/api/*` existentes;
  rotas novas são aditivas.

## Requisitos testáveis

### Token MCP: forma, emissão e ciclo de vida

- REQ-HARD-01: token MCP tem formato `mcp_` + 43 caracteres base64url de
  32 bytes de `crypto.getRandomValues` (256 bits). O prefixo distingue a
  credencial sem tocar o D1 (roteamento de auth, redação em log do host,
  secret scanning) e nunca aparece em token de membro. Token fora do
  formato é credencial inválida: mesmo 401 genérico do REQ-MCP-12,
  contando no limite de protocolo por IP.
- REQ-HARD-02: emissão só por `POST /api/mcp-tokens`, autenticado por
  token de membro válido (header `Authorization: Bearer`, mesmo funil das
  rotas `/api/*` autenticadas). Sem credencial, com token MCP ou com
  código de convite → 401 genérico, sem criar nada. A pessoa e a central
  do token emitido são as do token de membro chamador; nenhum campo do
  corpo escolhe pessoa ou central (corpo com `person`/`coupleId` é
  ignorado ou recusado — nunca obedecido; teste prova os dois).
- REQ-HARD-03: corpo da emissão: `{ label, scopes, validityDays }`.
  `label` obrigatório, texto aparado de 1–60 caracteres (nome do agente/
  cliente, ex.: "Muse do Leo"); `scopes` lista não vazia, subconjunto de
  `["leitura", "escrita"]`, sem repetição; `validityDays` inteiro de 1 a
  90, padrão 30 quando ausente. Fora disso → 400 nomeando o campo, sem
  criar nada. Escopo desconhecido nunca é aceito nem gravado.
- REQ-HARD-04: validade é **fixa** (não deslizante, ao contrário do token
  de membro): `expires_at = emissão + validityDays`, e uso nenhum renova.
  Token expirado → 401 genérico no `/mcp`, indistinguível de inexistente
  ou revogado. Teto de 90 dias é do servidor: pedir mais é 400, nunca
  clamp silencioso.
- REQ-HARD-05: a resposta da emissão (201) é a **única** vez que o valor
  aparece: `{ id, token, label, scopes, person, createdAt, expiresAt }`,
  com `Cache-Control: no-store`. Nenhuma outra rota, tool, log ou métrica
  devolve o valor ou o hash. Listagem (REQ-HARD-07) nunca traz `token`
  nem `token_hash`.
- REQ-HARD-06: no D1 só o SHA-256 hex do token inteiro (com prefixo),
  pela mesma `sha256Hex` WebCrypto do token de membro — viável e já
  provado neste Worker (custo desprezível nos 10 ms). A autenticação
  busca pela coluna `token_hash` UNIQUE (índice do SQLite) e **nunca
  compara token cru**; se algum caminho precisar comparar hashes em
  código, é comparação de tempo constante sobre os bytes do hash, nunca
  `===` sobre o valor recebido. Dump do D1 não entrega token utilizável
  (256 bits não se força; hash sem sal é suficiente para segredo de alta
  entropia — mesmo argumento do token de membro atual).
- REQ-HARD-07: `GET /api/mcp-tokens` (token de membro) lista os tokens
  MCP **da central** (das duas pessoas, para transparência do casal):
  `{ id, label, scopes, person, createdAt, expiresAt, lastUsedAt,
  revokedAt }`, ordenados por criação. Token de outra central nunca
  aparece. Expirados e revogados aparecem marcados enquanto a linha
  existir (REQ-HARD-11), para o casal enxergar o que já morreu.
- REQ-HARD-08: revogação por `DELETE /api/mcp-tokens/:id` (token de
  membro): grava `revoked_at = agora` e vale **imediatamente** — a
  próxima chamada `/mcp` com aquele token recebe 401 genérico (auth lê o
  D1 a cada request, sem cache). Qualquer pessoa da central revoga
  qualquer token MCP da central (emergência: um revoga o agente vazado do
  outro); emitir continua sendo só para si (REQ-HARD-02). Id inexistente
  ou de outra central → 404 genérico idêntico (não confirma existência).
  Revogar de novo é idempotente: 204 sem mudar `revoked_at` original.
- REQ-HARD-09: teto de tokens ativos (não revogados e não expirados):
  10 por pessoa. Emissão além do teto → 409 nomeando o teto, sem criar.
  Emissão limitada a 10/hora por central e revogação a 30/hora por
  central, no mesmo `checkRateLimit` atômico (chaves `mcp-token-create|`
  e `mcp-token-revoke|` + coupleId); estouro → 429 genérico. Listagem
  conta no limite de leitura existente do REST? Não: ganha chave própria
  `mcp-token-list|` 120/hora por central, para não virar oráculo de
  varredura barato.
- REQ-HARD-10: migração `0005_mcp-tokens.sql` **aditiva**: tabela nova
  `mcp_tokens` (`id` PK, `couple_id` FK, `person` CHECK
  leonardo/julia, `label`, `token_hash` UNIQUE, `scopes` TEXT,
  `created_at`, `expires_at`, `revoked_at` NULL, `last_used_at` NULL),
  índice `(couple_id, person)` para listagem/teto e índice em
  `expires_at` para limpeza. Nenhuma tabela existente é alterada,
  nenhuma linha é reescrita; Worker antigo ignora a tabela nova e o
  rollback do Worker não exige desfazer a migração. `scopes` gravado
  como lista separada por vírgula validada na emissão; na leitura,
  escopo desconhecido ou lista vazia = token sem escopo nenhum
  (fail-closed: autentica, mas nenhuma tool de dados passa).
- REQ-HARD-11: limpeza sem cron (o Worker não tem trigger): na emissão e
  na listagem, apaga oportunisticamente linhas **da própria central**
  revogadas ou expiradas há mais de 30 dias, em uma query limitada. A
  limpeza nunca apaga token ativo nem linha de outra central, e falha de
  limpeza não bloqueia emissão/listagem.

### Escopos e proibições

- REQ-HARD-12: dois escopos, e só dois: `leitura` e `escrita`.
  `escrita` **implica** `leitura` (agente que edita precisa listar para
  achar o item; token só-escrita seria inútil e empurraria o casal a
  emitir dois tokens). A implicação é do servidor, declarada na UI e no
  `MCP.md`: token emitido só com `escrita` lê e escreve; token só com
  `leitura` só lê. Casamento (`wedding`, `vendors`, `casamento_resumo`)
  fica **dentro** de `leitura`/`escrita`, sem escopo próprio nesta fase
  (justificativa e gatilho de revisão no DESIGN, D2).
- REQ-HARD-13: matriz tool × escopo, cobrada no servidor a cada chamada:
  `central_resumo`, `colecao_listar`, `casamento_resumo` exigem leitura
  (ou escrita, pela implicação); `item_adicionar`, `item_editar`,
  `item_remover` exigem escrita. Escopo insuficiente → erro de execução
  (`isError: true`) nomeando o escopo que falta (informação pública do
  catálogo), sem ler nem escrever dado, contando no limite por token
  (REQ-HARD-17) e com outcome próprio no log (REQ-HARD-31). Não é 401:
  a credencial é válida, falta permissão — o agente precisa saber que
  deve pedir token novo ao humano, não tentar de novo.
- REQ-HARD-14: token MCP **nunca**, em nenhum transporte:
  (a) gera código de convite — `central_codigo_novo` com token MCP é
  recusado como escopo insuficiente mesmo com `escrita` (fecha a cadeia
  código-novo → entrar como outra pessoa para agente);
  (b) entra como outra pessoa — `central_entrar`/`central_criar`
  ignoram credencial apresentada e nunca devolvem token de membro para
  quem já apresentou token MCP (ver também REQ-HARD-21);
  (c) emite, lista ou revoga token — as rotas `/api/mcp-tokens*` só
  aceitam token de membro (REQ-HARD-02/07/08) e não existe tool de
  gestão;
  (d) apaga tudo, exporta/importa ou remove em massa — continua não
  existindo tool para isso (REQ-MCP-18 preservado);
  (e) usa as rotas REST de dados — token MCP em `/api/sync`,
  `/api/couple/regenerate-code` ou `/api/telemetry` é 401 genérico
  (o funil REST só conhece token de membro; o prefixo `mcp_` nem chega
  à busca em `couple_members`).
- REQ-HARD-15: a pessoa do token MCP é a pessoa emissora, gravada na
  linha e resolvida dela a cada chamada — nunca de argumento.
  `marcadoPorMim`/`minhaNota` (REQ-MCP-25) votam e dão nota só por essa
  pessoa; token emitido pela Júlia não vota pelo Leonardo nem com
  argumento forjado. `central_resumo` devolve essa pessoa, como hoje.
- REQ-HARD-16: credencial no `/mcp` continua por header `Authorization:
  Bearer` (preferido) ou argumento. O argumento novo é `mcpToken`;
  `memberToken` continua aceito durante a janela de deprecação
  (REQ-HARD-20) e aceita qualquer uma das duas credenciais. Header,
  `mcpToken` e `memberToken` presentes com valores diferentes entre si
  → 401 genérico (extensão do REQ-MCP-13: nunca escolher em silêncio).
  Token nunca em query string, nunca devolvido em tool de dados, nunca
  em log/métrica.
- REQ-HARD-17: rate limits por token MCP, **além** dos por central
  atuais (os dois precisam passar, para N tokens não multiplicarem a
  quota da central): leitura 600/hora por token, escrita 300/hora por
  token, chaves `mcp-read|tok:<id>` / `mcp-write|tok:<id>` no mesmo
  contador atômico — a chave leva o `id` público da linha, nunca o valor
  nem o hash do token. Estouro de qualquer um → 429 genérico sem dizer
  qual limite bateu. Rejeição por escopo (REQ-HARD-13) e por confirmação
  ausente (REQ-HARD-23) contam no limite do token; rejeição sem
  credencial válida continua contando no limite de protocolo por IP
  (REQ-MCP-16).
- REQ-HARD-18: uso autenticado de token MCP atualiza `last_used_at` no
  máximo 1×/hora por token (`UPDATE ... WHERE id = ? AND (last_used_at
  IS NULL OR last_used_at < agora - 1h)`), para a listagem mostrar
  "usado por último" sem uma escrita D1 por chamada. `last_ip` **não** é
  gravado para token MCP (o log já não guarda IP; não criar o dado).
  Uso nunca estende `expires_at` (REQ-HARD-04).

### Migração e deprecação do token de membro no MCP

- REQ-HARD-19: no deploy desta fase, **nada quebra**: token de membro
  continua aceito no `/mcp` com os poderes atuais (inclusive
  `central_codigo_novo`), e cliente já conectado segue funcionando sem
  reconfigurar. Token MCP passa a ser o caminho documentado (`MCP.md`
  reescrito: conectar = emitir token na faixa Central e colar no cliente).
- REQ-HARD-20: janela de deprecação mínima de **60 dias** após o deploy.
  **Data-alvo de revisão do corte dual-accept: 60 dias após o deploy
  deste PR** — deploy esperado em 21/12/2026, data-alvo esperada
  **19/02/2027**; se o deploy atrasar, a data-alvo anda junto (sem push
  extra só para corrigir a data neste documento).
  Durante a janela, toda chamada `/mcp` autenticada registra no log o
  tipo de credencial (`authKind: member|mcp`, lista fechada —
  REQ-HARD-31), para o corte ser decidido com dado, não com chute. O
  corte (token de membro recusado no `/mcp` com o mesmo 401 genérico)
  só acontece em PR próprio, após a janela, com decisão registrada do
  Leonardo (emenda ao ADR-012) e `MCP.md` atualizado antes. Sem essa
  decisão, a janela se estende — o padrão é não quebrar.
- REQ-HARD-21: bootstrap passa a entregar token MCP: `central_criar` e
  `central_entrar` devolvem também `mcpToken` (escopos
  `leitura`+`escrita`, validade padrão de 30 dias, label
  `bootstrap-mcp`, pessoa = a do `person` da chamada) e o `aviso`
  orienta a configurar o `mcpToken` como header. Durante a janela,
  `memberToken` continua na resposta (compatibilidade); no corte
  (REQ-HARD-20), `memberToken` sai da resposta e do `outputSchema` das
  duas tools — agente que cria/entrar nunca mais recebe credencial
  total, e o humano entra no app com o código para emitir/gerir tokens
  na UI. O teto de 10 tokens ativos por pessoa (REQ-HARD-09) vale também
  para bootstrap: estourado, a tool devolve erro de execução orientando
  revogar na faixa Central, sem criar central nova nem token de membro
  de consolo (em `central_entrar`, sem emitir token nenhum).
- REQ-HARD-22: token de membro no front e nas rotas `/api/*` não muda em
  nada nesta fase (90 dias deslizantes, sem revogação, sair é local).
  A deprecação é só do uso dele como credencial MCP.

### Prompt injection: confirmação server-side (risco 3)

- REQ-HARD-23: operação destrutiva ou financeira exige parâmetro
  explícito `confirmado: true` no argumento da tool:
  `item_remover` sempre; `item_editar` quando o patch toca campo
  financeiro da coleção (lista fechada no catálogo: `vendors`
  total/paid/paidBy*/estimated, `expenses.amountBRL`,
  `incomes` qualquer campo de valor, `wedding.estimatedTotalBRL`,
  `roles.costBRL`, `wishes.priceBRL`, `trips.budgetBRL` — este
  último entrou no lote corretivo do Judge) ou limpa campo
  (`null`/`''`);
  `central_codigo_novo` sempre (só token de membro, REQ-HARD-14a).
  Sem `confirmado: true` → nada é escrito e a resposta é erro de
  execução com **preview** do que aconteceria (coleção, id, título/nome
  atual do item e, na edição, campo a campo valor atual → valor novo) e
  instrução de pedir confirmação ao humano e repetir com
  `confirmado: true`. Preview só mostra dado que o escopo de leitura já
  alcança (escrita implica leitura, REQ-HARD-12).
- REQ-HARD-24: `simular: true` em `item_editar`/`item_remover` devolve o
  mesmo preview como sucesso (`isError: false`, campo `simulacao: true`)
  sem escrever nada, mesmo com `confirmado: true` presente (simulação
  vence). `item_adicionar` em criação nova não exige confirmação (criar
  é reversível removendo; exigir confirmação para tudo treina o
  agente/humano a confirmar sem ler). **Ressalva do lote corretivo do
  Judge (bloqueador do Fool)**: upsert de `item_adicionar` sobre
  registro **existente** (`wedding`/`incomes`) é edição disfarçada —
  se o patch toca campo financeiro ou limpa campo, vale o mesmo
  comportamento do `item_editar` (sem `confirmado: true`: preview e
  nada escrito; `simular: true`: preview como sucesso), e o catálogo
  declara `confirmado`/`simular` também no `item_adicionar`.
  **Exceção registrada**: voto/nota da própria pessoa não disparam o
  gate — `minhaNota: null` limpa só a própria nota e `marcadoPorMim:
  false` desmarca só o próprio voto, rotina reversível; a exceção vale
  em `item_adicionar` e `item_editar` e não se estende a nenhum campo
  de `campos`.
- REQ-HARD-25: honestidade do controle, registrada na spec e nas
  descrições: `confirmado` é **fricção e auditoria, não prova de
  humano** — agente sob prompt injection pode mandar `confirmado: true`
  sozinho. O que ele compra: a chamada destrutiva nunca é um passo só a
  partir de conteúdo lido, o preview força o modelo a expor o alvo no
  transcript do host (onde a confirmação de tool do cliente e o humano
  enxergam), e a ausência de tool em massa continua limitando o estrago
  a um item por chamada dentro do rate limit. Descrições e
  `instructions` (REQ-MCP-29) são atualizadas para dizer isso sem
  prometer o que o servidor não prova.

### Conflito aparelho × agente (risco 5)

- REQ-HARD-26: comportamento do merge, declarado e testado (não muda
  nesta fase): edição via MCP carimba `fieldAt`/`updatedAt` com o
  relógio do servidor e vence edição concorrente de aparelho com carimbo
  mais antigo **no mesmo campo**; campo diferente do mesmo item sobrevive
  dos dois lados (merge por campo); voto/nota são por pessoa e não se
  atropelam; remoção via MCP grava tombstone que vence cópia de aparelho
  com `updatedAt` anterior e perde para edição de aparelho com carimbo
  posterior ao tombstone (item "volta" — comportamento atual do merge,
  documentado no `MCP.md`).
- REQ-HARD-27: concorrência otimista opcional e barata:
  `item_editar`/`item_remover` aceitam `esperadoAtualizadoEm` (o
  `updatedAt` que o agente leu em `colecao_listar`). Se o item atual tem
  `updatedAt` diferente, nada é escrito e o erro de execução devolve o
  estado atual do item (snapshot sem `fieldAt`) com aviso de conflito,
  para o agente reler e decidir com o humano. Sem o parâmetro, vale o
  last-write-wins atual (compatibilidade). `colecao_listar` e as
  respostas de `item_adicionar`/`item_editar` passam a incluir
  `updatedAt` do item (hoje a listagem já o carrega no item; a resposta
  de escrita ganha `atualizadoEm` explícito) para o agente poder usar o
  parâmetro sem adivinhar.

### UI mínima atrás da faixa Central

- REQ-HARD-28: gestão é UI, não tool (decisão e custo/risco no DESIGN,
  D5). Atrás do botão Central do painel "Nossa central"
  (`couple.component`), seção "Agentes (MCP)": emitir (label, escopos
  leitura/escrita com escrita implicando leitura explicado em uma linha,
  validade em dias com padrão 30 e teto 90), mostrar o token uma única
  vez com botão copiar e aviso de que não aparece de novo, listar tokens
  da central (label, pessoa, escopos, expira em, último uso, revogado/
  expirado marcados) e revogar com o diálogo de confirmação próprio do
  app. Sem sessão conectada, a seção não aparece. A faixa compacta
  conectado não cresce (regra UX vigente: status compacto, detalhe atrás
  do botão Central).
- REQ-HARD-29: a UI nunca guarda o valor do token MCP (nem
  localStorage, nem estado persistido): ele vive só na tela da emissão
  até sair dela. Label é texto do casal renderizado com escape do
  Angular (sem `innerHTML`). Erros da API (teto, rate limit, validação)
  aparecem em linguagem do casal, sem ecoar token.

### Observabilidade e privacidade

- REQ-HARD-30: log de `/mcp` e das rotas `/api/mcp-tokens*` segue a
  allowlist atual. Nunca entram: valor ou hash de token (membro ou MCP),
  label, código, argumento, conteúdo de item, IP ou PII. Rota nova entra
  no `routeLabel` como `mcp_tokens` (allowlist), sem reordenar o schema
  posicional do Analytics Engine.
- REQ-HARD-31: acréscimos fechados ao log do `/mcp`: `authKind`
  (`member`|`mcp`|`none`) e outcome `mcp_scope_denied` para escopo
  insuficiente; confirmação ausente e conflito otimista são
  `mcp_tool_error` (já existe). É o `authKind` que alimenta a decisão de
  corte do REQ-HARD-20 e o relatório SLI enxerga varredura de token MCP
  como pico de `unauthorized` em `route=mcp`, sem ver conteúdo.
- REQ-HARD-32: `MCP.md` reescrito para o fluxo novo (emitir na faixa
  Central → colar no cliente; bootstrap devolve `mcpToken`; escopos,
  validade, revogação, confirmação e conflito documentados; token de
  membro marcado como legado em deprecação com a janela), ADR-012
  emendado (token MCP como credencial de agente; OAuth continua fora com
  gatilho de revisão) e `OBSERVABILITY.md` atualizado com
  `authKind`/outcome/rota novos. Nenhum documento promete revogação de
  token de membro nem confirmação humana provada pelo servidor.

## Matriz resumida

| Tool / rota | Token de membro | MCP leitura | MCP escrita |
| --- | --- | --- | --- |
| `central_criar` / `central_entrar` | bootstrap (devolve `mcpToken` + legado na janela) | bootstrap idem, sem ganhar token de membro | idem |
| `central_codigo_novo` | sim, com `confirmado` | não | **não** |
| `central_resumo` / `colecao_listar` / `casamento_resumo` | sim (janela) | sim | sim (implica leitura) |
| `item_adicionar` | sim (janela) | não | sim |
| `item_editar` | sim (janela), `confirmado` se financeiro/limpar | não | idem |
| `item_remover` | sim (janela), com `confirmado` | não | sim, com `confirmado` |
| `POST/GET/DELETE /api/mcp-tokens*` | sim | não (401) | não (401) |
| `/api/sync`, regenerate, telemetry | sim | não (401) | não (401) |

## Critérios de aceite (o que Verifier/Fool/Judge vão cobrar)

Gate da casa: lint 0 warnings, unit + BDD verdes, typecheck do Worker,
build do front, contrato contra Worker local, um push por fase já
esperado verde, deploy provado como usuário sintético, sessão real
intocada. Além do gate, testes nomeados provando:

1. **Escalada de escopo**: token só-leitura em cada tool de escrita e em
   `central_codigo_novo` (também com escrita) → recusa sem escrever
   (estado antes = depois); token escrita lê (implicação); escopo
   adulterado na linha do D1 (desconhecido/vazio) → nenhuma tool de
   dados passa.
2. **Revogado/expirado valendo**: revogar e chamar na sequência → 401;
   token com `expires_at` no passado → 401; os dois indistinguíveis de
   token inexistente (mesmo status, corpo e header).
3. **Emissão com token MCP**: `POST /api/mcp-tokens` com token MCP
   (leitura e escrita), com código de convite e sem credencial → 401 e
   nenhuma linha criada; corpo com `person`/`coupleId` de outra central
   não emite para ela.
4. **Vazamento**: listagem e respostas de tool sem valor/hash; busca no
   log estruturado de uma sessão de teste não encontra token, hash nem
   label; token não aceito em query string.
5. **Enumeração**: revogar/listar id de outra central → 404 genérico/
   lista sem ele; varredura de token MCP inventado conta no limite de
   protocolo e bate 429; emissão além do teto e rajada de emissão batem
   nos limites próprios.
6. **Pessoa vinculada**: token da Júlia vota/dá nota só como Júlia;
   argumento tentando forjar pessoa é recusado/ignorado sem efeito.
7. **Confirmação**: remover sem `confirmado` não escreve e devolve
   preview; com `confirmado: true` remove com tombstone; editar campo
   financeiro sem confirmação não escreve; `simular: true` nunca
   escreve; adicionar criação nova não pede confirmação, mas upsert
   financeiro sobre existente (wedding/incomes) pede.
8. **Conflito**: editar com `esperadoAtualizadoEm` velho não escreve e
   devolve snapshot; com o atual, escreve; sem o parâmetro, LWW atual.
9. **Migração**: cliente com token de membro conectado antes do deploy
   continua chamando tool de dados depois (contrato); bootstrap devolve
   `mcpToken` que funciona no header; `authKind` aparece no log nos dois
   casos; front antigo sincroniza sem mudança (coleção ausente continua
   sem opinião).
10. **UI**: emitir → copiar → listar → revogar em central descartável
    (E2E no CI), faixa compacta sem crescer, token não persiste após sair
    da tela de emissão, label com HTML renderiza escapado.

## Follow-ups nomeados (lote corretivo do Judge, 21/12/2026)

Registrados para não virarem esquecimento silencioso; nenhum bloqueia
esta fase:

1. **Skips pré-deploy**: os probes de contrato
   (`test/contract/worker-mcp-tokens.test.mjs`) e do sintético de API
   (`test/synthetic/check-api.mjs`, ciclo pula se a emissão responder
   404) existem para o CI pré-deploy não travar contra o Worker
   antigo e se ativam sozinhos pós-deploy. Follow-up: após o deploy
   confirmado, remover os skips de transição para falha futura não
   passar calada. Dono: próxima fase/coordenador.
2. **Valor em memória na UI**: o token MCP emitido vive em memória do
   componente até sair da tela de emissão (nunca persistido,
   REQ-HARD-29). Follow-up: avaliar limpar o valor também ao fechar o
   painel Central ou por timeout curto. Dono: próxima fase de UI.
3. **`authKind: none` no bootstrap**: `central_criar`/`central_entrar`
   logam `authKind: none` mesmo quando uma credencial foi apresentada
   (e ignorada para autorizar). Follow-up: distinguir no log/métrica
   bootstrap com credencial apresentada, sem vazar tipo além da lista
   fechada. Dono: próxima fase de observabilidade.
4. **Borda Cloudflare**: Browser Integrity Check/rate limiting da zona
   `workers.dev` não é configurável pelo projeto; só some com
   **domínio próprio**. Dono: **Leonardo**.
5. **Binding de rate limit**: Workers Rate Limiting binding na entrada
   do `/mcp` avaliado e adiado (ADR-012): exige mudança de
   `wrangler.jsonc`/deploy sem prova local de que não derruba
   sync/sintético. Revisar com domínio próprio ou flood real no SLI.
   Dono: Leonardo (conta Cloudflare) com a próxima fase.
