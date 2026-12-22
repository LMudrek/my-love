# Test as Code — estratégia de testes da Central do Casal

Documento único da estratégia (fase Test as Code, 21/12/2026):
o que cada camada prova, o que ela **não** prova, onde roda, quanto
demora e como adicionar teste. Números medidos em 21/12/2026
(VM local e runs do CI); se um número aqui divergir do run, o run
manda e este arquivo se corrige no mesmo PR.

Regra de ouro da casa: **sessão real de Leonardo e Júlia intocada**.
Todo teste que precisa de central cria uma **descartável** (banco em
memória, Worker live ou produção) e descarta as credenciais no fim.
Nenhum teste lê, escreve ou imprime dado/token do casal.

## As camadas

| Camada | Onde | Comando | Tamanho / tempo típico |
| --- | --- | --- | --- |
| Unit | `test/unit/*.test.mjs` | `npm run test:unit` | 355 testes, ~15 s com compilação |
| E2E MCP (Worker local) | `test/e2e-mcp/*.test.ts` | `npm run test:e2e:mcp` | 25 testes, ~1,5 s |
| BDD pt-BR | `test/bdd/` | `npm run test:bdd` | 28 cenários, ~8 s com compilação |
| Contrato (Worker live) | `test/contract/*.test.mjs` | `npm run test:contract` | 69 testes, rede + quota do IP |
| E2E UI (Playwright) | `test/e2e/*.spec.ts` | `npm run test:e2e` | 31 arquivos, job de ~4,5 min no CI |
| Auditoria de layout | `test/e2e/audit-layout.spec.ts` | dentro do E2E UI | prints das 10 abas, artefato do CI |
| Sintético produção | `test/synthetic/` | `npm run test:synthetic` (+ `:mcp`) | job de ~1–2 min pós-deploy |
| Lint + tipos + build | raiz, `worker/` | `npm run lint`, `tsc`, `npm run build` | lint 0 warnings é portão |

`npm test` = unit + E2E MCP + BDD + contrato, nessa ordem (falha
rápida no local/determinístico antes de gastar rede no contrato).
É o que o job `ci` do `feature-pr.yml` roda como gate de PR, junto
de lint, build e `tsc` (app, testes/E2E, Worker). O job `e2e`
(Playwright) é separado e também gate.

### Unit — lógica pura, sem DOM nem rede

Domínio, casos de uso e adaptadores compilados (`tsconfig.tests.json`
→ `out-tsc/`), handlers/protocolo/catálogo MCP com dependências
falsas, paridade catálogo × sanitizadores, rate limit, observability
e o smoke MCP contra Worker local. Prova regra e cálculo; **não**
prova HTTP, SQL, auth de verdade nem layout. É onde mora o teste de
regressão barato: achou bug de lógica, o primeiro teste é aqui.

### E2E MCP — ciclo de vida do agente contra o Worker real local

Cliente MCP tipado (`test/support/mcp-client.ts`, JSON-RPC sobre
HTTP, eras 2026-07-28 e legada, sem dependência nova) falando com o
Worker **real** (`worker/src/index.ts`) servido em processo Node,
com D1 falso sobre `node:sqlite` aplicando as **migrações reais**
(`test/support/local-worker.ts`). Banco novo a cada run, porta
efêmera, IP de teste por header para rate limit determinístico.

Cobre ponta a ponta: discover/initialize/tools-list, criar central
via MCP, entrar com código, emitir token leitura/escrita, CRUD das
10 coleções (fornecedor com quem-pagou/estimativa, título com
voto/nota), `casamento_resumo`, confirmado/preview/simular em
destrutiva e financeira, leitura negando escrita, revogar → 401,
código errado/sem token → erro genérico, isolamento entre duas
centrais e interoperabilidade MCP ↔ `/api/sync` nos dois sentidos.

Prova o **código do PR inteiro** (protocolo + auth + escopo + SQL +
merge) sem rede e sem quota — é o gate que faltava: antes, quebrar
o Worker só aparecia no contrato contra produção, depois do deploy.
**Não** prova a borda Cloudflare (Browser Integrity Check, headers
de borda, limites de CPU/batch do plano, D1 de verdade): isso é do
contrato live e do smoke pós-deploy. SQL é o mesmo dos dois lados
(SQLite + mesmas migrações), então divergência local × produção
tende a ser de borda, não de regra.

### BDD pt-BR — comportamento em linguagem do casal/agente

Runner próprio mínimo (`test/bdd/run.mjs`, sem dependência),
`Funcionalidade`/`Cenário`/`Dado`/`Quando`/`Então`, passos em
`test/bdd/steps/*.mjs`. Dois sabores: comportamento com fakes em
memória (`mcp.feature`, `sync.feature`, `layout.feature` — rápido,
prova a regra) e ciclo E2E do agente contra o Worker local
(`mcp-e2e.feature` — prova o fluxo). Poucos cenários, parametrizados
pelo texto do passo; cenário novo só se contar uma história que os
outros não contam. Passo sem definição falha alto, nunca pula.

### Contrato — o Worker publicado, com a borda junto

Fetch contra o Worker **live** (produção por padrão; `WORKER_URL`
sobrescreve, inclusive para o Worker local), só endpoints públicos,
centrais descartáveis reusadas por arquivo para caber no orçamento
de creates/joins do IP. Prova o que está publicado de verdade:
CORS/Origin, rate limit estourando, tombstone, clamp de carimbo,
proibições estruturais do token MCP. **Não** prova o código do PR
antes do deploy — por isso ele é a última camada do `npm test`, e
falha só nele pede conferir `GET /api/health` antes de culpar o PR.

Armadilha conhecida: o IP de saída da VM de desenvolvimento
rotaciona a cada request, então o `zz-rate-limit` (429 por IP)
**não** reproduz da VM contra produção — ele prova no CI (IP único
do runner) e, com contagem exata, contra o Worker local:
`WORKER_URL=http://127.0.0.1:<porta> RATE_LIMIT_EXACT=1 node --test
test/contract/zz-rate-limit.test.mjs` (harness em
`test/support/local-worker.ts`). Falha só nesses dois testes rodando
da VM é ambiente, não regressão.

Sonda de transição reintroduzida na fase performance/quota só para
o pull condicional (`worker-performance.test.mjs`): sem ETag no
Worker live, os 3 testes pulam nomeando o motivo; após o deploy,
ativam sozinhos. Remover a sonda numa fase futura. Histórico: sem
sondas de transição desde a fase Test as Code: `/mcp`, o
endurecimento e a ordem estável da F6 estão em produção, então o
contrato afirma o comportamento atual direto (32 testes MCP, zero
skip). Mudança futura **incompatível** com o publicado reintroduz a
sonda na mesma PR (pular contra Worker antigo, ativar após deploy),
senão o CI reprova contra produção antes do merge e trava o deploy
— o deadlock que as sondas existiam para evitar. Os skips que
restam são de ambiente, não de transição: manipulação direta do D1
só com Worker local (`worker-security`) e a sonda SEC antiga
(`probe-worker.mjs`) dos arquivos que ainda a usam.

### E2E UI (Playwright) — o que o usuário vê, só no CI

Chromium real, build de produção servido com os **mesmos headers de
produção** (CSP incluído, lido do mesmo arquivo que a produção usa —
suíte sem CSP passa com a página publicada sem estilo, foi o
incidente de 20/12/2026). Assertiva elemento visível, estilo
computado onde importa, zero violação de CSP/erro de console.
Fala com o Worker live (centrais descartáveis), serial
(`workers: 1`) para não disputar rate limit, `expect` de 15 s pela
propagação entre contextos. **Só roda no CI** (Chromium não instala
na VM): é confirmação final antes do merge, não ferramenta de
depuração — o gate local completo roda antes do envio.

### Auditoria de layout — prints como evidência

`audit-layout.spec.ts` fotografa as 10 abas (desktop + mobile, dados
estressantes) e o CI sobe `audit-screenshots` sempre (14 dias).
Asserção geométrica não substitui evidência visual: sobreposição e
barra deslocada já passaram por assert e apareceram no print.
Falha de E2E sobe `test-results/` + `playwright-report/` (7 dias,
trace e screenshot só na falha).

### Sintético — produção como usuário, pós-deploy e a cada 6 h

`synthetic.yml` em push na main, agendado e manual. Três checagens:

1. **Site** (`check-production.mjs`): abre a home publicada em
   Chromium, repete por alguns minutos esperando o Pages publicar,
   assertiva heading, navegação, abertura no Início, estilos
   computados e CSP limpo; screenshot sempre como artefato
   (`synthetic-home`, 14 dias). Só leitura.
2. **Smoke MCP** (`check-mcp.mjs`, `npm run test:synthetic:mcp`):
   ciclo mínimo do agente contra o Worker publicado — discover, 9
   tools, criar central descartável, resumo, adicionar/listar/
   remover com confirmado, emitir leitura, leitura negando escrita,
   revogar → 401. Sonda inicial repete por ~1 min (deploy do Worker
   roda em paralelo); depois disso, falha é falha, sem retry que
   mascare. 1 create por merge.
3. **API/sync** (`check-api.mjs`, só agendado/manual): health rico,
   criar, join, push/pull entre membros e ciclo do token MCP.

Falha = job vermelho (o alerta) com screenshot/diagnóstico e passos
de rollback manual no log. **Não há rollback automático**: o token
de CI da Cloudflare não tem escopo Pages. Deploy só é "verificado"
com sintético verde — status 200 + health não provam página nem MCP.

## Regras da casa

- **Gate local antes de push**: lint 0 warnings, `tsc` de todos os
  alvos (app, `test:compile`, Worker), build, `npm test` e revisão
  do diff inteiro. **Um push consolidado** por fase, já esperado
  verde; CI não é sonda de depuração (consome CI/CD e já custou
  overflow reconhecido em fases anteriores).
- **Main protegida**: PR obrigatório + checks verdes (`ci` e `e2e`).
  O PR abre sozinho no push de `feature/**`/`hotfix/**`.
- **Nunca commitar `package-lock.json`** (decisão registrada): sem
  lockfile, `npm install` no CI e o CI verde é o portão de
  dependências; `npm audit --audit-level=high` barra High/Critical
  na raiz e no Worker.
- **Dados descartáveis sempre**: central criada pelo teste, token
  descartado no fim, nada de credencial em log, print ou artefato.
  Rate limit é orçamento: reusar central por arquivo, IP de teste
  no local, e o arquivo que estoura limite de propósito roda por
  último (`zz-rate-limit`).
- **Retries só onde já é padrão justificado**: espera de publicação
  do Pages e sonda do smoke (propagação), `expect` de 15 s do
  Playwright (propagação entre contextos). Teste que precisa de
  retry para passar é flaky: conserta a causa ou tira do gate.
- **Regressão antes da correção**: bug que chegou em produção ganha
  teste na camada mais barata que o teria pegado, antes do fix.
- Dourado `#a9852f` e CSP são intocados por fase de teste; contraste
  se resolve pelo uso, não mudando o tom.

## Como adicionar teste

- **Regra/cálculo novo** → unit em `test/unit/` (`.test.mjs`,
  node:test). Se importa domínio/aplicação, o `test:compile` já
  compila; Worker importa direto de `worker/src/*.ts`.
- **Comportamento novo do agente** → primeiro no E2E MCP
  (`test/e2e-mcp/`, cliente + Worker local; coleção nova entra na
  tabela de `mcp-collections.test.ts`), e cenário BDD só se for
  história nova em `mcp-e2e.feature` + passo em
  `steps/mcp-e2e.steps.mjs` (cuidado: passo com texto igual ao de
  outro arquivo casa com o primeiro registrado — nomeie distinto).
- **Só o publicado prova** (borda, header, limite real) → contrato
  em `test/contract/`, reusando central do arquivo e o cliente
  compartilhado; nada de `rpc()` novo duplicado.
- **UI/fluxo do casal** → Playwright em `test/e2e/` com os helpers
  existentes (central descartável, navegação, diálogos); layout
  novo entra também na auditoria de prints.
- **Produção precisa vigiar** → sintético, enxuto e com runbook no
  erro; custo em creates declarado no comentário do workflow.

## Como ler uma falha

1. **Unit/BDD/E2E MCP**: é o código do PR. Reproduza com o comando
   da camada; E2E MCP e BDD E2E são determinísticos (banco novo,
   sem rede) — falha que não reproduz é bug do teste, trate como tal.
2. **Contrato**: pode ser o Worker live fora do ar ou rate limit do
   IP. Confira `GET /api/health` e o log `[probe]`; 429 em create/
   join é orçamento do IP, não regressão.
3. **E2E UI**: baixe `e2e-failure-artifacts` (trace + screenshot) e
   `audit-screenshots`; cenário de central/sync também pode ser o
   Worker live. Não rode local esperando Chromium: reproduza a
   lógica em unit/BDD e use o CI como confirmação.
4. **Sintético vermelho pós-deploy**: screenshot e diagnóstico no
   run; health degradado = D1/Cloudflare, aguardar e re-disparar;
   começou no deploy = PR de revert do merge suspeito e o sintético
   confirma a volta (runbook em `OBSERVABILITY.md`).
5. **Lint de workflow/segredo**: `scripts/lint/` diz o arquivo e a
   regra (action sem SHA, YAML inválido, segredo no diff).

## Specs e decisões

Método TLC por fase em `.specs/features/<fase>/` (SPEC/DESIGN/TASKS);
esta fase: `.specs/features/test-as-code/`. Decisões em `docs/adr/`
(lint como portão, E2E CI-only, sem lockfile, MCP sem OAuth).
Operação e SLO do sintético em `OBSERVABILITY.md`; release em
`RELEASING.md`; camada MCP em `MCP.md`.
