# test/unit — testes unitários (node:test)

Onde a frente de testes escreve os testes de comportamento do app.

## Como escrever

- Arquivos `*.test.mjs` (ou `*.test.js`) nesta pasta; o `node --test`
  os descobre sozinho. Roda com `npm run test:unit` ou `npm test`.
- Node puro, sem navegador e sem Karma/Chrome (não há Chrome nesta VM).
- A lógica pura do app vive em TypeScript (`src/app/core/logic.ts`,
  `src/app/core/models.ts`, `src/app/core/cloud/*.ts`). Para testá-la
  aqui, `npm run test:unit` compila antes com `npx tsc -p
  tsconfig.tests.json` para a pasta temporária `out-tsc/tests/` (já
  ignorada no `.gitignore`) e os testes importam o JS gerado — ex.:
  `import { mergeSyncStates } from '../../out-tsc/tests/cloud/sync-logic.js'`.
  Não duplique a regra de negócio no teste: o teste importa a
  implementação real.
- Use `node:test` + `node:assert/strict`. Nada de dependência externa.

## O que já existe

- `smoke.test.mjs` — placeholder que prova que o harness roda.
  Pode ser removido quando os testes reais entrarem.
