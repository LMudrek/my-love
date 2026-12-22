# Performance/quota — TASKS

Gate por tarefa: teste da camada mais barata que prova a mudança.
Um push consolidado no fim, gate local completo antes (lint, tsc de
todos os alvos, build, unit+BDD+E2E MCP+contrato local viável,
audit). E2E Playwright é confirmação final no CI.

- [x] T1 Medição "antes" (`scripts/perf/measure-d1-rows.mjs`) no
      código da main, números guardados para o MEDICAO.md.
- [x] T2 Migração `0006` (índice `deleted` + `sync_version` +
      índice `join_attempts.window_start`) + teste de plano
      (EXPLAIN usa o índice) no Worker local.
- [x] T3 Worker: auth com JOIN/versão + renovação 1×/hora; bump de
      versão no `writeStateDiff`; ETag/304 no GET, ETag no PUT com
      regra anti-corrida; CORS; outcome `pull_unchanged`; limpeza
      oportunista de contador vencido na criação.
- [x] T4 Front: `SyncPort`/`WorkerSyncAdapter`/`WorkerHttpClient`
      com versão/304; `SyncEngine` guarda versão e não repuxa o
      próprio push; harness de teste com versão.
- [x] T5 Polling adaptativo puro + ligação no `SyncService`
      (visibilidade/foco/online), testes unitários de backoff/pausa.
- [x] T6 Testes: unit (engine condicional, scheduler, adapter),
      BDD (cenário 304/backoff), E2E MCP (escrita MCP sobe versão →
      pull do front vê mudança), contrato com sonda de transição
      (ETag/304/cliente antigo).
- [x] T7 Medição "depois" + orçamento de dia típico em MEDICAO.md;
      OBSERVABILITY.md (orçamento/meta/acompanhamento/limpeza);
      TESTING.md se contagens mudarem.
- [x] T8 Gate local completo, revisão do diff, um push, PR, CI
      verde (incl. E2E Playwright), merge, deploy verificado
      (sintético + smoke MCP), medição pós-deploy com central
      descartável, relatório final.
