# Endurecimento do MCP — DESIGN

Desenho da implementação da SPEC ao lado (REQ-HARD-01..32). Código de
referência lido na main `4d6927b` (PR #28 em produção):
`worker/src/index.ts` (`authMember`, `sha256Hex`, núcleos criar/entrar/
regenerar, funil de auth das `/api/*`, rota `/mcp`),
`worker/src/mcp-tools.ts` (`authenticate`, limites por central),
`worker/src/mcp-catalog.ts` (tools, anotações, descrições),
`worker/src/rate-limit.ts` (contador atômico), `worker/src/observability.ts`
(allowlist de log), migrações 0001–0004, `couple.component.ts` (faixa
Central), SPEC/DESIGN do MCP e ADR-012.

## Decisões

### D1 — Credencial nova, separada, com prefixo; hash como o de hoje

Token MCP é linha própria em tabela própria (`mcp_tokens`), não uma coluna
de tipo em `couple_members`: os ciclos de vida são opostos (membro: 90 dias
deslizantes, sem revogação, vale no front; MCP: validade fixa curta,
revogável, só `/mcp`), e misturar os dois na mesma tabela convidaria o
funil REST a aceitar token MCP por acidente. Separado, o funil REST nem
conhece a tabela — a proibição REQ-HARD-14e é estrutural, não um `if`.

Formato `mcp_` + base64url(32 bytes): o prefixo permite rotear a auth sem
query (prefixo → busca em `mcp_tokens`; sem prefixo → caminho atual de
membro durante a janela), facilita redação em log de host e secret
scanning, e deixa óbvio para o humano o que ele está colando onde.
256 bits de `crypto.getRandomValues` (não `randomUUID` concatenado: UUID
tem bits de versão/variante fixos; aqui queremos entropia cheia e formato
curto).

Hash em repouso: SHA-256 hex via `crypto.subtle.digest`, a mesma
`sha256Hex` que já roda em produção para o token de membro — viabilidade
provada no próprio Worker, custo de microssegundos dentro dos 10 ms de
CPU do free tier. Sem sal e sem KDF lento, de propósito: sal/KDF protege
segredo de baixa entropia (senha); token de 256 bits não se força a partir
do hash, e KDF lento só gastaria CPU de toda chamada. Comparação: a busca
é por igualdade na coluna `token_hash` UNIQUE (índice), nunca comparação
de token cru em código; o tempo de resposta não vaza prefixo de token
porque quem compara é o índice sobre o hash, não o segredo. Se algum
caminho futuro comparar hashes em memória, tempo constante sobre os bytes.

Validade padrão 30 dias, configurável 1–90, **fixa**: agente conectado
todo dia não pode se autorrenovar para sempre — é exatamente o defeito do
token de membro que esta fase corrige. 30 dias casa com o ritmo de
reconfigurar cliente MCP; 90 é o teto porque acima disso "curto" vira
ficção. Expirou, o humano emite outro na faixa Central (um minuto) — o
atrito é o controle.

### D2 — Dois escopos (leitura, escrita); casamento dentro, sem escopo próprio

Escopos mínimos úteis são dois. `escrita` implica `leitura` no servidor:
todo fluxo real de agente é listar → decidir → editar; token só-escrita
obrigaria a emitir dois tokens para o mesmo agente e dobraria a superfície
de vazamento sem ganho. Quem quer agente que só observa emite `leitura`;
quem quer agente que age emite `escrita` (e sabe que ele também lê — a UI
diz isso em uma linha).

**Casamento não ganha escopo próprio nesta fase.** Justificativa:

- A fronteira seria falsa: `expenses` e `incomes` (renda e gastos do
  casal) e `agenda` (rotina) continuariam em `leitura`. Proteger só
  `vendors`/`wedding`/`casamento_resumo` daria sensação de privacidade
  financeira que o token não entrega — pior que não ter o escopo, porque
  o casal emitiria achando que protegeu o dinheiro.
- O caso de uso real hoje é o agente do próprio Leonardo/Júlia gerenciando
  inclusive o casamento (fornecedores são o dado mais trabalhado via
  agente). Escopo a mais é uma decisão a mais na emissão e uma matriz
  3×9 para testar, para um casal de duas pessoas com confiança mútua —
  o modelo de ameaça é vazamento/injeção, não um terceiro com acesso
  parcial legítimo.
- `casamento_resumo` já não devolve contato nem nota de fornecedor
  (REQ-MCP-27); o dado sensível de `vendors` (contato/notas) só sai em
  `colecao_listar`, que exige o mesmo token que lê todo o resto.

Gatilho de revisão, registrado: se surgir agente de terceiro com acesso
parcial legítimo (cerimonialista, familiar ajudando no casamento) ou o
casal pedir agente "só filmes e rolês", o escopo por coleção entra como
fase própria — o desenho comporta (gate por coleção no catálogo, coluna
`scopes` já é lista), sem migração nova além de valores novos no CHECK de
aplicação. Até lá, quem não quer o agente vendo casamento não emite token
para esse agente; quem emitiu e se arrependeu revoga (REQ-HARD-08).

### D3 — Emissão só de sessão de membro; pessoa vinculada; revogação do casal

Emitir é ato de humano no aparelho: só token de membro (a credencial do
front) emite, e só para a própria pessoa — ninguém emite agente "como" o
outro, então voto/nota via MCP continuam atribuíveis (REQ-HARD-15).
Listar e revogar são da central inteira: transparência mútua (cada um vê
os agentes do outro, com label e último uso) e resposta a incidente sem
depender de quem emitiu estar disponível. Num modelo de duas pessoas com
confiança mútua, esconder token do parceiro protegeria o agente errado.

Bootstrap (`central_criar`/`central_entrar`) emite token MCP
`leitura`+`escrita` de 30 dias porque o agente que acabou de criar/entrar
precisa trabalhar na mesma conversa e não tem como abrir a UI — mas nunca
mais recebe token de membro depois do corte (REQ-HARD-21). O teto de 10
ativos por pessoa vale no bootstrap para `central_entrar` repetido não
virar fábrica de tokens a partir de um código vazado: código + teto +
rate limit de join continuam sendo o teto da cadeia, e cada token emitido
aparece na listagem da faixa Central para o casal revogar.

### D4 — Deprecação do token de membro no MCP sem quebrar quem conectou

Três tempos, nenhum deles quebra cliente sozinho:

1. **Deploy**: dual-accept. Token de membro e token MCP funcionam;
   bootstrap devolve os dois; `MCP.md` passa a ensinar o caminho novo.
   Quem conectou hoje (o Leonardo) não percebe nada.
2. **Janela ≥ 60 dias**: log registra `authKind` por chamada; o relatório
   SLI/consulta no Analytics Engine mostra se ainda há uso `member`.
   A UI pode mostrar aviso discreto na seção Agentes enquanto houver
   uso legado recente — opcional, não é requisito.
3. **Corte**: PR próprio, decisão registrada do Leonardo (emenda ao
   ADR-012), só com `authKind=member` zerado ou aceito conscientemente.
   Token de membro no `/mcp` vira 401 genérico; `memberToken` sai do
   argumento e das respostas de bootstrap; `central_codigo_novo` passa a
   ser inalcançável via MCP (só UI/REST) — o que também aposenta a
   cadeia do risco aceito 7.

O padrão sem decisão é a janela se estender: deprecação não é bomba-relógio.

### D5 — UI mínima atrás da faixa Central, não tools de gestão

Recomendação: **UI + REST**, sem nenhuma tool de gestão. Comparação:

| | UI atrás da faixa Central | Tools de gestão no MCP |
| --- | --- | --- |
| Custo | Seção no `couple.component` + porta/adaptador + 3 rotas REST + E2E. É o item mais caro da fase, mas é front conhecido (padrões de formulário/diálogo já existem). | Barato de escrever (3 handlers), caro de proteger. |
| Risco | Token aparece uma vez na tela do humano; emissão exige sessão do aparelho. Prompt injection não alcança a UI. | Agente com token de membro (janela) ou sob injeção emite token novo persistente, lista os do casal e revoga os legítimos — exatamente a escalada que a fase quer fechar. Mesmo exigindo token de membro na tool, ela mantém vivo o caminho "credencial total dentro do agente". |
| Uso | Humano emite uma vez por cliente e cola; revogar é um toque no aparelho que ele já usa. | Cômodo para o agente, desnecessário para o humano: emitir token é ato raro e deliberado. |

Gestão de credencial é ato de humano fora do alcance do agente — essa é a
fronteira. A UI fica atrás do botão Central (a faixa compacta não cresce,
regra UX de 21/12/2026) e segue o padrão visual/gráfico da casa: lista com
label, pessoa, escopos e validade legíveis; detalhe só sob demanda.

### D6 — Rate limit por token além do por central; chave com id, nunca com segredo

Os limites por central atuais (leitura 600/h, escrita 300/h) continuam
como teto da central; por token, os mesmos números como teto individual.
Sem o teto por central, 20 tokens multiplicariam a quota e um agente em
loop derrubaria o sync do casal; sem o teto por token, um token vazado
consome a quota inteira e o casal não sabe qual revogar (o outcome
`rate_limited` + `last_used_at` apontam o culpado). Chave do contador leva
o `id` da linha (`mcp-write|tok:<id>`): id não é segredo, pode ir para a
tabela de contadores; valor e hash do token, nunca.

### D7 — Confirmação server-side: fricção honesta, preview barato

`confirmado: true` + preview sem escrita (REQ-HARD-23/24). O preview é
barato porque o caminho de escrita já lê o estado atual antes de mutar
(`readState` → mutação → merge → diff): mostrar o item atual e o patch é
reusar o que já foi lido, sem query nova. Não há nonce de confirmação em
duas etapas: nonce guardado no servidor continuaria sendo resgatável pelo
próprio agente na chamada seguinte, custaria tabela/expiração/limpeza e
venderia uma prova de humano que não existe. O controle real continua
sendo: escopo, ausência de massa, um item por chamada, rate limit,
revogação e a confirmação de tool do host (`destructiveHint` já vai nas
anotações). O `confirmado` garante que a operação destrutiva nunca é o
primeiro passo a partir de conteúdo lido e que o alvo aparece no
transcript antes de acontecer.

### D8 — Conflito: declarar o merge e dar concorrência otimista opcional

O merge atual já é a mitigação (por campo, voto/nota por pessoa); o que
faltava era o agente saber e poder se proteger. `esperadoAtualizadoEm`
opcional (REQ-HARD-27) custa uma comparação contra o item já lido e
devolve snapshot em conflito — sem coluna nova, sem transação, sem mudar
semântica para quem não manda o parâmetro. Aviso proativo de "alguém
editou enquanto você lia" sem o parâmetro é impossível de saber no
servidor (ele não sabe o que o agente leu) — por isso o parâmetro, não
heurística de janela de tempo.

## Migração 0005 (rascunho para a implementação)

```sql
-- 0005_mcp-tokens.sql — token MCP escopado/revogável/curto.
-- ADITIVA: tabela nova, nenhuma existente alterada; Worker antigo
-- ignora; rollback do Worker não desfaz a migração.
CREATE TABLE IF NOT EXISTS mcp_tokens (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL REFERENCES couples(id),
  person TEXT NOT NULL CHECK (person IN ('leonardo', 'julia')),
  label TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  last_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_mcp_tokens_couple
  ON mcp_tokens (couple_id, person);
CREATE INDEX IF NOT EXISTS idx_mcp_tokens_expires
  ON mcp_tokens (expires_at);
-- token_hash já é UNIQUE: o SQLite cria o índice, como em couple_members.
```

Ordem de deploy é a da casa: migração antes do Worker no mesmo job
(`deploy.yml` já faz). Worker novo sem a migração quebraria a auth MCP —
o job garante a ordem; o sintético pós-deploy exercita emissão+uso+revogação
em central descartável.

## Modelo de ameaças do token MCP (curto)

- **Escalada de escopo** (leitura escrevendo; escrita gerando código ou
  emitindo token): matriz cobrada no servidor a cada chamada a partir da
  linha do token, nunca de argumento; `central_codigo_novo` e gestão de
  token fora do alcance de qualquer escopo; escopo adulterado no D1 cai
  fail-closed. Teste nomeado por tool × escopo.
- **Revogado/expirado continuando a valer**: auth lê o D1 a cada request,
  sem cache de isolate; revogação é um `UPDATE` e a chamada seguinte já
  recebe 401. Sem janela de graça.
- **Emissão com token MCP** (persistência de acesso): rotas de gestão só
  no funil de token de membro; tabela separada faz o funil REST nem
  enxergar token MCP. Bootstrap emite no máximo até o teto por pessoa e
  tudo aparece na listagem.
- **Vazamento em log/métrica/resposta**: allowlist estrutural de log (o
  valor nunca é passado ao construtor do evento), listagem sem
  valor/hash, emissão é a única resposta com o valor e vai `no-store`,
  chave de rate limit com id público. Teste de busca no log de sessão.
- **Enumeração**: id de token é UUID não sequencial; revogar id alheio ou
  inexistente é o mesmo 404; token inventado é o mesmo 401 de expirado/
  revogado e conta no limite de protocolo por IP (varredura bate 429);
  listagem só da própria central. Força bruta no valor é inviável
  (256 bits) e limitada por IP.
- **Token vazado** (host/log/contexto do modelo): dano limitado pelo
  escopo e pela validade fixa ≤ 90 dias, e cortável na hora pela
  revogação — é o ganho central da fase contra o token de membro atual.
  Residual: dentro do escopo e da validade, quem tem o token age como o
  agente daquela pessoa, inclusive votando por ela. Mitigação é label +
  último uso na UI para o casal reconhecer token estranho e revogar.
- **Label malicioso** (HTML/script no nome do agente): renderizado com
  escape do Angular, nunca `innerHTML`; label não entra em log nem em
  descrição de tool. Teto de 60 caracteres.
- **Confusão de credencial**: prefixo `mcp_` separa os mundos; header ×
  argumentos divergentes recusam; token MCP em rota REST é 401; token de
  membro no MCP morre no corte (REQ-HARD-20).

## Riscos 3/4/5 — disposição

### Risco 3 — Prompt injection via conteúdo lido: **mitigar nesta fase** (parcial, declarado)

Conteúdo de coleção (título, nota de fornecedor, nome de gasto) pode
conter instrução para o agente. Mitigações desta fase: confirmação
server-side com preview para destrutivo/financeiro (REQ-HARD-23..25),
escopo de leitura para agente que só observa, token revogável e curto,
descrições/`instructions` atualizadas. O que continua verdade e fica
registrado: `confirmado` não prova humano e agente com escrita sob
injeção ainda pode adicionar/editar item não financeiro um a um dentro do
rate limit. Dono do residual: Leonardo (aceita ao aprovar a spec);
revisão se surgir elicitation/confirmação de host confiável nos clientes
que o casal usa.

### Risco 4 — OAuth: **aceitar nesta fase**, com gatilho e dono

O que OAuth 2.1 exigiria aqui: authorization server próprio (endpoints de
autorização e token, PKCE, registro de cliente dinâmico ou CIMD, tela de
consentimento), Protected Resource Metadata em
`/.well-known/oauth-protected-resource`, validação de audiência/escopo de
access token de vida curta com refresh, e uma noção de conta/identidade
para consentir — num app que por decisão de produto não tem contas, login
nem senha. Seria a maior superfície de ataque do projeto (fluxo de
redirect, código de autorização, refresh token) para atender cliente que
só faz OAuth, quando os clientes que o casal usa aceitam header estático.
O token MCP desta fase já entrega o essencial do modelo OAuth (credencial
escopada, curta, revogável, por cliente) sem o authorization server.

Disposição: **aceitar** — cliente só-OAuth continua não conectando (risco
aceito 1 do DESIGN do MCP, mantido). Dono: Leonardo. Gatilho de revisão:
cliente alvo do casal passar a exigir OAuth (ex.: conector hospedado sem
header customizado) ou o app ganhar contas de verdade; aí OAuth vira fase
própria, reusando escopos e a tabela `mcp_tokens` como base de grants.

### Risco 5 — Conflito aparelho × agente: **mitigar nesta fase** (declarar + otimista), residual aceito

Comportamento do merge declarado na SPEC (REQ-HARD-26) e documentado no
`MCP.md`: por campo com `fieldAt` nos módulos novos, LWW por `updatedAt`
em títulos/rolês, voto/nota por pessoa isolados, tombstone vence cópia
antiga e perde para edição posterior. Aviso de conflito barato entra como
`esperadoAtualizadoEm` opcional com snapshot em divergência
(REQ-HARD-27). Residual aceito: sem o parâmetro, edição simultânea no
mesmo campo é last-write-wins pelo relógio (servidor para o agente,
aparelho para o humano, com clamp de futuro já existente) — um dos lados
perde aquele campo, nunca o item inteiro nem o voto do outro. Dono do
residual: Leonardo/Júlia no uso; revisão se conflito real aparecer no
dia a dia (aí o parâmetro vira obrigatório nas descrições).

## Mapeamento requisito → código existente

| Peça | Reusa | Novo |
| --- | --- | --- |
| Hash e formato do token | `sha256Hex` (WebCrypto) | geração `mcp_`+base64url, módulo puro `worker/src/mcp-token.ts` (formato, escopos, matriz tool×escopo, campos financeiros) testável por import direto |
| Auth no `/mcp` | `authenticate` em `mcp-tools.ts`, 401 genérico, limite de protocolo | roteamento por prefixo, `authMcpToken` (linha → casal/pessoa/escopos), gate de escopo, `authKind` |
| Emissão/listagem/revogação | funil de auth REST, `checkRateLimit`, núcleos com resultado estruturado | rotas `/api/mcp-tokens*`, migração 0005, limpeza oportunista |
| Confirmação/preview | `readState` + mutação de um item já existentes | `confirmado`/`simular` no catálogo e nos handlers, preview a partir do estado lido |
| Conflito otimista | `updatedAt` do item, snapshot sem `fieldAt` | `esperadoAtualizadoEm`, `atualizadoEm` na resposta de escrita |
| UI | painel Central (`couple.component`), diálogo de confirmação, porta `CouplePort`/adaptador HTTP | seção Agentes (MCP), métodos na porta/adaptador, E2E |
| Observabilidade | allowlist, schema posicional | `authKind`, outcome `mcp_scope_denied`, rota `mcp_tokens` |

Nenhuma dependência nova, nenhum binding novo, bundle continua na casa das
dezenas de KB. Sintético pós-deploy ganha o ciclo emitir → usar → revogar
→ 401 em central descartável (nunca na sessão real).
