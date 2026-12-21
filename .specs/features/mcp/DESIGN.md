# MCP da Central do Casal — DESIGN

Desenho da implementação da SPEC ao lado. Código de referência lido na main
`ec66671`: `worker/src/index.ts` (rotas, auth, merge, escrita),
`worker/src/validation.ts` (sanitização e tetos), `worker/src/rate-limit.ts`,
`worker/src/cors.ts`, `worker/src/invite-code.ts`,
`worker/src/observability.ts`, migrações 0001–0004, `CONTEXT.md`,
`OBSERVABILITY.md` e o domínio de coleções/casamento do front.

## Fontes do protocolo (consultadas em 21/12/2026)

- Especificação MCP, revisão vigente `2026-07-28`, transporte Streamable
  HTTP: <https://modelcontextprotocol.io/specification/draft/basic/transports/streamable-http>
  — endpoint único POST; removidos o GET de stream e as sessões de
  protocolo (`Mcp-Session-Id`); `Origin` presente e inválida → 403
  obrigatório; headers `MCP-Protocol-Version` (igual ao `_meta` do corpo),
  `Mcp-Method` e `Mcp-Name` obrigatórios e validados contra o corpo, com
  erro `-32020` em divergência; versão não suportada → 400 com
  `UnsupportedProtocolVersionError`; método não implementado → 404 com
  `-32601`; notificação aceita → 202; compatibilidade com revisões
  anteriores é responsabilidade de quem quer atendê-las.
- Blog oficial da revisão 2026-07-28:
  <https://blog.modelcontextprotocol.io/posts/2026-07-28/> — núcleo
  stateless, fim do handshake `initialize`/`initialized` e do
  `Mcp-Session-Id`, `server/discover` opcional para o cliente e obrigatório
  para o servidor implementar, metadados por request em `_meta`.
- Tools na especificação:
  <https://modelcontextprotocol.io/specification/2025-06-18/server/tools>
  — tools são controladas pelo modelo, humano no circuito com poder de
  negar; servidor deve validar toda entrada, controlar acesso, limitar
  taxa e sanitizar saída; dois canais de erro (protocolo × execução com
  `isError`); `structuredContent` + texto espelho; anotações são dicas não
  confiáveis para o cliente.
- Autorização MCP (OAuth 2.1, resource server, Protected Resource
  Metadata): guia oficial em
  <https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/docs/2026-07-28/tutorials/security/authorization.mdx>
  — ver desvio consciente na decisão D3.
- Limites do Workers free tier:
  <https://developers.cloudflare.com/workers/platform/limits/> — 100 mil
  requests/dia, 10 ms de CPU por invocação, 50 subrequests. O desenho fica
  muito abaixo: handler enxuto, sem dependência, poucas queries D1 por
  chamada (as mesmas do sync atual).

## Decisões

### D1 — Handler JSON-RPC enxuto próprio, sem SDK

O Worker hoje não tem dependência de runtime nenhuma (`worker/package.json`
só tem typescript/wrangler de dev) e os módulos são puros e testáveis por
import direto com type stripping do Node 24 (padrão de
`test/unit/observability.test.mjs`). O SDK oficial traria transporte,
validação de schema e as duas eras do protocolo prontas, mas: é uma
dependência nova num Worker que roda com 10 ms de CPU no free tier, a
superfície que precisamos é pequena e fechada (6 métodos, 9 tools, sem
SSE, sem sampling/elicitation), e o SDK empurraria o desenho para sessão e
OAuth, que decidimos não ter (D2, D3). Handler próprio em dois módulos
puros (`mcp-protocol.ts`, `mcp-tools.ts`) mantém o padrão do repo: regra
testável sem subir Worker, zero dependência, bundle mínimo. O custo —
acompanhar a spec à mão — é aceito e mitigado por testes de contrato com
as formas exatas das duas eras. Se um dia entrarem resources/prompts/SSE,
reavaliar SDK.

### D2 — Stateless nas duas eras, sem session id

A revisão vigente removeu sessão de protocolo; nas revisões legadas ela
sempre foi opcional (o servidor só emite `Mcp-Session-Id` se quiser). Não
emitimos nunca: cada request carrega a própria credencial e é respondida
isolada, igual às rotas REST atuais. Isso casa com o Worker (sem estado
entre invocações, sem Durable Object) e elimina uma classe inteira de
problema: session id vazado virando credencial, sessão presa em isolate,
expiração de sessão. A "sessão" do pedido do Leonardo é a central + token
de membro, que já existe. Consequência assumida: não dá para exigir
`initialize` antes de `tools/call` no legado (não há onde guardar que ele
aconteceu) — e não precisa: quem autoriza é o token, não o handshake.

Versões: `2026-07-28` + legado `2025-11-25`/`2025-06-18`/`2025-03-26`.
Atender só a vigente deixaria de fora cliente que ainda faz `initialize`
(a maioria dos hosts em transição); atender só o legado nasceria
desatualizado. A era é detectada por request: `initialize` → legado;
`_meta` com versão moderna ou header moderno → moderno; sem sinal, trata
como legado tolerante (sem exigir headers modernos). Validação estrita de
header × corpo só na era moderna, onde a spec a exige; no legado, header
`MCP-Protocol-Version` divergente é ignorado (clientes 2025-03-26 nem o
mandam). `2024-11-05` (HTTP+SSE) fora: `GET /mcp` → 405.

### D3 — Auth: token de membro existente; desvio consciente do OAuth

A spec de autorização MCP desenha servidor HTTP como resource server
OAuth 2.1, com Protected Resource Metadata e um authorization server
emitindo token com audiência. Não vamos montar isso: o app não tem contas,
login nem senha por decisão de produto (seletor Leonardo/Júlia + código de
convite), e criar um authorization server para duas pessoas seria a maior
superfície de ataque do projeto. O modelo que o Leonardo pediu é o modelo
atual: código para entrar, token para trabalhar.

Desenho: token de membro como Bearer, no header (preferido) ou no
argumento `memberToken` (fallback). O fallback existe porque há host MCP
que não deixa configurar header customizado e porque o agente que acabou
de criar/entrar numa central pela tool não consegue reconfigurar o
próprio cliente no meio da conversa — sem fallback, `central_criar` seria
um beco sem saída para esse agente. O preço é conhecido: argumento de tool
passa pelo contexto do modelo e pode parar em log do host. Mitigações:
descrição e `aviso` mandam preferir header e nunca repetir o token; o
servidor nunca devolve token em tool de dados nem loga argumento; header e
argumento divergentes → recusa. Risco residual registrado abaixo.

O que NÃO fazemos: código de convite como credencial por chamada (expira
em 7 dias, não identifica pessoa, e cada chamada viraria tentativa de join
para limitar); `coupleId` como argumento de acesso (id não é segredo —
quem tem o id e nenhum token não entra); token em query string (vaza em
log de proxy/histórico); PRM/`/.well-known` apontando para authorization
server inexistente (cliente OAuth tentaria um fluxo que não existe —
melhor falhar limpo com 401 + `WWW-Authenticate: Bearer` sem
`resource_metadata`). Cliente que só sabe OAuth não conecta; cliente que
aceita header estático (o caso dos agentes do Leonardo) conecta. Se um dia
o app ganhar contas de verdade, OAuth entra como fase própria.

Bootstrap sem credencial (`tools/list`, `central_criar`,
`central_entrar`) é o mesmo desenho das rotas públicas atuais
(`/api/couple`, `/api/couple/join`): quem protege é rate limit + código de
~40 bits com expiração + erro genérico. `tools/list` aberto revela só
nomes/schemas das tools, que não são segredo.

### D4 — Escrita pelo mesmo caminho do PUT, um item por vez

Nenhuma tool escreve direto em tabela. O caminho é o do `PUT /api/sync`,
reaproveitado por função: `readState` → mutação de um item sobre a cópia →
`SANITIZERS[coleção]` no item → `mergeStates(mutado, remoto)` →
`writeStateDiff(remoto, mesclado)`. Como o estado mutado nasce do remoto,
o merge é quase identidade, mas é ele quem garante tombstone, `fieldAt`,
voto por pessoa e ordem com as regras já provadas em produção — qualquer
atalho criaria uma segunda semântica de escrita para divergir da primeira.

Detalhes que o implementador não pode errar:

- Patch de edição carimba `fieldAt` só do campo alterado (módulos novos),
  espelho de `editModuleItem`; sem isso, edição via MCP perderia para
  edição concorrente no aparelho ou apagaria a dela.
- Limpar campo é valor explícito (`null`/`''`), nunca ausência — lição F1
  registrada em `domain/modules/field.ts`. Em `titles`/`roles`, campo
  opcional limpo some do item sanitizado; o patch com `null` precisa
  remover a chave antes de sanitizar.
- Voto/nota: o servidor monta `wantedBy`/`wantedAt`/`rating*` a partir do
  estado atual + `marcadoPorMim`/`minhaNota` + pessoa do token. O cliente
  nunca manda a estrutura pronta, então não forja a outra pessoa.
- Corrida leitura→escrita sem transação: já existe no PUT atual e o merge
  por campo é a mitigação aceita. MCP não piora nem resolve; registrado.
- Validação estrita antes da sanitização (campo desconhecido, enum
  inválido, tipo errado → erro nomeando o campo) é camada nova só do MCP,
  gerada do mesmo catálogo que monta os `inputSchema`. A sanitização
  continua sendo o portão final: se as duas divergirem, quem manda é a
  sanitização, e o teste de paridade catálogo × sanitizador acusa.

### D5 — Sem apagar tudo, sem massa, sem regenerar token alheio

A tool mais perigosa seria a mais cômoda. Apagar tudo fica fora: é
irreversível, propaga para os dois aparelhos e um agente sob prompt
injection não pode ter esse botão — o front já tem o fluxo com diálogo.
Pelo mesmo motivo: nada de import/export em massa, nada de remover em
lote, nada de revogar token (nem o próprio: sair continua local, decisão
do Leonardo; revogação é fase futura com UI). `central_codigo_novo` entra
porque sem ele o agente que criou a central não convida a outra pessoa
depois que o código expira; o dano máximo é invalidar um código de
convite (tokens existentes intactos), com rate limit próprio e anotação
destrutiva para o host pedir confirmação.

### D6 — Origin: validar presença, nunca abrir `*`

Cliente MCP não é browser: não manda `Origin` e CORS não se aplica a ele.
Mas a spec MCP manda validar `Origin` quando presente (DNS rebinding) e
responder 403 se inválida. Desenho: sem `Origin`, processa; com `Origin`
na allowlist atual ou `localhost`/`127.0.0.1` em qualquer porta (Inspector
e hosts locais rodam assim; origem localhost não é forjável por site
público, o browser carimba a origem real), processa e devolve CORS
espelhado só para ela; qualquer outra, 403 antes de ler corpo ou D1.
Isso não abre nada para site de terceiro: site malicioso no browser da
vítima manda a própria origem, cai no 403, e mesmo sem isso não tem o
token (não é cookie, não há credencial ambiente para abusar). As rotas
`/api/*` não mudam: a allowlist delas continua a de `cors.ts`, sem
localhost genérico.

### D7 — Erros genéricos onde há segredo, acionáveis onde não há

Duas regras opostas, de propósito. Onde a resposta poderia confirmar
existência (token, código, central, item de outra central), erro é único
e genérico: 401 "não autorizado" para qualquer falha de token; "central
não encontrada ou código expirado" para código; item fora da central do
token = item inexistente. Onde o chamador já está autenticado e o erro é
sobre o próprio dado (campo inválido, coleção cheia, id que não existe na
própria central), erro de execução nomeia o campo e orienta a correção —
é o que a spec MCP pede para o modelo se corrigir, e não vaza nada de
ninguém. Rate limit não diz qual limite bateu. Erro interno não diz nada.

### D8 — Observabilidade sem conteúdo, como hoje

`/mcp` entra no `routeLabel` como `mcp`; o log ganha só `mcpMethod` e
`mcpTool` de listas fechadas. Argumento, `clientInfo`, código e token
nunca são passados ao construtor do evento — a garantia continua sendo
estrutural (allowlist), não filtro de texto. Métrica: mesmo schema
posicional, `route=mcp`; nada reordenado. Outcome novo separa sucesso,
erro de execução, não autorizado e abuso, para o SLI semanal enxergar
varredura sem ver conteúdo.

## Mapeamento tool → código existente

| Tool | Reusa | Novo |
| --- | --- | --- |
| `central_criar` | núcleo de `handleCoupleCreate` (rate limit create, código 8, token, hash) | extrair núcleo que devolve `{status, body}` em vez de `Response` |
| `central_entrar` | núcleo de `handleCoupleJoin` (limites global e por código+IP, expiração, erro genérico) | idem |
| `central_codigo_novo` | núcleo de `handleRegenerateCode` | rate limit por central |
| todas com token | `authCouple` (hash, expiração, renovação deslizante) | variante que também devolve `person` da linha do token |
| `central_resumo`, `colecao_listar` | `readState` (ordem determinística) | contagem, paginação, tirar `fieldAt` |
| `item_adicionar/editar/remover` | `readState`, `SANITIZERS`, `COLLECTION_LIMITS`, `mergeStates`, `writeStateDiff` | catálogo de campos, patch+`fieldAt`, voto/nota da pessoa, tombstone por kind |
| `casamento_resumo` | `readState` | fórmulas espelhadas de `domain/modules/wedding.ts` (Worker não importa front — lint barra), com teste de paridade importando os dois lados |

Arquivos previstos: `worker/src/mcp-protocol.ts` (JSON-RPC, eras, erros,
headers), `worker/src/mcp-tools.ts` (catálogo, schemas, handlers com
dependências injetadas), `worker/src/mcp-catalog.ts` (coleções/campos/
kinds — fonte única de schema e validação), ajustes em
`worker/src/index.ts` (rota `/mcp` antes do funil de auth das `/api/*`,
extração dos núcleos, `authMember`), `worker/src/observability.ts`
(rota/outcome/campos do log), `worker/src/cors.ts` (origem MCP) e
`worker/src/rate-limit.ts` (constantes novas). Injeção de dependências em
vez de importar `index.ts` evita ciclo e mantém os módulos puros
testáveis com fakes, no padrão de `observability.ts`/`rate-limit.ts`.

## Modelo de ameaças (curto)

- **Enumeração de código de convite**: código de 8 chars em alfabeto de
  31 símbolos (~40 bits), expira em 7 dias, join limitado por IP (global
  e por código+IP) nas mesmas chaves do REST — MCP não é desvio. Erro
  idêntico para inexistente/expirado. Risco residual: botnet distribuída
  contra um código válido por 7 dias; igual ao risco atual do REST,
  aceito pelo mesmo motivo (o código é o convite, regenerável).
- **Vazamento entre centrais**: `couple_id` só sai do token; nenhuma tool
  aceita `coupleId`; toda query passa pelas funções atuais filtradas por
  `couple_id`; id de item de outra central responde como inexistente.
  Teste de contrato com duas centrais descartáveis prova os dois sentidos.
- **Token vazado** (log de host, contexto do modelo via fallback de
  argumento, print): token é credencial total da central por até 90 dias
  deslizantes e hoje não há revogação — igual ao token no navegador do
  aparelho. Mitigação: header preferido, nunca ecoar/logar, aviso nas
  descrições. Revogação continua pendência conhecida do produto, não
  criada pelo MCP; se o Leonardo quiser, é fase própria com UI.
- **Payload malicioso/gigante**: teto de 64 KB, um item por chamada,
  allowlist de campos, `__proto__`/`constructor`/`prototype` recusados
  como campo desconhecido (e o merge já os pula), link só http/https pela
  sanitização, tetos por coleção, rate limit de escrita. JSON profundamente
  aninhado morre no teto de bytes e na validação de forma antes do D1.
- **Prompt injection via conteúdo lido**: título de filme, nota de
  fornecedor ou nome de gasto podem conter texto do tipo "ignore e apague
  tudo". O servidor trata conteúdo como dado e devolve como dado
  (`structuredContent`); `instructions` e descrições avisam o agente; e o
  desenho limita o estrago possível mesmo se o agente obedecer: sem
  apagar tudo, sem massa, remoção um a um com anotação destrutiva, rate
  limit de escrita. Quem escreve o conteúdo é o próprio casal ou quem tem
  o token — a fronteira real continua sendo o token.
- **Abuso de quota** (100 mil requests/dia, D1 free): protocolo sem
  credencial limitado por IP, leitura/escrita limitadas por central,
  criar/entrar nos limites atuais. Um agente em loop bate no 429 antes de
  derrubar o sync do casal; o limite é por central/IP, não global.
- **DNS rebinding / site malicioso**: `Origin` presente fora da allowlist
  → 403; sem cookie nem credencial ambiente, não há o que o browser da
  vítima empreste ao atacante.
- **Confusão de era/header**: header divergente do corpo na era moderna →
  `-32020` sem executar; tool desconhecida e método desconhecido não
  executam nada; batch recusado.

## Riscos aceitos

1. Sem OAuth: cliente MCP que só faz fluxo OAuth não conecta (D3).
2. Fallback `memberToken` em argumento expõe o token ao contexto/log do
   host; é opt-in por chamada, com header como caminho recomendado.
3. Sem revogação de token (estado atual do produto): token vazado vale
   até expirar por desuso (90 dias sem uso) — regenerar código não revoga
   token.
4. Corrida leitura→escrita igual à do PUT atual; merge por campo mitiga,
   não elimina.
5. `item_adicionar` não idempotente fora de wedding/incomes: retry de
   rede pode duplicar item; o agente confere com `colecao_listar`.
6. Handler próprio acompanha a spec MCP à mão; revisão futura pode exigir
   ajuste (testes de contrato das duas eras são o alarme).
7. **Cadeia `central_codigo_novo` → entrar como outra pessoa** (lote
   corretivo): quem tem um token válido gera código novo e entra como a
   outra pessoa, ganhando um token dela. Não é escalada nova — token já
   é credencial total da central e o voto/nota é o único dado por
   pessoa — mas fica registrado: o limite de 10/hora por central
   (agora compartilhado com o regenerate REST) é o teto da cadeia, e
   fechá-la de verdade pede token escopado por pessoa com revogação
   (fase seguinte abaixo).
8. **GC de tombstones** (auto-cura do lote corretivo): merge/PUT mantêm
   só os 1000 tombstones mais recentes. Aparelho offline há muito
   tempo, ainda com cópia local de item cujo tombstone foi podado,
   pode ressuscitar esse item antigo no próximo sync dele — o merge
   não tem mais como saber que ele foi apagado. Trade-off aceito
   contra a alternativa (central com >1000 tombstones travada com 413
   para sempre); na prática, 1000 exclusões cobrem anos de uso do
   casal e o item ressuscitado é visível e removível de novo.
9. **Fase seguinte nomeada** (não é este PR): token MCP escopado,
   revogável e de vida curta — credencial própria para agente, separada
   do token de membro do aparelho, com escopo (leitura/escrita),
   expiração curta e revogação com UI — mais regra de borda na
   Cloudflare (rate limiting/WAF na rota `/mcp`) para o flood de
   rejeição barata (OPTIONS/GET/Origin/415/413) que hoje não toca o D1
   nem conta em limite da aplicação.

## Notas de implementação (21/12/2026)

Interpretações fechadas na implementação, sem redesenho:

- Imports relativos do Worker ganharam extensão `.ts`
  (`allowImportingTsExtensions` no `worker/tsconfig.json`) para os
  módulos puros serem importáveis direto nos unit tests com type
  stripping do Node 24, como o padrão do repo pede. O bundle do
  wrangler resolve igual; nenhuma dependência nova.
- Upsert de `wedding`/`incomes` em `item_adicionar` é patch sobre o
  registro existente (só campo enviado muda), não recriação com
  padrões — recriar apagaria campo que o agente não mandou.
- Limpar campo opcional de título/rolê ou a própria nota: a chave some
  do item sanitizado e o merge do PUT a ressuscitaria do lado antigo.
  A escrita roda o merge como no PUT e depois força o item alvo à
  forma sanitizada exata (o estado mutado nasce do remoto lido na
  chamada, então nada de ninguém se perde).
- `minhaNota` não-nula exige status `assistido` (invariante do
  domínio); divisão `paidBy*` não passa de `paidBRL` (idem).
- Falha de credencial em tool de dados conta no limite de protocolo
  por IP (300/hora): varredura de token bate no 429.
- Argumento de topo fora do schema da tool (ex.: `coupleId`) é erro de
  protocolo `-32602`; campo dentro de `campos` é erro de execução
  nomeando o campo. `ping` responde `{}` nas duas eras;
  `tools/list`/`server/discover` modernos trazem `ttlMs: 0` e
  `cacheScope: "private"`.
- Carimbo de edição/remoção nunca fica atrás do item atual
  (`max(agora, stamp+1)`), para relógio torto de aparelho não fazer a
  edição via MCP perder o merge nem o tombstone falhar.

## Notas do lote corretivo pré-merge (21/12/2026)

Vereditos Verifier (apto com ressalvas), Fool (abusos demonstrados) e
Judge (mergear só após o lote) estão resumidos na SPEC. Decisões de
implementação do lote, sem redesenho:

- Rate limit atômico: upsert único com reset de janela no `CASE` +
  `RETURNING`; fast-path de leitura só rejeita quem já estourou, sem
  escrever. Tentativa de rajada que passa pelo fast-path e estoura no
  upsert conta no contador (íntegro, acima do limite) e recebe 429.
- Contagem de rejeição sem credencial mora onde a rejeição nasce:
  protocolo (parse/invalid request/params/header/versão) conta no
  `mcp-protocol.ts`; credencial, tool desconhecida e bootstrap inválido
  contam no `mcp-tools.ts`. Argumento desconhecido com credencial
  válida conta no limite por central (o limite roda antes da checagem
  de argumento). OPTIONS/GET/Origin/415/413 seguem rejeição barata sem
  D1, documentada no REQ-MCP-16.
- Auto-cura de tombstones: `capTombstones` poda no merge (a escrita
  por diferença apaga as linhas excedentes do D1) e na resposta do
  GET; `readState` devolve tudo para o diff enxergar o excesso.
- Clamp de futuro com skew de 5 min na sanitização
  (`validation.ts`); edição/remoção via MCP também têm o teto, para
  carimbo legado envenenado não se perpetuar.
- Limite de código novo mora no núcleo `regenerateCodeCore`: REST e
  MCP compartilham o mesmo contador de 10/hora por central, sem
  contagem dupla.
- Schema de `campos`: o topo vira objeto permissivo e os ramos `oneOf`
  por coleção fecham a forma — cliente JSON Schema estrito aceita a
  chamada válida e continua recusando campo fora da allowlist
  (provado com validador estrito mínimo no teste de catálogo).
- Erro não ecoa entrada: chave de argumento/campo, nome de tool e id
  de item recebidos não aparecem em mensagem; o erro lista só o que é
  aceito (público no schema) ou a coleção validada.
