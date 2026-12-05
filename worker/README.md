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

## Pendente de deploy (evolução testes-ci-cd, 04/12/2026)

Código pronto no repo, **ainda não implantado** no Worker live (o deploy
exige o dashboard/wrangler do Leonardo — nenhum token foi usado aqui):

- **B5** — vários tokens por pessoa: migração
  `migrations/0002_multi_token_per_person.sql` (remove o
  `UNIQUE(couple_id, person)`) + join com `INSERT` simples em
  `src/index.ts`. Até o deploy, entrar com a mesma pessoa num 2º
  aparelho invalida o token do 1º; o front já detecta o 401 e pede
  re-entrada.
- **B6** — merge por campo no `mergeStates` (`src/index.ts`, espelho de
  `src/app/core/cloud/sync-logic.ts`): `wantedBy` por pessoa via
  `wantedAt` e notas por pessoa. Até o deploy, o Worker live ainda faz
  last-write-wins do item inteiro.
- **B8** — `writeState` ordenado (tombstones/deletes primeiro). Cada
  `db.batch()` é atômico segundo a doc oficial da Cloudflare (falha num
  statement aborta/rollback a sequência inteira); entre lotes de 50 não
  há atomicidade, e a ordem nova faz uma falha parcial só perder edições
  (o front tenta de novo), nunca ressuscitar itens apagados.

Para implantar: `npm run db:migrate` (aplica a 0002 no D1 remoto) e
`npm run deploy`. Depois, os dois testes de contrato marcados como
`test.skip` ("pendente de deploy") em
`app/test/contract/worker.test.mjs` devem ser habilitados e passar.

## Desenvolvimento local
```bash
npm run dev          # wrangler dev (D1 local com --local no migrate)
npm run typecheck    # tsc --noEmit
```

## Limites do plano grátis (verificados 04/12/2026)
Workers 100.000 req/dia; D1 5M linhas lidas/dia, 100.000 escritas/dia,
500 MB por banco. O app com 2 usuários e polling de 15 s usa ~2 mil
req/dia — ~2% do limite.
