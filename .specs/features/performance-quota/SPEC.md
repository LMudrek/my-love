# Performance/quota — SPEC (D1 rows_read)

Método TLC Spec Driven: Specify → Design → Tasks → Execute.
Incidente (21/12/2026): o D1 bateu 100% da quota free de leituras
(5M `rows_read`/dia). Diagnóstico prévio: `deleted` sem índice por
`couple_id` (full scan a cada pull, varrendo tombstones de TODAS as
centrais — inclusive as descartáveis de teste/sintético/CI, que só
acumulam) e pull completo a cada 15 s por aparelho visível, sem
condicional. Auth/rate/health ok. Base: main `e163364` (PR #32).
Sessão real do casal intocada — medição e teste só em central
descartável/local.

## Estado atual (lido no código)

- `readState` (Worker): 4 SELECTs por `couple_id`. `titles`/`roles`
  têm índice `(couple_id, updated_at)`, `items` tem
  `(couple_id, area)`; **`deleted` não tem índice por `couple_id`**
  (PK é `(id, couple_id, kind)`) → SCAN da tabela inteira a cada
  pull, push (readState do merge) e leitura MCP.
- Front: `setInterval` 15 s com aba visível → `GET /api/sync`
  completo sempre, mesmo sem mudança; pull imediato ao voltar a aba
  visível e no `online`. Push já tem debounce 1 s + dedup por JSON
  (H1) e escrita por diferença no Worker (F3).
- Auth de membro: SELECT por `token_hash` (UNIQUE) + **UPDATE a cada
  request** (renova expiração deslizante + `last_seen_at`/`last_ip`)
  → 1 escrita D1 por pull. Auth MCP já limita `last_used_at` a
  1×/hora.
- Rate limit: SELECT (PK) + upsert atômico por checagem; só em
  create/join/telemetria/MCP/tokens — fora do caminho do pull.
- Health: `SELECT 1`. Telemetria: rate limit + log, sem leitura de
  estado. Sintético: 4 creates/dia (API) + 1 create/merge (MCP).
- Centrais descartáveis (CI, contrato, E2E, sintético) nunca são
  apagadas: `couples`/`couple_members`/itens/tombstones acumulam e
  encarecem qualquer scan sem índice.

## Escopo

Dentro:

1. **Medição antes/depois** por operação (pull, push, auth, rate
   limit, health, MCP, telemetria, sintético) com Worker local + D1
   falso contando queries e estimando linhas varridas via
   `EXPLAIN QUERY PLAN` + tamanho das tabelas; orçamento de dia
   típico × 5M. Script versionado (`scripts/perf/`), números em
   `MEDICAO.md` desta spec.
2. **Migração aditiva** `0006`: índice `deleted(couple_id,
   deleted_at)` + coluna `couples.sync_version` (versão por central).
   Outros índices só se a medição justificar.
3. **Pull condicional**: `ETag: "v<sync_version>"` no GET/PUT;
   cliente manda `If-None-Match`, servidor responde `304` com
   leitura mínima (auth + versão, indexados) quando nada mudou.
   Cliente antigo sem header = pull completo (compatível). Front
   guarda a versão do push (não repuxa o que escreveu) e coalesce
   pushes (debounce existente, provado por teste).
4. **Polling adaptativo**: 15 s visível+recente, backoff
   15→30→60 s sem mudança, pausa em background, pull imediato em
   foco/online/volta à aba. Sem regressão do sync entre 2 aparelhos.
5. **Auth sem escrita por request**: renovação/`last_seen_at` no
   máximo 1×/hora por token (como o MCP já faz).
6. **Limpeza de descartáveis**: critério conservador documentado;
   central real jamais; na dúvida, desligado/documentado. Só entra
   limpeza automática do que é comprovadamente descartável sem
   tocar dado de casal (contadores de rate limit vencidos).
7. **Docs**: `OBSERVABILITY.md` com orçamento/meta (<10% do limite
   em dia normal) e como acompanhar; `TESTING.md` se mudar.
8. **Testes novos**: condicional/304/backoff/índice nas camadas do
   repo (unit/BDD/E2E MCP/contrato; E2E UI existente como prova do
   front real no CI).

Fora: apagar centrais existentes (manual, decisão do dono);
domínio próprio/WAF; mudar merge, rate limits ou escopos MCP;
otimizar leitura MCP para queries parciais (medida e registrada —
uso é ocasional, o índice já tira o scan).

## Riscos e disposição

- **Versão devolvida maior que o estado devolvido** (escrita
  concorrente do outro aparelho entre a leitura e a resposta) faria
  o cliente guardar versão nova sem ter o dado → 304 eterno até a
  próxima mudança. Mitigação no DESIGN: versão do GET/PUT é a lida
  ANTES do `readState` (+1 só se o próprio push escreveu e ninguém
  mais escreveu no meio); na dúvida devolve versão velha → um pull
  completo a mais, nunca dado perdido.
- **Deploy skew Pages × Worker**: front novo com Worker velho manda
  `If-None-Match`, recebe 200 sem `ETag` → versão nula → pull
  completo sempre (comportamento atual). Front velho com Worker
  novo: sem header → completo. Migração antes do Worker no mesmo
  job (`deploy.yml` já faz).
- **Contrato live × código do PR**: assert novo de ETag/304 reprova
  contra produção antes do deploy (deadlock conhecido do TESTING.md)
  → sonda de transição na mesma PR (pula contra Worker antigo, ativa
  após deploy), como nas fases anteriores.
- **Backoff atrasa propagação** quando os dois estão parados
  olhando: teto 60 s, e qualquer mudança (local, foco, volta,
  online) volta a 15 s/pull imediato. Aceito: é o preço da quota, e
  o caso "mexeu num aparelho, outro aberto" continua ≤15 s porque a
  mudança reseta o intervalo de quem escreveu e o 304 barato mantém
  o outro em 15 s logo após a primeira mudança detectada.
