import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  guideStateAfterConnect,
  guideStateAfterSkip,
  parseGuideState,
  shouldShowGuide,
} from '../../out-tsc/tests/application/onboarding/onboarding-state.js';

describe('guia de primeiro acesso', () => {
  it('aparece para quem ainda não tem central e nunca viu o guia', () => {
    assert.equal(
      shouldShowGuide({ hasSession: false, state: 'not-started', reviewing: false }),
      true,
    );
  });

  it('não interrompe quem já tem sessão', () => {
    assert.equal(
      shouldShowGuide({ hasSession: true, state: 'not-started', reviewing: false }),
      false,
    );
  });

  it('pular esconde nas próximas visitas, mas rever mostra de novo', () => {
    assert.equal(guideStateAfterSkip(), 'dismissed');
    assert.equal(
      shouldShowGuide({ hasSession: false, state: 'dismissed', reviewing: false }),
      false,
    );
    assert.equal(
      shouldShowGuide({ hasSession: true, state: 'dismissed', reviewing: true }),
      true,
    );
  });

  it('conectar conclui o guia e valor desconhecido volta ao início', () => {
    assert.equal(guideStateAfterConnect(), 'completed');
    assert.equal(parseGuideState('completed'), 'completed');
    assert.equal(parseGuideState('qualquer-coisa'), 'not-started');
    assert.equal(parseGuideState(null), 'not-started');
  });
});
