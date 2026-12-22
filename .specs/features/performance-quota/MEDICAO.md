# Performance/quota — MEDICAO (antes/depois)

Régua: `node scripts/perf/measure-d1-rows.mjs` — Worker real local +
D1 falso sobre `node:sqlite` com as migrações reais. Massa semeada:
central "real" plausível (180 títulos, 40 rolês, 260 itens de
mercado, 150 tombstones, 2 membros) + **800 centrais descartáveis**
acumuladas (2 títulos, 2 itens, 12 tombstones cada) + 5.000
contadores de rate limit vencidos. Totais: `deleted` 9.750 linhas,
`titles` 1.780, `items` 1.860, `couples` 801.

Linhas varridas são **estimadas** por `EXPLAIN QUERY PLAN` (SCAN =
linhas da tabela; SEARCH indexado = linhas devolvidas/afetadas,
mínimo 1) — não é o contador da Cloudflare, é a mesma régua nos dois
lados. O tamanho real da `deleted` em produção não foi lido (sessão
real intocada); o que a medição prova é o formato do custo: antes,
cada pull varria a `deleted` inteira, fosse ela do tamanho que
fosse; depois, o pull parado varre 2 linhas.

## Por operação (linhas varridas~ / escritas / queries / bytes)

| Operação | Antes | Depois |
| --- | --- | --- |
| health | 0 / 0 / 1 | 0 / 0 / 1 |
| pull completo | **10.232** / 1 / 6 / 84 KB | 632 / 0 / 5 / 84 KB |
| pull sem mudança (condicional) | **10.232** / 1 / 6 / 84 KB (200) | **2 / 0 / 1 / 0 (304)** |
| push sem mudança | 10.232 / 1 / 6 | 632 / 0 / 5 |
| push 1 item novo | 10.233 / 2 / 7 | 635 / 2 / 8 |
| auth inválida | 1 / 0 / 1 | 2 / 0 / 1 |
| criar central (rate limit) | 2 / 3 / 4 | 202 / 103 / 5¹ |
| join válido (rate limit) | 5 / 2 / 6 | 5 / 2 / 6 |
| telemetria (1 evento) | 4 / 2 / 4 | 4 / 1 / 3 |
| MCP tools/list | 2 / 1 / 2 | 2 / 1 / 2 |
| MCP central_resumo | 10.237 / 3 / 10 | 637 / 3 / 10 |
| MCP colecao_listar (limite 5) | 10.237 / 2 / 10 | 637 / 2 / 10 |
| MCP item_adicionar | 10.239 / 4 / 12 | 640 / 5 / 13 |
| sintético API (ciclo inteiro) | 19.518 / 8 / 24 | 224 / 109¹ / 27 |

¹ Criar central agora limpa até 100 contadores de rate limit
vencidos por vez (oportunista, índice `window_start`): na medição
havia 5.000 vencidos semeados, então as primeiras ~50 criações
pagam ~200 linhas varridas/100 escritas drenando o backlog; em
regime (sem vencidos acumulados) o custo volta a ~2/3. É troca
consciente: drenar lixo com teto por operação em vez de deixar
`join_attempts` crescer para sempre.

Leitura da tabela:

- O scan de `deleted` (9.750 das 10.232 linhas do pull) some com o
  índice: pull completo cai para o tamanho da própria central
  (632 = 180+40+260+150+auth). MCP idem (637/640) sem mudar a
  semântica de leitura integral das tools.
- Pull parado (o caso dominante do polling) cai de 10.232 para
  **2 linhas** (auth indexada com a versão no JOIN) e 0 bytes.
- Auth não escreve mais por request (renovação 1×/hora): pull e
  push sem mudança escrevem **0**. Push que muda escreve o item +
  o bump de versão (2), sem a escrita de auth de antes.
- Health, rate limit, join e telemetria já eram baratos e seguem.

## Orçamento de dia típico × 5M rows_read/dia (free)

Premissas declaradas (dia de uso real do casal): 2 aparelhos, app
visível ~4 h em cada um, 40 pushes de edição, 20 leituras MCP,
sintético 4×/dia, 20 lotes de telemetria.

- **Antes** (pull completo a cada 15 s visível = 1.920 pulls/dia):
  1.920×10.232 + 40×10.233 + 20×10.237 + 4×19.518 ≈ **20,3M
  linhas/dia — 4× o limite**, na massa semeada. Mesmo com a
  `deleted` de produção menor, a conta estoura rápido: a 10 mil
  linhas de tombstone acumulados, **488 pulls** consomem os 5M; e
  CI/contrato/E2E/sintético também puxam contra produção varrendo a
  mesma tabela. Foi esse o formato do incidente de 21/12/2026.
- **Depois** (polling adaptativo: ~600 pulls condicionais/dia nos
  dois aparelhos + pull completo só quando muda, ~40): 600×2 +
  40×632 + 40×635 + 20×637 + 4×224 ≈ **69 mil linhas/dia ≈ 1,4%
  do limite**.
- **Dia pesado depois** (2 aparelhos visíveis 12 h cada, 200
  mudanças, 100 leituras MCP): ≈ **324 mil ≈ 6,5%** — abaixo da
  meta de 10% (500 mil) documentada em `OBSERVABILITY.md`, com
  folga de ~15× sobre o dia típico.
- Escritas depois: ~2 por push que muda + renovação de auth
  1×/hora/aparelho + rate limits ≈ centenas/dia, contra 100 mil do
  free. Antes, só o polling escrevia 1 linha de auth por pull
  (1.920/dia no cenário acima, fora CI).

## O que continua custando (registrado, não escondido)

- Pull completo e leitura MCP seguem proporcionais ao tamanho da
  central (632–640 linhas na massa semeada). Se a central crescer
  para milhares de itens, o pull completo por mudança cresce junto
  — o condicional é o que protege o caso parado. Query parcial no
  MCP (contagem/lista sem ler tudo) fica como fase futura se o uso
  de agente crescer; hoje é ocasional.
- Centrais descartáveis continuam acumulando armazenamento (sem
  limpeza automática — critério conservador em OBSERVABILITY.md).
  Com índice + 304, acúmulo não custa mais leitura; o custo é
  armazenamento, quota separada e ordens de magnitude abaixo.
