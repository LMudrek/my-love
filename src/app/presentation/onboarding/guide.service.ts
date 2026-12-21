import { Injectable, signal } from '@angular/core';
import {
  GuideState,
  guideStateAfterConnect,
  guideStateAfterSkip,
  parseGuideState,
  shouldShowGuide,
} from '@application/onboarding/onboarding-state';

const GUIDE_KEY = 'central-do-casal-guide-v1';

/**
 * Preferência local do guia. Não é dado do casal e não entra no sync:
 * cada aparelho decide se quer ver a orientação de novo.
 */
@Injectable({ providedIn: 'root' })
export class GuideService {
  private readonly state = signal<GuideState>(this.load());
  readonly reviewing = signal(false);

  shouldShow(hasSession: boolean): boolean {
    return shouldShowGuide({
      hasSession,
      state: this.state(),
      reviewing: this.reviewing(),
    });
  }

  skip(): void {
    this.save(guideStateAfterSkip());
    this.reviewing.set(false);
  }

  complete(): void {
    this.save(guideStateAfterConnect());
    this.reviewing.set(false);
  }

  review(): void {
    this.reviewing.set(true);
  }

  closeReview(): void {
    this.reviewing.set(false);
    if (this.state() === 'not-started') this.save(guideStateAfterSkip());
  }

  private load(): GuideState {
    try {
      return parseGuideState(localStorage.getItem(GUIDE_KEY));
    } catch {
      return 'not-started';
    }
  }

  private save(state: GuideState): void {
    this.state.set(state);
    try {
      localStorage.setItem(GUIDE_KEY, state);
    } catch {
      // Sem storage, o guia só não lembra a escolha neste aparelho.
    }
  }
}
