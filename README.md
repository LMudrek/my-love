# Central do Casal — Vamos fazer juntos

App de casal para Leonardo e Júlia, em produção em
**https://my-love-4kk.pages.dev**. Dez abas: Início, Filmes e séries,
Rolês, Agenda, Casamento, Viagens, Desejos, Mercado, Renda e Gastos.
Sem conta, sem senha, sem pagamento: cada um se identifica pelo seletor
"Quem é você aqui?" no próprio aparelho e os dois sincronizam pela
central (código de convite de 8 caracteres).

Linguagem do projeto em `CONTEXT.md`, decisões em `docs/adr/`,
operação em `OBSERVABILITY.md`, release em `RELEASING.md`, experiência/content design em `UX.md`, a camada MCP para agentes em `MCP.md` e a estratégia de testes (test as code) em `TESTING.md`.

## O que tem

- **Início**: dashboard derivado — saudação, países visitados, resumos
  navegáveis das abas e próximos compromissos. É a primeira aba e a
  tela de abertura do app (ADR-008 revisto em 21/12/2026).
- **Filmes e séries**: busca de séries via TVMaze (grátis, sem chave),
  cadastro manual, onde assistir (campo manual), voto dos dois
  ("Ver juntos" quando os dois marcam), status quero ver / assistindo /
  já vimos, nota de 1 a 5 de cada um.
- **Rolês**: tipo (jantar, cinema, em casa, ao ar livre, viagem curta),
  lugar, custo em R$ e data (opcionais), voto dos dois, status
  ideia / fazendo / já fomos.
- **Agenda**: calendário mensal, compromissos com tipo (compromisso,
  aniversário recorrente por mês-dia, viagem, casamento); viagens com
  data aparecem no calendário.
- **Casamento**: contagem em dias, compromissos do casamento,
  fornecedores manuais (Cotando → Fechado) com resumo financeiro e
  prazos de pagamento.
- **Viagens**: destino/país/data/orçamento, estados Desejada →
  Planejada → Feita; feita alimenta o contador de países do Início.
- **Desejos**: lista com quem quer, preço e link opcionais;
  Quero → Adquirido.
- **Mercado**: lista de compras Para comprar → No carrinho;
  "Concluir compra" apaga os itens do carrinho nos dois aparelhos.
- **Renda**: um registro por mês (renda de cada um + guardado juntos),
  sem cálculo derivado.
- **Gastos**: descrição, valor, data e quem pagou — sem categoria,
  sem totais, sem divisão.
- **Sync real entre aparelhos**: Worker + D1 na Cloudflare, merge por
  campo, tombstones, offline com cache local, export/import JSON
  (v2, import aceita v1) e apagar tudo propagando. Coleção ausente de
  cliente antigo nunca apaga módulo novo (ADR-006).
- **Onboarding e navegação**: guia de primeiro acesso em 3 passos
  (pular e rever depois; sessão existente não é interrompida), criar ou
  entrar com código em caminhos separados, convite copiável/compartilhável
  e navegação agrupada em Juntos, Vida a dois e Dinheiro.
- **Design**: mood board do `to-my-love` — creme `#F6F1E4`,
  azul-marinho `#1B3A5C` (Leo) e dourado original `#A9852F` (Júlia),
  como preenchimento/borda/marca, com texto marinho grande e negrito
  sobre ele para WCAG AA. Cormorant Garamond nos títulos e EB Garamond
  no corpo. Cada módulo explica o propósito e usa vazio acionável;
  salvar/apagar confirma em linguagem do casal. Conectado, a central
  vira faixa compacta de status.

## Rodar localmente

```bash
npm install
npm start        # ng serve → http://localhost:4200
npm run build    # build de produção em dist/central-do-casal/browser
```

Sem `workerUrl` em `src/environments/environment.ts`, o app roda só
com `localStorage`. Com a URL do Worker, sincroniza entre aparelhos
(ver `worker/README.md`).

## Lint

```bash
npm run lint        # ESLint (Angular/TS/fronteiras) + Stylelint + workflows + segredos + Prettier (escopo controlado)
npm run lint:fix    # correções automáticas seguras do ESLint + Prettier no escopo — revise o diff
```

Lint é portão no CI e hoje está em **zero warnings**: as baselines
(OnPush, `confirm()` nativo) foram encerradas e viraram error
(ADR-004). Prettier como portão cobre os arquivos de lint
(`eslint.config.mjs`, `stylelint.config.mjs`, `scripts/**`); o escopo
cresce conforme as fases tocam os arquivos.

## Testes

Estratégia completa em `TESTING.md` (camadas, o que cada uma prova,
onde roda, tempos, regras da casa). Resumo:

```bash
npm test               # unit + E2E MCP local + BDD + contrato live (gate de PR)
npm run test:unit      # test/unit/   (node:test, sem navegador)
npm run test:e2e:mcp   # test/e2e-mcp/ (agente MCP x Worker real local, sem rede)
npm run test:bdd       # test/bdd/    (runner BDD próprio, .feature em pt-BR)
npm run test:contract  # test/contract/ (fetch no Worker live, centrais descartáveis)
npm run test:e2e       # Playwright UI — só no CI (Chromium não instala na VM)
npm run test:synthetic # usuário sintético contra produção (site, só leitura)
npm run test:synthetic:mcp # smoke MCP em produção (central descartável)
```

- **Unit**: lógica pura (domínio, casos de uso, adaptadores, MCP com
  fakes) via TS compilado, sem DOM nem rede.
- **E2E MCP**: ciclo de vida do agente (discover → criar → emitir
  token → CRUD → confirmado → revogar → isolamento → interop sync)
  com cliente tipado contra o Worker real local (D1 falso sobre
  SQLite, migrações reais). Determinístico, sem quota, no gate.
- **BDD**: Gherkin em pt-BR (`Funcionalidade`, `Cenário`,
  `Dado`/`Quando`/`Então`) com passos em `test/bdd/steps/*.mjs`,
  incluindo o ciclo E2E do agente contra o Worker local.
- **Contrato**: contra o Worker publicado
  (`https://central-do-casal-api.leoonardomudrek.workers.dev`,
  sobrescrevível com `WORKER_URL`), só endpoints públicos e centrais
  descartáveis — nunca a sessão real do casal.
- **E2E UI**: Playwright no CI, com paridade de headers de produção
  (CSP), auditoria de layout com prints e teste de layout. É
  confirmação final: o gate local completo (lint + build + `tsc` +
  `npm test`) roda antes do envio (ADR-011).
- **Sintético**: abre a produção em Chromium real (layout/CSP) e roda
  o smoke MCP numa central descartável — pós-deploy e agendado a
  cada 6 h (agendado também exercita API/sync).

## Fonte externa — como ligar o TMDB depois (T25)

1. Leonardo cria a conta gratuita em themoviedb.org e o token de
   leitura v4.
2. Registrar o `TmdbSearchAdapter` na lista do `TITLE_SEARCH_PORT` no
   `app.config.ts`, antes do TVMaze, com a chave injetada (não
   `setApiKey()` mutável) — ver ADR-010.
3. Filmes passam a aparecer na busca externa, não só no cadastro manual.

Nada de chave inventada: sem chave, o TMDB fica desativado e o app usa
TVMaze + cadastro manual.

## MCP para agentes de IA

O mesmo Worker expõe `POST /mcp` (Model Context Protocol, revisões
2026-07-28 e legado 2025-11-25/2025-06-18/2025-03-26, stateless):
9 tools para criar uma central, entrar com código de convite e
gerenciar as 10 coleções, com token MCP escopado (leitura/escrita),
validade fixa curta e revogável, emitido na faixa Central do app
(header `Authorization: Bearer`, fallback em argumento; token de
membro no MCP é legado em deprecação). Sem apagar tudo, sem operação
em massa, sem OAuth (ADR-012). Como conectar, tools, modelo de
segurança e riscos em `MCP.md`.

## Persistência compartilhada (Cloudflare)

O Worker é o único que fala com o D1; cada membro tem um token guardado
no navegador dele (no D1, só o SHA-256, expiração de 90 dias
deslizante); toda query filtra por `couple_id`. Código de convite de
8 caracteres, expira em 7 dias e pode ser regenerado. Offline, o cache
local segura as mudanças e sincroniza na reconexão. Polling de 15 s
com a aba visível. Rate limit, CORS com allowlist, validação por
coleção e tetos protegem a API (ADR-009); logs/métricas/traces sem
PII em `OBSERVABILITY.md`.

## CI/CD

**Site oficial: https://my-love-4kk.pages.dev** (Cloudflare Pages —
deploy automático a cada push na `main`, preview por PR). O endereço
antigo do GitHub Pages está aposentado.

- **CI** (`.github/workflows/feature-pr.yml`): push de `feature/**` /
  `hotfix/**` e PR para a `main` — lint, build, `tsc`
  (app/testes/E2E/Worker), unit + E2E MCP local + BDD + contrato
  (job `ci`) e E2E Playwright de UI (job `e2e`). O PR para a `main`
  abre sozinho se ainda não existir. A `main` é protegida: PR
  obrigatório + checks verdes.
- **Deploy do Worker** (`.github/workflows/deploy.yml`): a cada push
  na `main`, migrações D1 + `wrangler deploy` + health check, com o
  secret `CLOUDFLARE_API_TOKEN` do repo.
- **Sintético** (`.github/workflows/synthetic.yml`): pós-deploy e a
  cada 6 h — site em Chromium + smoke MCP em central descartável
  (agendado também API/sync); falha é job vermelho com screenshot e
  passos de rollback manual (não há rollback automático — o token de
  CI não tem escopo Pages).
- Processo completo em `RELEASING.md`. Sem `package-lock.json` por
  decisão (ADR-011): o CI verde é o portão de dependências.

## Estrutura

Arquitetura hexagonal leve (ADR-001): domínio puro → casos de uso →
apresentação fina; infraestrutura implementa as portas. O composition
root é o `app.config.ts` (único lugar que conhece os adaptadores);
fronteiras são verificadas por lint no CI.

```
src/app/
  app.ts / app.config.ts        # shell (10 abas) + composition root
  domain/                       # puro: agregados, merge, validação, portas (ports/)
    catalog/ couple/ modules/ sync/
  application/                  # casos de uso testáveis sem Angular
    catalog/ couple/ data/ modules/ search/ seed/ sync/
  infrastructure/               # adaptadores das portas
    http/                       # Worker (sync, casal, cliente com correlation id)
    search/                     # TVMaze (+ TMDB quando houver chave, T25) com fallback
    storage/ system/            # localStorage, relógio, ids
    observability/              # telemetria do front (buffer + lote autenticado)
  presentation/                 # Angular fino: facades de signals + OnPush
    home/ titles/ roles/ agenda/ wedding/ trips/ wishes/ market/
    income/ expenses/ couple/   # componente + facade por aba
    shell/                      # facade do rodapé/exportar/apagar
    state/                      # Store/Sync casca fina + tokens de DI das portas
    shared/                     # cards burros, star-rating, diálogo de confirmação
worker/                         # Worker + D1 (wrangler, migrações, README próprio)
docs/adr/                       # decisões de arquitetura e produto
```

Path aliases (`@domain/*`, `@application/*`, `@infrastructure/*`,
`@presentation/*`) valem na apresentação e no shell. Domínio, aplicação
e infraestrutura usam imports relativos de propósito: são compilados
para JS e rodados pelo `node:test` (o tsc não reescreve alias).
