# Central do Casal — MVP 1: Vamos fazer juntos

App de casal para Leonardo e Júlia. Filmes e séries + rolês. Cada um marca
com a sua cor; quando os dois marcam, vai para a lista de fazer juntos.

## O que tem
- **Filmes e séries**: busca de séries via TVMaze (grátis, sem chave),
  cadastro manual de filme ou série, onde assistir (campo manual),
  status quero ver / assistindo / já vimos, nota de 1 a 5 estrelas de cada um.
- **Rolês**: tipo (jantar, cinema, em casa, ao ar livre, viagem curta),
  lugar, custo em R$ e data (opcionais), status ideia / fazendo / já fomos.
- **Listas derivadas**: só Leo, só Júlia, juntos, em andamento, já feito.
  A regra "os dois marcaram → juntos" vive em `src/app/domain/catalog/matching.ts`,
  nunca é guardada à mão.
- **Sem conta, sem senha, sem pagamento.** Dados só no navegador
  (`localStorage`, chave `central-do-casal-mvp1-v1`). Exportar e apagar
  no rodapé.
- **Design**: mood board do `to-my-love` — creme `#F6F1E4`, azul-marinho
  `#1B3A5C` (Leo), dourado `#A9852F` (Júlia), Cormorant Garamond nos
  títulos e EB Garamond no corpo, coluna única, cartões com cantos dourados.
  Estados vazio / carregando / erro cobertos.

## Rodar localmente
```bash
cd app
npm install
npm start        # ng serve → http://localhost:4200
npm run build    # build de produção em dist/central-do-casal/browser
```

## Lint
```bash
npm run lint        # ESLint (Angular/TS/fronteiras) + Stylelint + workflows + segredos + Prettier (escopo controlado)
npm run lint:fix    # correções automáticas seguras do ESLint + Prettier no escopo — revise o diff
```
Warnings de baseline conhecidos (não barram): OnPush nos 7 componentes
(T18) e `confirm()` nativo ×3 (T19) — viram error nas fases que corrigem.
Prettier como portão cobre por enquanto só os arquivos de lint
(`eslint.config.mjs`, `stylelint.config.mjs`, `scripts/**`): o restante do
repo (45 arquivos) entraria num PR gigante de reformatação; o escopo
cresce conforme as fases tocam os arquivos.

## Testes
```bash
npm test            # roda TUDO: unit + contrato + BDD (Node puro, um comando)
npm run test:unit     # só test/unit/   (node:test)
npm run test:contract # só test/contract/ (node:test + fetch no Worker live)
npm run test:bdd      # só test/bdd/    (runner BDD próprio, .feature em pt-BR)
```

- **Unit** (`test/unit/`): `node:test`, sem navegador. Testa lógica pura
  (domínio, casos de uso e adaptadores) importando o TS compilado
  ou via `tsc` — ver `test/unit/README.md` quando a frente de testes
  escrever os testes de comportamento.
- **Contrato** (`test/contract/`): `node:test` + `fetch` do Node contra o
  Worker publicado (`https://central-do-casal-api.leoonardomudrek.workers.dev`,
  sobrescrevível com `WORKER_URL`). Não usa token da Cloudflare nem toca
  no D1 — só endpoints públicos. Precisa de internet.
- **BDD** (`test/bdd/`): `node test/bdd/run.mjs` lê `test/bdd/features/*.feature`
  (Gherkin em pt-BR: `Funcionalidade`, `Cenário`, `Dado`/`Quando`/`Então`/`E`/`Mas`)
  e executa os passos registrados em `test/bdd/steps/*.mjs`
  (`export const steps = [{ match: /regex/, fn: async (ctx, ...grupos) => {} }]`).
  Um passo sem definição falha o cenário com mensagem clara.
- **Não há Chrome nesta VM: `ng test`/Karma não rodam aqui**; a UI é
  coberta pelo E2E (Playwright) no CI.
- `npm run build` e `npx tsc --noEmit` precisam passar antes de qualquer
  publicação.

## Fonte externa — como ligar o TMDB depois
1. Leonardo cria a conta gratuita em themoviedb.org e copia a chave.
2. Preencher `tmdbApiKey` em `src/environments/environment.ts`.
3. Registrar o `TmdbSearchAdapter` na lista do `TITLE_SEARCH_PORT` no
   `app.config.ts`, antes do TVMaze (T25).
4. Filmes passam a aparecer na busca externa, não só no cadastro manual.

Nada de chave inventada: sem chave, o TMDB fica desativado e o app usa
TVMaze + cadastro manual.

## Persistência compartilhada (Cloudflare — novo)
Sem `workerUrl`, o app é o MVP 1 puro (só localStorage). Para sincronizar
entre Leonardo e Júlia:
1. Seguir `worker/README.md`: criar conta grátis na Cloudflare, D1
   `central-do-casal`, publicar o Worker e anotar a URL.
2. Colar a URL em `workerUrl` em `src/environments/environment.ts`.
3. Abrir o app, criar a central ("Nossa central") e compartilhar o
   código de 6 caracteres com o outro. O outro entra com o código.
4. Opcional: ligar o Pages (ver `worker/README.md`, seção CI/CD) para
   deploy automático a cada push na `main` + preview por PR.

Como funciona: o Worker é o único que fala com o D1; cada membro tem
um token guardado no navegador dele (no D1, só o SHA-256); toda query
filtra por `couple_id`. Offline, o cache local + fila seguram as
mudanças e sincronizam na reconexão. Polling de 15 s com a aba visível.

## CI/CD

**Site oficial: https://my-love-4kk.pages.dev** (Cloudflare Pages — deploy
automático a cada push na `main`, preview por PR). O endereço antigo
https://lmudrek.github.io/my-love/ (GitHub Pages, app sem Worker) está
**aposentado**: o workflow que publicava nele
(`.github/workflows/deploy.yml`) foi removido; a remoção é reversível pelo
histórico git (`git revert` do commit de remoção). Falta só o Leonardo
desativar o Pages em Settings → Pages do repositório, para o site antigo
sair do ar de vez — remover o workflow impede novos deploys, mas não apaga
o site já publicado.

**CI** (`.github/workflows/feature-pr.yml`, "CI — feature para PR"): roda em push de `feature/**` e `hotfix/**` e em pull request para a `main`, no runner `ubuntu-latest` com Node 24 — `npm install`, `npm run build`, `npx tsc --noEmit -p tsconfig.app.json` + `tsconfig.tests.json` + `worker/tsconfig.json` e `npm test` (unit + contrato + BDD, sem Chrome; `ng test` / Karma não rodam aqui — sem navegador — e ficam para a evolução de E2E). Depois do CI, o workflow abre o PR para a `main` sozinho (se ainda não existir um aberto da branch). Os testes de contrato batem no Worker live, só em endpoints públicos, sem token; se só eles falharem, pode ser o Worker fora do ar — confira `GET /api/health` antes de culpar o código. Se qualquer passo falhar, o workflow fica vermelho e o PR não pode ser mergeado — a `main` é protegida (PR obrigatório + check verde, regra criada em 06/12/2026).

**Deploy do Worker por CI**: o Worker é publicado pelo workflow `.github/workflows/deploy.yml` ("Deploy — Cloudflare") a cada push na `main` (ver `worker/README.md`): migrações D1 + `wrangler deploy` + health check. O deploy usa o secret `CLOUDFLARE_API_TOKEN` do repo. O processo completo de release está em `RELEASING.md`.

## Estrutura

Arquitetura hexagonal leve (F1+F2): domínio puro → casos de uso →
apresentação fina; infraestrutura implementa as portas. O composition
root é o `app.config.ts` (único lugar que conhece os adaptadores);
fronteiras são verificadas por lint no CI.

```
src/app/
  app.ts / app.config.ts        # shell + composition root (adaptadores, APP_INITIALIZER)
  domain/                       # puro: agregados, merge, validação, portas (ports/)
  application/                  # casos de uso testáveis sem Angular
    catalog/ couple/ data/ search/ seed/ sync/   # sync-engine = caso de uso sync-now
  infrastructure/               # adaptadores das portas
    http/                       # Worker (sync, casal, cliente com correlation id)
    search/                     # TVMaze (+ TMDB quando houver chave, T25) com fallback
    storage/ system/            # localStorage, relógio, ids
    observability/              # telemetria do front (buffer + lote autenticado)
  presentation/                 # Angular fino: facades de signals + componentes OnPush
    titles/ roles/ couple/      # componente + facade por feature
    shell/                      # facade do rodapé/exportar/apagar
    state/                      # Store/Sync casca fina + tokens de DI das portas
    shared/                     # cards burros, star-rating, diálogo de confirmação
```

Path aliases (`@domain/*`, `@application/*`, `@infrastructure/*`,
`@presentation/*`) valem na apresentação e no shell. Domínio, aplicação
e infraestrutura usam imports relativos de propósito: são compilados
para JS e rodados pelo `node:test` (o tsc não reescreve alias).
