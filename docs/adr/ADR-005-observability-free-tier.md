# ADR-005 — Observability completa no free tier, sem PII

**Estado:** aceita em 21/12/2026 (PR #7). Detalhe operacional em
`OBSERVABILITY.md`.

## Contexto
Sem logs/métricas, um token vazado ou um sync quebrado só apareceria
quando o casal reclamasse. O teto de custo é o free tier da
Cloudflare; o volume do casal é ~2 mil requests/dia (<5% das quotas).

## Decisão
Logs estruturados JSON por request (Workers Logs), traces nativos
Worker→D1, correlation id front→Worker, métrica por request no
Analytics Engine (schema posicional documentado, nunca reordenar),
telemetria do front em lote autenticado, sintético de site+API
agendado a cada 6 h, relatório SLI semanal, SLOs com error budget e
runbook. Amostragem de logs/traces em 100% de propósito (volume
pequeno, sinal completo). **Nada coleta dado do casal**: log e métrica
só têm rota (allowlist), método, status, duração, outcome e contagens
— nunca token, código de convite, conteúdo de item, IP ou PII.
`wrangler.jsonc` com `observability` (logs+traces, query string
redigida) foi antecipado nesta fase — fecha o item da T26.

## Consequências
Detecção de quebra em até 6 h (cadência do sintético), sem paging —
escala de casal. Workers Paid (US$ 5/mês) é opção futura não
contratada; histórico além da retenção free vive nos relatórios do
GitHub.
