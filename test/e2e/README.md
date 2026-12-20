# Testes E2E — Central do Casal

Testes funcionais e de interface (Playwright) do app. Eles provam a UI real
no navegador: busca, cadastro manual, marcação, central/sync entre dois
contextos, erros de join, export/import, e acessibilidade (WCAG 2.1 AA).

## CI-only (decisão do Leonardo, AD-011)

**Os testes E2E rodam só no GitHub Actions.** `npm run test:e2e` localmente
falha com uma mensagem clara e **não baixa nenhum navegador** (o download do
Chromium nesta VM falhou e não será retentado). Nenhum script do projeto baixa
um navegador sozinho.

Para rodar localmente numa máquina com Chromium instalado:

```bash
npm install
npm run build
npx playwright install chromium   # só fora desta VM
npm run test:e2e
```

O guard `test/e2e/check-browser.mjs` verifica se o Chromium existe antes de
rodar; sem ele, o comando falha com a mensagem de CI-only.

## Como roda no CI

Job separado **`e2e`** no `.github/workflows/feature-pr.yml` (AD-014 — não é
passo do job `ci`): checkout, Node 24, `npm install`, build de produção,
tipos (`tsconfig.app.json` + `npm run test:compile` + `worker/tsconfig.json`),
`npx playwright install --with-deps chromium`, health check do Worker live
(`GET /api/health`), `npm run test:e2e`. Em falha, sobe os artefatos
`test-results/` e `playwright-report/` (retenção 7 dias).

> A proteção da main (regra 87462958) precisa exigir também o check
> **"Testes E2E (Playwright)"** — sem isso, um E2E vermelho não barra o merge.

## Estrutura

| Arquivo | O quê |
| ------- | ----- |
| `playwright.config.ts` (raiz de `app/`) | `testDir ./test/e2e`, 1 worker (serial), headless, baseURL `http://localhost:4200` (origem liberada no CORS do Worker), `webServer` = `test/e2e/serve.mjs` (build de produção na porta 4200), trace/screenshot só em falha |
| `check-browser.mjs` | Guard CI-only (AD-011) |
| `serve.mjs` | Servidor estático embutido (Node puro), serve `dist/` |
| `helpers/mocks.ts` | TVMaze mockada (fixture) e bloqueio (AD-005) |
| `helpers/state.ts` | Seed de `localStorage` antes da página carregar (`seedState`, `seedSession`, `makeTitle`, `makeRole`) |
| `helpers/central.ts` | `createCentral`, `joinCentral`, `twoContexts`, `syncNow`, `syncBoth` |
| `helpers/dialogs.ts` | `acceptNextDialog` / `dismissNextDialog` — o listener tem que ser registrado ANTES do clique (AD-013) |
| `helpers/lists.ts` | `listGroup` (seção por `<h3>`) e `cardIn` (card por título) |
| `helpers/contrast.ts` | Razão de contraste WCAG a partir de cores computadas |
| `fixtures/` | `import-valid.json` e `import-invalid.json` para o import |
| `*.spec.ts` | Os cenários (38 testes; os 28 da spec + smoke + extras) |

## Convenções

- **Seletores por papel/rótulo** (`getByRole`/`getByLabel`), nunca por classe
  CSS (AD-008). Exceção: os grupos de lista (`section.list-group` + `<h3>`)
  e os cards (`article.card`), que não têm papel distintivo.
- **TVMaze mockada por padrão** (fixture em `helpers/mocks.ts`); exatamente
  **1 cenário usa a TVMaze real** (`titles-search.spec.ts`, "Busca real na
  TVMaze traz resultados"). Se a TVMaze estiver fora do ar no CI, esse
  cenário falha por motivo externo — não é bug do app.
- **Backend é o Worker live** (`environment.workerUrl`), com central
  descartável por teste (AD-006). Não há staging.
- **Sync entre contextos** via botão "Sincronizar agora" (determinístico,
  AD-007); só 1 cenário espera o polling de 15 s.
- **Serial, 1 worker, contexto novo por teste** (AD-012).
- **Códigos de convite têm 8 caracteres** (desde a fase de segurança);
  cenários leem o código da tela (`createCentral` devolve o código).

## Orçamento de rate limit (Worker live, por IP)

A suíte inteira usa ~13 creates + ~22 joins por run (o cenário do 429 faz
11 tentativas com o mesmo código aleatório). Budget do IP: 50 creates/hora e
30 joins/10 min — dentro do limite, com margem (os 22 joins cabem numa
janela de 10 min; se o run passar de 10 min, os primeiros saem da janela).
É por isso que o E2E roda num job separado do `ci` (AD-014): a suíte de
contrato já consome o budget do IP dela.

## Falhas conhecidas e documentadas

- **Contraste do dourado (`a11y-contrast.spec.ts`)** — o dourado #A9852F
  sobre creme/branco fica em ~3,06:1 (texto normal precisa de 4,5:1) e o
  texto do rodapé (12 px, opacidade 0,7) em ~2,8:1. O teste usa
  `test.fail()` com os valores medidos: a suíte fica verde e o achado fica
  registrado como bug. **A correção de cor é decisão do Leonardo, não do
  teste** (T17).
- **F1 (resolvido)** — limpar "onde assistir" não propagava; corrigido
  gravando `''` em vez de `undefined` (AD-016). O cenário E2E e o teste de
  contrato reescrito provam a correção.

## Bugs achados pelos testes (e corrigidos no mesmo ciclo TDD)

1. **Itens sem marcação sumiam da tela** (AD-015) — título/rolê
   recém-adicionado não caía em nenhum grupo e não podia ser marcado. Fix:
   grupo "Ainda sem marcação" (primeiro da lista), com teste unitário.
2. **Erro da TVMaze virava "Nada encontrado"** (AD-017, REQ-13) — os dois
   `catchError(() => of([]))` engoliam o erro; removidos, e a UI mostra o
   `role="alert"`.
3. **F1** — limpar "onde assistir" não propagava (AD-016).
4. **Emissão do `test:compile`** (AD-018) — incluir o E2E no
   `tsconfig.tests.json` quebrou a emissão plana que os testes unitários
   importam; separado em `tsconfig.e2e.json`.

## Depurar

```bash
npx playwright test --list            # lista os testes sem rodar
npx playwright test a11y.spec.ts      # só um arquivo
npx playwright test --headed          # com navegador visível (só local)
npx playwright test --debug           # passo a passo
npx playwright show-report            # relatório HTML do último run
```

Em falha no CI, baixe o artefato `e2e-failure-artifacts` do run: traz
`test-results/` (traces, screenshots) e `playwright-report/`.

## O que o E2E NÃO prova

Dois contextos no mesmo runner simulam o 2º aparelho (storage isolado,
sessões separadas), mas não provam 2 aparelhos físicos reais — rede móvel,
troca de app, aba em segundo plano no celular. O teste ao vivo com a Júlia
continua sendo o fechamento (fora desta evolução).
