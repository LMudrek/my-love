# Central do Casal — Worker (Cloudflare Workers + D1)

API da central do casal. O Worker é o único ponto que fala com o D1;
o front (Angular) nunca acessa o banco direto.

## O que faz
- `POST /api/couple` — cria a central (código de 6 caracteres) + membro.
- `POST /api/couple/join` — entra na central com o código (rate limit:
  10 falhas por código em 10 minutos).
- `GET /api/sync` — lê títulos, rolês e tombstones da central.
- `PUT /api/sync` — grava o estado com merge last-write-wins + tombstones.
- `GET /api/health` — `{ok: true}`.

Autorização: `Authorization: Bearer <member_token>`. O token é gerado
aqui, devolvido UMA vez na criação/entrada e guardado no navegador do
membro. No D1 fica só o SHA-256 dele. Sem token válido: 401, sem ler
nem escrever nada. Toda query filtra por `couple_id` do token.

## Ligar (Leonardo, na conta Cloudflare gratuita)
1. Criar conta em https://dash.cloudflare.com/sign-up (plano grátis,
   sem cartão).
2. Instalar o Wrangler e entrar:
   ```bash
   cd worker
   npm install
   npx wrangler login
   ```
3. Criar o banco D1 e anotar o `database_id` que o comando devolver:
   ```bash
   npx wrangler d1 create central-do-casal
   ```
4. Colocar esse `database_id` no lugar de `COLOQUE_O_DATABASE_ID_AQUI`
   em `wrangler.jsonc`.
5. Criar as tabelas:
   ```bash
   npm run db:migrate
   ```
6. Publicar o Worker e anotar a URL (ex.:
   `https://central-do-casal-api.<seu-subdominio>.workers.dev`):
   ```bash
   npm run deploy
   ```
7. Colar essa URL em `src/environments/environment.ts` (`workerUrl`).
   Sem URL, o app continua só com localStorage (MVP 1).
8. Testar: `curl https://<sua-url>/api/health` → `{"ok":true}`.

## CI/CD (Pages — deploy automático)
1. No dashboard Cloudflare: Workers & Pages → Create → Pages →
   Connect to Git → escolher o repo `LMudrek/my-love`.
2. Build: Framework preset `Angular`; Build command
   `npm ci && npm run build`; Output directory
   `dist/central-do-casal/browser`; Root directory `app`
   (o projeto Angular mora em `app/`, não na raiz do repo).
3. Deploy. A partir daí, cada push na `main` publica sozinho e
   cada PR ganha uma preview URL.
4. O GitHub Pages (`lmudrek.github.io/my-love/`) continua no ar como
   fallback até o Leonardo confirmar a troca de URL.

## CI/CD de deploy (Worker — GitHub Actions)

O deploy do Worker é automático, mas **só depois que os testes passam
na `main`**. Workflow: `.github/workflows/deploy-worker.yml`.

- **Gatilho automático:** `workflow_run` — quando o workflow "Testes
  (build + tipos + testes)" conclui com **sucesso** na `main`. Se os
  testes falharem, o deploy não roda (condição `if:` do job).
- **Gatilho manual:** `workflow_dispatch` na aba Actions do repo →
  "Deploy do Worker (Cloudflare)" → Run workflow. Não roda os testes:
  use só quando o run de testes da mesma revisão já passou, ou para
  republicar de emergência.
- **O que o job faz, em ordem:** checkout da revisão validada →
  `npm ci` em `worker/` → `tsc --noEmit` → `wrangler d1 migrations
  apply central-do-casal --remote` → `wrangler deploy` → verificação
  `GET /api/health` (espera `{"ok":true}`, falha se for outra coisa).
  Migração e deploy acontecem no mesmo job, com segundos de distância,
  para a janela de incompatibilidade entre Worker e banco ser mínima
  (ver F5, achado da revisão the-judge).
- **Um deploy por vez** (`concurrency: deploy-worker`); um deploy em
  andamento nunca é cancelado por outro.

### Secrets (criar 1 vez, no repo)

Repo → Settings → Secrets and variables → Actions → New repository
secret:

1. `CLOUDFLARE_API_TOKEN` — token de API da Cloudflare com os
   escopos **Account > Workers Scripts > Edit** e **Account > D1 >
   Edit** (os dois, na conta do Leonardo). Sem o D1 Edit, a migração
   falha com 403. Crie com expiração curta (ex.: 30 dias) e revogue
   quando não precisar mais.
2. `CLOUDFLARE_ACCOUNT_ID` — **opcional**: o id da conta
   (`99aa3b74cb72f08848bb813799a5a523`) já está no workflow como valor
   fixo, porque account id não é segredo. Só crie o secret se quiser
   trocar a conta sem editar o arquivo — o valor do secret prevalece.

Sem o `CLOUDFLARE_API_TOKEN`, o workflow falha no primeiro passo que
fala com a Cloudflare e nada é publicado. O token nunca aparece nos
logs: o Wrangler o recebe só como variável de ambiente.

### Se o deploy falhar

1. Abra o run na aba **Actions** do repo → "Deploy do Worker
   (Cloudflare)" → o run vermelho → o job `deploy`. O log mostra
   qual passo falhou.
2. **Falha em "Aplicar migrações D1":** quase sempre é o token sem
   escopo D1 Edit (erro 403) ou o banco com outro nome. Confira os
   escopos do token em My Profile → API Tokens no dashboard da
   Cloudflare e o `database_id` em `wrangler.jsonc`.
3. **Falha em "Publicar o Worker":** confira o erro do Wrangler no
   log (ex.: binding D1 com outro `database_id`, `wrangler.jsonc`
   inválido). Nada é publicado se o `wrangler deploy` falhar — o
   Worker live continua na versão anterior.
4. **Falha em "Verificar saúde":** o deploy subiu, mas
   `/api/health` não respondeu `{"ok":true}` em 30 s. Confira o
   Worker em Workers & Pages → central-do-casal-api → Logs, e rode
   `curl https://central-do-casal-api.leoonardomudrek.workers.dev/api/health`.
5. **Republicar manualmente** (sem esperar o próximo push): aba
   Actions → "Deploy do Worker (Cloudflare)" → Run workflow. Ou, no
   terminal do Leonardo: `cd worker && npm run db:migrate && npm
   run deploy`.
6. Depois de um deploy, os testes de contrato B5/B6 em
   `app/test/contract/worker.test.mjs` devem estar habilitados e passar
   (habilitados em 06/12/2026, após o deploy do Worker novo).

## Deploy concluído (06/12/2026)

A migração 0002 foi aplicada no D1 remoto e o Worker novo foi publicado
via API (`cf.py deploy`) em 06/12/2026 — deployment `e84031cc`. Verificado
ao vivo: `/api/health` ok, 401 sem token, join num 2º aparelho com a
mesma pessoa **não** invalida o token do 1º (B5), merge por campo
funciona (B6), e a suíte completa está verde com 0 skips (79 unit + 14
contrato live + 11 BDD).

O que era "pendente de deploy" (evolução testes-ci-cd, 04/12/2026):

- **B5** — vários tokens por pessoa: migração
  `migrations/0002_multi_token_per_person.sql` (remove o
  `UNIQUE(couple_id, person)`) + join com `INSERT` simples em
  `src/index.ts`.
- **B6** — merge por campo no `mergeStates` (`src/index.ts`, espelho de
  `src/app/core/cloud/sync-logic.ts`): `wantedBy` por pessoa via
  `wantedAt` e notas por pessoa.
- **B8** — `writeState` ordenado (tombstones/deletes primeiro). Cada
  `db.batch()` é atômico segundo a doc oficial da Cloudflare (falha num
  statement aborta/rollback a sequência inteira); entre lotes de 50 não
  há atomicidade, e a ordem nova faz uma falha parcial só perder edições
  (o front tenta de novo), nunca ressuscitar itens apagados.

## Desenvolvimento local
```bash
npm run dev          # wrangler dev (D1 local com --local no migrate)
npm run typecheck    # tsc --noEmit
```

## Limites do plano grátis (verificados 04/12/2026)
Workers 100.000 req/dia; D1 5M linhas lidas/dia, 100.000 escritas/dia,
500 MB por banco. O app com 2 usuários e polling de 15 s usa ~2 mil
req/dia — ~2% do limite.
