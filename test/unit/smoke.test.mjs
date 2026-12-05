// Placeholder do harness de testes unitários (node:test).
// Os testes de comportamento entram aqui depois (outra frente).
// Não usa Karma/Chrome: roda com Node puro.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

describe('smoke do harness unitário', () => {
  it('o harness unitário executa', () => {
    assert.equal(1 + 1, 2);
  });

  it('Node tem fetch global (necessário p/ os testes de contrato)', () => {
    assert.equal(typeof fetch, 'function');
  });
});
