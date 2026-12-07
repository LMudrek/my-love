# RELEASING.md — Central do Casal

Como lançar, republicar de emergência e reverter. O fluxo completo
está na spec `.specs/features/git-flow-releasing/spec.md` (26 REQs);
este arquivo é o passo a passo para quem vai lançar.

## O fluxo em 5 linhas

1. Criar `feature/<slug>` a partir da `main` atualizada.
2. Commitar (`<tipo>: <assunto>`) e dar push — o CI roda e o PR para
   a `main` **abre sozinho**.
3. Com o CI verde, mergear o PR.
4. O push na `main` deploya o front (Pages, automático) e o Worker
   (`deploy.yml`, automático).
5. Conferir os dois deploys na aba Actions e no site.

```
feature/<slug> ──push──▶ feature-pr.yml: CI (build+tipos+testes)
                              │  + abre o PR p/ main (se não existir)
                              ▼
PR para a main ──▶ checks verdes (portão da main protegida) ──▶ merge
                                                              │ push na main
                                                              ├─▶ Pages: deploy automático do front
                                                              └─▶ deploy.yml: migrações D1 + wrangler deploy + health
hotfix/<slug> ──▶ mesmo caminho da feature, com prioridade
```

## Branches

| Branch | Para quê | Deploya? |
| ------ | -------- | -------- |
| `main` | Produção. Só recebe por merge de PR | Sim — front (Pages) + Worker (`deploy.yml`) |
| `feature/<slug>` | Uma evolução por branch (`feature/e2e-playwright`, `feature/hexagonal-fase-1`...) | Não — só CI + PR automático |
| `hotfix/<slug>` | Correção urgente em produção, a partir da `main` | Não — mesmo CI e mesmo caminho de merge, sem atalho |

Não existem `develop`, `release/*` nem tags: cada merge na `main` é
uma release e o histórico de commits é o registro.

## Convenção de commits

`<tipo>: <assunto>` — um tipo de mudança por commit. Tipos:
`feat`, `fix`, `sec`, `test`, `ci`, `docs`, `chore`, `refactor`,
`revert`.

## Ciclo de uma feature, passo a passo

1. `git checkout main && git pull` — partir da `main` atualizada.
2. `git checkout -b feature/<slug>`.
3. Fazer o trabalho em commits pequenos, um tipo de mudança por
   commit, com a suíte verde local (`npm test` + `npm run build`).
4. `git push -u origin feature/<slug>` — o `feature-pr.yml` roda o
   CI na branch e **abre o PR para a `main` sozinho**. Se já existir
   um PR aberto daquela branch, nenhum PR novo é aberto (o push só
   atualiza o PR existente).
5. Acompanhar o CI no PR. Se ficar vermelho, corrigir na mesma
   branch e dar push de novo — o PR atualiza sozinho.
6. Com o CI verde, mergear o PR (botão Merge pull request). Não
   precisa de aprovação de outra pessoa: só há 1 mantenedor; o
   portão é o check verde.
7. **Verificação explícita pós-merge (não pular):** abrir a aba
   Actions do repo e confirmar que o `deploy.yml` disparou no push
   de merge. Se não disparou, ver "Republicar de emergência"
   abaixo — nunca "esperar e ver".

## Checklist pré-deploy (antes do merge)

- [ ] CI verde no PR (build + tipos + suíte completa).
- [ ] Se a mudança mexe em regra de sync, `npm test` local rodado.
- [ ] Se há migração D1 nova, ela está no PR junto com o Worker
      (migração e deploy vão no mesmo job — nunca separar).
- [ ] Se há mudança de variável de ambiente ou segredo, o segredo
      já existe no repo (Settings → Secrets and variables → Actions)
      antes do merge.
- [ ] Nada de `npm ci` em nenhum arquivo novo (sem lockfile no repo
      desde 06/12/2026 — é `npm install`).

## O que cada workflow faz

| Workflow | Arquivo | Quando roda | O que faz |
| -------- | ------- | ----------- | --------- |
| CI — feature para PR | `.github/workflows/feature-pr.yml` | Push em `feature/**` e `hotfix/**`; PR para a `main` | Build + tipos + suíte; abre o PR para a `main` sozinho (com dedup) |
| Deploy — Cloudflare | `.github/workflows/deploy.yml` | Push na `main`; manual (`workflow_dispatch`) | Migrações D1 + `wrangler deploy` + health check `{"ok":true}` |

Segredos (repo → Settings → Secrets and variables → Actions):
`CLOUDFLARE_API_TOKEN` (Workers Scripts Edit + D1 Edit) e
`CLOUDFLARE_ACCOUNT_ID` (opcional — o id já está fixo no workflow).
O front deploya pelo Cloudflare Pages, projeto `my-love`, a cada
push na `main` (build command `npm install && npm run build`).

## Verificação pós-merge (obrigatória)

Depois de cada merge na `main`:

1. Aba Actions → "Deploy — Cloudflare": confirmar que o run
   disparou no push de merge e ficou verde (migrações + deploy +
   health check).
2. Aba Actions → "CI — feature para PR": o run da branch já estava
   verde antes do merge (é o portão).
3. Abrir https://my-love-4kk.pages.dev e conferir que o site abre
   com a mudança.
4. `curl https://central-do-casal-api.leoonardomudrek.workers.dev/api/health`
   deve devolver `{"ok":true}`.

**Se o `deploy.yml` não disparou no push de merge:** disparar
manualmente (`workflow_dispatch` no "Deploy — Cloudflare", na ref
do merge) e registrar o ocorrido na spec de git-flow. O gatilho
antigo por conclusão do workflow de testes saiu do desenho
(AD-021) — não é a resposta.

## Republicar de emergência (sem novo código)

Aba Actions → "Deploy — Cloudflare" → Run workflow → escolher a
branch `main` (ou a ref validada) → Run workflow. **Atenção: o
disparo manual NÃO roda os testes** — use só quando o run de testes
da mesma revisão já passou, ou para republicar de emergência. Quem
dispara assume a responsabilidade de conferir o health check no
final do run.

## Rollback

### Worker

- **Caminho normal:** aba Actions → "Deploy — Cloudflare" → Run
  workflow → escolher a ref da revisão anterior (o commit que estava
  no ar antes) → Run workflow. Isso reaplica as migrações daquela
  ref e republica o Worker daquela revisão.
- **Alternativa:** `npx wrangler rollback` no diretório `worker/`
  (volta para a versão anterior publicada).
- **Atenção — migrações D1 não voltam.** Não existe "desfazer
  migração": se o problema está no banco, a correção é uma **nova
  migração** (forward-fix), nunca editar ou apagar a migração
  aplicada.

### Front (Pages)

Dashboard Cloudflare → Workers & Pages → projeto `my-love` →
Deployments → escolher o deployment anterior → "Rollback to this
deployment" (ou "Retry deployment" no deployment que falhou).

## CI vermelho na `main`

Só é possível via bypass de admin (a proteção barra merge com
check vermelho). Se acontecer:

1. Não mergear nada novo.
2. Corrigir por `hotfix/<slug>` (mesmo caminho: branch → CI →
   PR → merge) ou reverter o commit que quebrou
   (`git revert <sha>`, numa branch de hotfix).
3. Acompanhar o `deploy.yml` do hotfix até o health check verde.

## Bypass de admin (emergência)

A proteção da `main` está com "Do not allow bypassing" **desligado**:
o dono do repo pode passar por cima da proteção numa emergência.
Bypass é exceção, nunca o caminho normal — quem usar assume a
responsabilidade de conferir os dois deploys (o `deploy.yml` e o
Pages) e de registrar o motivo. Um push direto na `main` via bypass
dispara o `deploy.yml` sem o portão do CI verde.

## Pendências conhecidas (06/12/2026)

- **Build command do Pages (GF-T8, ação do Leonardo):** trocar no
  dashboard Cloudflare (Workers & Pages → projeto `my-love` →
  Settings → Builds & deployments → Build command) de
  `npm ci && npm run build` para `npm install && npm run build`.
  Sem isso, o primeiro push na `main` depois da remoção dos
  lockfiles quebra o deploy do front (`npm ci` falha sem lockfile).
- **Check exigido na regra de proteção:** após o rename de
  `test.yml` para `feature-pr.yml`, confirmar na regra (Settings →
  Branches → main) que o check exigido segue sendo
  "Build, tipos e testes (Node 24)" (o nome do job foi mantido
  idêntico de propósito).
- **Site antigo:** `lmudrek.github.io/my-love/` continua no ar e
  não sincroniza mais (fora da allowlist CORS desde o deploy de
  segurança) — desativar em Settings → Pages do repo.
