/**
 * Estado puro do guia de primeiro acesso (fase UX/CX).
 *
 * O guia é uma preferência deste aparelho, não um dado do casal: ele
 * nunca entra no sync, nunca apaga dados e nunca interrompe quem já
 * tem uma central. `reviewing` representa o pedido explícito de rever
 * o guia pelo rodapé.
 */
export type GuideState = 'not-started' | 'dismissed' | 'completed';

export interface GuideVisibilityInput {
  hasSession: boolean;
  state: GuideState;
  reviewing: boolean;
}

export function parseGuideState(raw: string | null): GuideState {
  return raw === 'dismissed' || raw === 'completed' ? raw : 'not-started';
}

export function shouldShowGuide({ hasSession, state, reviewing }: GuideVisibilityInput): boolean {
  if (reviewing) return true;
  return !hasSession && state === 'not-started';
}

export function guideStateAfterSkip(): GuideState {
  return 'dismissed';
}

export function guideStateAfterConnect(): GuideState {
  return 'completed';
}
