// Decisão pura "devo fazer push agora?" (REQ-11, H4).
// O serviço passa a chamar shouldPush em vez de repetir a condição inline.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { shouldPush } from '../../out-tsc/tests/domain/sync/sync-decision.js';

const A = JSON.stringify({ titles: [{ id: 'a' }], roles: [], deleted: [] });
const B = JSON.stringify({ titles: [{ id: 'a' }, { id: 'b' }], roles: [], deleted: [] });

describe('shouldPush', () => {
  it('JSON igual ao último enviado e sem pendência → sem push', () => {
    assert.equal(shouldPush(A, A, false), false);
  });
  it('JSON diferente do último enviado → push', () => {
    assert.equal(shouldPush(A, B, false), true);
  });
  it('JSON igual mas com push pendente → push (nada pode ser descartado)', () => {
    assert.equal(shouldPush(A, A, true), true);
  });
  it('nunca enviou (lastPushed vazio) → push', () => {
    assert.equal(shouldPush('', A, false), true);
  });
  it('mudança local após replaceAll (pull) → push: o estado atual difere do último enviado', () => {
    // Após o pull, o último enviado continua sendo A; a marcação local
    // gera B — a comparação com lastPushedJson não pode dizer "já enviado".
    assert.equal(shouldPush(A, B, false), true);
  });
});
