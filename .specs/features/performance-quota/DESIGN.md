# Performance/quota — DESIGN

## Versão por central (`couples.sync_version`)

- Coluna `INTEGER NOT NULL DEFAULT 0` (migração `0006`, aditiva;
  Worker velho ignora, rollback não desfaz).
- Sobe **só quando `writeStateDiff` escreve algo** (push do front ou
  escrita MCP — mesmo caminho), como primeiro statement do primeiro
  batch: falha parcial depois do bump só causa um pull completo a
  mais; falha do primeiro batch não muda dado nem versão (batch é
  atômico). Push sem diferença não sobe versão nem escreve.
- Auth de membro já lê a linha do token; o SELECT vira JOIN com
  `couples` e traz `sync_version` junto (2 lookups indexados, 1
  query) — é a versão "antes" da request, sem query extra no pull
  condicional nem no push.
- Renovação deslizante/`last_seen_at`/`last_ip`: só quando
  `last_seen_at` é nulo ou tem >1 h (espelha `last_used_at` do MCP).
  Expiração continua 90 dias deslizantes na prática (renova na
  primeira request de cada hora).

## Pull condicional (ETag)

- `GET /api/sync` responde `ETag: "v<versão-antes-da-leitura>"` +
  `Cache-Control: no-store` (ETag aqui é versão de sync, não cache
  HTTP compartilhado).
- Com `If-None-Match: "v<n>"` igual à versão atual → `304` sem
  corpo, sem `readState`: custo = auth (2 linhas indexadas).
  Header malformado/ausente → pull completo (cliente antigo).
- Versão do GET é a de **antes** do `readState`: se o outro aparelho
  escrever durante a leitura, o estado pode vir mais novo que a
  versão devolvida → próximo pull completo uma vez. Nunca o inverso.
- `PUT /api/sync` devolve `ETag` também: versão-antes +1 **só se**
  este push escreveu e a versão relida após a escrita é exatamente
  antes+1 (ninguém escreveu no meio); sem escrita, devolve a
  versão-antes; com escrita concorrente no meio, devolve a
  versão-antes (velha de propósito → próximo pull completo traz o
  que faltou). É isso que permite ao front não repuxar o que
  escreveu sem risco de perder escrita do outro aparelho.
- CORS: `If-None-Match` entra em `Allow-Headers`, `ETag` em
  `Expose-Headers`, e `Access-Control-Max-Age: 86400` corta
  preflights repetidos (quota de requests do Worker também é free).
- Observabilidade: outcome novo `pull_unchanged` (304) distinto de
  `pull`, para acompanhar a taxa de 304 no Analytics Engine sem
  mudar o schema posicional.

## Front

- `SyncPort.pull(version)` → `{kind:'unchanged',version}` ou
  `{kind:'state',state,version|null}`; `push(state)` →
  `{state,version|null}`. Versão nula = Worker antigo sem ETag.
- `SyncEngine` guarda `serverVersion` (nula no início e no
  `reset()` de troca de central), manda no pull, atualiza no
  pull/push, e expõe `lastPullChanged` para o polling. 304 não
  aplica estado, não dispara eco, atualiza `lastSyncAt`/status.
  Mudança local pendente + 304: o push pendente continua (regra
  existente pós-pull).
- Polling adaptativo em módulo puro testável
  (`application/sync/poll-scheduler.ts`): agenda o próximo pull só
  após o anterior terminar (sem sobreposição), intervalo
  15→30→60 s a cada pull sem mudança, volta a 15 s quando o pull
  traz mudança ou há atividade local; `setVisible(false)` pausa e
  cancela o timer; voltar/foco/online = pull imediato + reset
  (com coalescing se já houver pull em voo). O `SyncService` só liga
  `visibilitychange`/`focus`/`online`/`offline` ao scheduler.
- Push: debounce 1 s + dedup existentes já coalescem rajada de
  edição num PUT; teste novo prova rajada → 1 PUT e pull após push
  próprio → 304 (não repuxa o que escreveu).

## Índice e queries

- `CREATE INDEX idx_deleted_couple ON deleted (couple_id,
  deleted_at)` — cobre o SELECT do `readState` (prefixo) e ordena
  por `deleted_at`. Demais queries medidas já usam índice/PK/UNIQUE
  (ver MEDICAO.md); nenhum outro índice entra sem justificativa.
- Limpeza automática só de contador de rate limit vencido
  (`join_attempts.window_start` mais velho que a maior janela, 1 h,
  com margem): oportunista e limitada na criação de central (raro),
  com índice `idx_join_attempts_window`. Contador vencido já é
  tratado como janela nova pelo upsert — apagar não muda decisão
  nenhuma, e nenhum dado de casal é tocado.
- Centrais descartáveis: **sem limpeza automática nesta fase**.
  Critério conservador documentado em OBSERVABILITY.md para uma
  eventual limpeza manual/futura (central vazia, código e tokens
  expirados há muito, sem nenhum item/tombstone) — como não dá para
  distinguir com certeza uma central real vazia/abandonada de uma de
  teste, automatizar apagaria dado de casal no pior caso. Com o
  índice + 304, o acúmulo deixa de custar leitura; o custo restante
  é armazenamento (quota separada, ordens de magnitude abaixo).

## Medição

`scripts/perf/measure-d1-rows.mjs`: Worker real local + D1 falso
sobre `node:sqlite` com as migrações reais, semeado com uma central
"real" plausível + centrais descartáveis acumuladas. Cada query é
registrada; linhas varridas estimadas por `EXPLAIN QUERY PLAN`
(SCAN = linhas da tabela; SEARCH indexado = linhas devolvidas/
afetadas, mínimo 1). É estimativa rotulada, não o contador da
Cloudflare — serve para comparar antes/depois na mesma régua.
