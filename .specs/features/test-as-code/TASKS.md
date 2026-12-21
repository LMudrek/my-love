# Test as Code — TASKS

Gate por task: lint 0 warnings + `tsc` dos alvos tocados antes de
seguir; gate completo (lint, tsc todos, build, unit+BDD+contrato+
E2E MCP, revisão do diff) antes do push único consolidado.

- [x] T1 — Spec (este arquivo + SPEC.md), base conferida vs main.
- [x] T2 — `test/support/mcp-client.ts`: cliente MCP tipado
      (JSON-RPC/HTTP, eras moderna e legada, REST auxiliar, helpers
      de structuredContent/erro de tool). Sem dependência nova.
- [x] T3 — `test/support/local-worker.ts`: Worker real em processo
      Node + D1 falso (`node:sqlite`, migrações reais), porta efêmera,
      IP de teste por header (rate limit determinístico).
- [x] T4 — Suíte `test/e2e-mcp/` (ciclo de vida do agente) +
      script `test:e2e:mcp` dentro do `npm test` (gate de PR).
- [x] T5 — BDD pt-BR `mcp-e2e.feature` + passos sobre cliente/Worker
      local (poucos cenários).
- [x] T6 — Consolidar contratos MCP sobre o cliente compartilhado;
      remover skips de transição seguros (probes HAS_MCP/
      HAS_HARDENING, skip 404 do sintético, it.skip da F6) declarando.
- [x] T7 — Smoke MCP de produção (`test/synthetic/check-mcp.mjs`) no
      sintético pós-deploy e agendado; script `test:synthetic:mcp`.
- [x] T8 — `TESTING.md` + links README/MCP.md; tempos medidos reais.
- [ ] T9 — Gate local completo, push único, CI verde (contagem +
      duração), merge, deploy + sintético + smoke MCP verdes.
