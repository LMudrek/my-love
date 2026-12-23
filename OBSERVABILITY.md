# Observability — Central do Casal

Visão do sistema em escala de casal, no free tier. Nada aqui coleta
dado do casal: log e métrica só têm rota (allowlist), método, status,
duração, outcome e contagens — nunca token, código de convite,
conteúdo de item, IP ou PII.

## O que existe

| Pilar | Onde | Retenção (free) |
| --- | --- | --- |
| Logs estruturados JSON (1 por request + eventos do cliente) | Workers Logs (dashboard → Worker → Observability) | máx. 7 dias, 0,5 GB/dia de ingestão |
| Traces nativos (OTel) Worker→D1 + correlation id front→Worker | Workers Traces; header `X-Correlation-Id` | mesma quota dos logs |
| Métricas por request (rota/método/status/outcome, duração, payload, contagens) | Analytics Engine, dataset `central_do_casal` | 3 meses, 100 mil pontos/dia |
| Sintético de site (layout+CSP, 10 abas desktop + mobile, só leitura) | `synthetic.yml` pós-deploy + agendado 6 h | artefato screenshot 14 dias |
| Sintético de API (health/criar/join/push/pull + ciclo token MCP, central descartável) | `test/synthetic/check-api.mjs`, agendado 6 h | log do run |
| Relatório SLI semanal | `sli-report.yml` (segunda-feira) | summary do job |
| Telemetria do front (erro global, sync/busca) | buffer local 50 → lote autenticado → log `client_event` | a dos logs |

A rota `/mcp` segue a mesma allowlist de log, acrescida só de
`mcpMethod`, `mcpTool` e `authKind` (`member|mcp|none`) vindos de
listas fechadas (desconhecido vira `other`/`none`); argumentos,
token, hash, label, código e `clientInfo` nunca entram. O outcome
distingue `mcp_ok`, `mcp_tool_error`, `mcp_scope_denied` (credencial
válida sem escopo), `mcp_protocol_error`, `unauthorized` e
`rate_limited` — varredura de token/código aparece como pico de
`unauthorized`/`rate_limited` em `route=mcp`, sem ver conteúdo. É o
`authKind` que alimenta a decisão de corte do token de membro no MCP
após a janela de deprecação. A gestão de token MCP entra como
`route=mcp_tokens` (o id da rota nunca vai para log/métrica).

Volume estimado pós-fase CI sem consumir produção: uso do casal +
sintético (~2 creates/run) — CI de PR não toca produção. Antes
dessa fase, um dia de maratona gerou 145 runs com contrato/E2E
contra produção e estourou a quota de leituras do D1. Amostragem
de logs/traces em 100% de propósito (volume pequeno, sinal completo).

## Orçamento de quota do D1 (fase performance/quota)

Incidente de 21/12/2026: leituras do D1 bateram 100% do free tier
(5M `rows_read`/dia). Causa: `deleted` sem índice por `couple_id`
(full scan dos tombstones de todas as centrais, inclusive as
descartáveis acumuladas de CI/sintético, a cada pull) + pull
completo a cada 15 s por aparelho visível, sem condicional. A fase
performance/quota corrigiu com índice aditivo, pull condicional por
versão/ETag (304 com 2 linhas varridas), polling adaptativo
(15→30→60 s sem mudança, pausa em background) e auth sem escrita
por request. Medição antes/depois por operação e premissas do dia
típico: `.specs/features/performance-quota/MEDICAO.md` (régua
reproduzível: `node scripts/perf/measure-d1-rows.mjs`).

- **Meta: <10% do limite em dia normal** — ou seja, <500 mil
  `rows_read`/dia e <10 mil `rows_written`/dia. Estimativa da fase:
  dia típico ≈ 69 mil leituras (1,4%), dia pesado ≈ 324 mil (6,5%).
- **Como acompanhar**: dashboard Cloudflare → D1 → `central-do-casal`
  → Metrics (rows read/written por dia; é o contador oficial, a
  medição local é só a régua de comparação). No Analytics Engine, a
  taxa de pull condicional aparece como outcome `pull_unchanged`
  (304) × `pull` (completo) na rota `sync` — em dia normal,
  `pull_unchanged` deve dominar de longe; se `pull` voltar a ser a
  maioria, algo quebrou o condicional (front velho, ETag perdido).
- **Alerta**: job vermelho continua sendo o alerta operacional; quota
  não tem paging próprio. Sintoma de quota estourada no app: sync
  falhando com erro do Worker — conferir o dashboard do D1 antes de
  culpar o código (runbook abaixo).

```sql
-- Pull condicional × completo (7 dias) — pull_unchanged deve dominar
SELECT blob4 AS outcome, SUM(_sample_interval) AS total
FROM central_do_casal
WHERE blob1 = 'sync' AND blob4 IN ('pull', 'pull_unchanged', 'push')
  AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY outcome;
```

### Limpeza de centrais descartáveis (critério conservador)

Desde a fase CI sem consumir produção (21/12/2026), o gate de PR
(contrato + E2E) roda contra Worker local e não cria mais central
em produção; só o sintético pós-deploy/agendado cria (~2 creates
por run, 4 runs agendados/dia + 1 por merge publicável). As
centrais descartáveis acumuladas até aqui nunca são apagadas. **Não há limpeza automática de centrais** — de
propósito: não dá para distinguir com certeza uma central real
vazia/abandonada de uma de teste, e apagar dado de casal no pior
caso é inaceitável. Com o índice + 304, o acúmulo não custa leitura;
o custo restante é armazenamento.

Critério conservador para uma eventual limpeza **manual** futura
(decisão do dono, com conferência antes): central sem nenhum item
em nenhuma coleção e sem tombstone, código de convite expirado e
todos os tokens de membro expirados há mais de 90 dias. Fora desse
critério, nada se apaga. A única limpeza automática da fase é de
contador de rate limit vencido (`join_attempts`, janela vencida há
mais de 2 h, até 100 linhas por criação de central) — contador
vencido já é tratado como janela nova, então apagar não muda
decisão nenhuma e não toca dado de casal.

## Schema da métrica (Analytics Engine, posicional — nunca reordenar)

- `blob1` route (`health`, `couple_create`, `couple_join`,
  `couple_regenerate`, `sync`, `telemetry`, `mcp`, `mcp_tokens`,
  `other`)
- `blob2` method · `blob3` statusClass (`2xx`/`4xx`/`5xx`) · `blob4` outcome
- `blob5` authKind (`member`/`mcp`/`none`; acrescentado no fim na fase
  de endurecimento do MCP, sem reordenar o schema)
- `double1` durationMs · `double2` payloadBytes · `double3` titles ·
  `double4` roles · `double5` deleted · `double6` status
- `index1` route

Queries SQL (API: `POST /accounts/<id>/analytics_engine/sql`, token com
leitura de analytics; ou dashboard):

```sql
-- Requests, erros e p95 por rota (24 h)
SELECT blob1 AS route, SUM(_sample_interval) AS requests,
       SUM(IF(blob3 = '5xx', _sample_interval, 0)) AS errors_5xx,
       quantileWeighted(0.95)(double1, _sample_interval) AS p95_ms
FROM central_do_casal
WHERE timestamp > NOW() - INTERVAL '1' DAY
GROUP BY route ORDER BY requests DESC;

-- Sucesso de sync (7 dias)
SELECT SUM(IF(blob3 = '5xx', 0, _sample_interval)) / SUM(_sample_interval) AS sync_success
FROM central_do_casal
WHERE blob1 = 'sync' AND timestamp > NOW() - INTERVAL '7' DAY;

-- MCP: sucesso, erro de tool, protocolo, auth e abuso (7 dias)
SELECT blob4 AS outcome, SUM(_sample_interval) AS total
FROM central_do_casal
WHERE blob1 = 'mcp'
  AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY outcome;

-- MCP: uso legado do token de membro × token MCP (janela de
-- deprecação — o corte só com authKind=member zerado ou aceito)
SELECT blob5 AS auth_kind, SUM(_sample_interval) AS total
FROM central_do_casal
WHERE blob1 = 'mcp'
  AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY auth_kind;

-- Rate limit e joins recusados (7 dias)
SELECT blob4 AS outcome, SUM(_sample_interval) AS total
FROM central_do_casal
WHERE blob4 IN ('rate_limited', 'join_refused')
  AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY outcome;
```

## SLI / SLO / error budget

| SLI | SLO mensal | Fonte |
| --- | --- | --- |
| Disponibilidade do site | ≥ 99% dos checks do sintético (6 h) | GitHub Actions |
| Sucesso da API | ≥ 99% dos checks do sintético de API (6 h) | GitHub Actions |
| Sucesso de sync (sem 5xx) | ≥ 99,5% das requests `sync` | Analytics Engine |
| Latência p95 da API | < 1.000 ms | Analytics Engine |
| Erros 5xx | < 0,5% das requests | Analytics Engine |

- **Error budget**: 1% de checks falhos/mês ≈ 7 checks de 6 h. Estourou
  o SLO do mês → congela feature nova até a causa ser corrigida e o
  sintético voltar a ficar verde por 48 h.
- **SLA**: não há contrato com terceiros. O compromisso interno
  honesto é este documento + alerta em até 6 h (cadência do sintético)
  + runbook abaixo. Chamar isso de SLA comercial seria mentira.
- **Propagação entre aparelhos**: o sintético de API prova push→pull
  imediato a cada 6 h; SLI contínuo nos aparelhos reais exigiria
  telemetria de uso que não coletamos (privacidade) — limite assumido.

## Alertas e runbook

Alerta = job vermelho no GitHub (notifica watchers). Não há paging:
escala de casal, detecção em até 6 h é o combinado.

1. **Sintético de site vermelho**: screenshot no artefato; se layout
   quebrou após deploy, rollback manual (dashboard Pages → deployment
   anterior) ou PR de revert — token de CI não tem escopo Pages.
2. **Sintético de API vermelho**: `GET /api/health`; `d1=error` →
   Cloudflare/D1, aguardar e re-disparar o workflow. Senão, Workers
   Logs filtrando `outcome=error` e o `correlationId` do run.
3. **Relatório SLI vermelho**: error budget estourado — ver acima;
   investigar pelos logs/métricas da janela antes de feature nova.
4. **Quota do D1 perto do limite** (dashboard D1 → Metrics): conferir
   a taxa `pull_unchanged` × `pull` (query acima). Pull completo
   dominando = condicional quebrado ou cliente antigo em loop;
   `pull_unchanged` dominando e mesmo assim estourando = volume novo
   de verdade (MCP/CI) — medir com `scripts/perf/measure-d1-rows.mjs`
   antes de otimizar no escuro.
5. **Usuário relata erro**: pedir o horário aproximado; buscar no
   Workers Logs por `event=client_event` e `outcome` na janela;
   correlation id liga o erro do aparelho ao log do Worker.

## Limites e caminho pago (opção futura, nada contratado)

Free: logs/traces 0,5 GB/dia e 7 dias; Analytics Engine 100 mil
pontos/dia e 3 meses; sem export OTel/Logpush configurado (exige
destino). Workers Paid (US$ 5/mês) daria 50 GB/ciclo, retenção maior e
export — só com decisão do Leonardo. Histórico além de 3 meses hoje =
relatórios semanais do GitHub (summary dos jobs).
