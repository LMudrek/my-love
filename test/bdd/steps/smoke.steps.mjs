// Passos do cenário de smoke do harness BDD.
// Os passos dos cenários de comportamento entram aqui depois (outra frente),
// um arquivo por área (ex.: titles.steps.mjs, roles.steps.mjs, sync.steps.mjs).
// Cada definição: { match: /regex/, fn: async (ctx, ...grupos) => {...} }.
import assert from 'node:assert/strict';

export const steps = [
  {
    match: /^que o harness BDD está pronto$/,
    fn: (ctx) => {
      ctx.pronto = true;
    },
  },
  {
    match: /^eu rodo o cenário de smoke$/,
    fn: (ctx) => {
      assert.equal(ctx.pronto, true, 'o harness deveria estar pronto');
      ctx.rodou = true;
    },
  },
  {
    match: /^o cenário passa$/,
    fn: (ctx) => {
      assert.equal(ctx.rodou, true, 'o cenário deveria ter rodado');
    },
  },
];
