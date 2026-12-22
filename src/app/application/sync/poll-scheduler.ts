/**
 * Polling adaptativo do sync (fase performance/quota): módulo puro,
 * sem Angular/DOM — o SyncService só liga visibility/focus/online.
 *
 * Regras:
 * - Aba visível e mudança recente: pull a cada 15 s (propagação
 *   rápida entre os dois aparelhos quando algo está acontecendo).
 * - Pull sem mudança (304): backoff 15 → 30 → 60 s (teto). É o
 *   estado parado que estourava a quota do D1 com pull completo a
 *   cada 15 s para sempre.
 * - Pull com mudança ou atividade local: volta a 15 s.
 * - Background (aba oculta): pausa e cancela o timer — nenhum pull.
 * - Voltar à aba / foco / online: pull imediato e intervalo resetado
 *   (quem chama decide o gatilho; aqui só coalesce).
 * - Nunca dois pulls sobrepostos: o próximo só agenda quando o
 *   anterior termina; gatilho durante um voo vira um pull só depois
 *   dele, sem fila.
 */

export interface PollTimerLike {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export interface PollSchedulerDeps {
  /** Faz um pull; devolve true se trouxe mudança do servidor. */
  pull: () => Promise<boolean>;
  timer?: PollTimerLike;
}

export const POLL_INTERVALS_MS = [15_000, 30_000, 60_000] as const;

const REAL_TIMER: PollTimerLike = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export class PollScheduler {
  private step = 0;
  private timerId: unknown = null;
  private running = false;
  private visible = true;
  private inFlight = false;
  private queuedTrigger = false;

  constructor(private readonly deps: PollSchedulerDeps) {}

  private get timer(): PollTimerLike {
    return this.deps.timer ?? REAL_TIMER;
  }

  /** Intervalo que será usado no próximo agendamento. */
  get currentIntervalMs(): number {
    return POLL_INTERVALS_MS[Math.min(this.step, POLL_INTERVALS_MS.length - 1)];
  }

  get isRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.step = 0;
    this.schedule();
  }

  stop(): void {
    this.running = false;
    this.queuedTrigger = false;
    this.cancelTimer();
  }

  /** Aba oculta pausa; voltar à aba puxa na hora e reseta o ritmo. */
  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!this.running) return;
    if (!visible) {
      this.cancelTimer();
      return;
    }
    this.triggerNow();
  }

  /** Foco/online/volta: pull imediato, intervalo de volta a 15 s. */
  triggerNow(): void {
    if (!this.running || !this.visible) return;
    this.step = 0;
    this.cancelTimer();
    void this.runPull(true);
  }

  /** Atividade local (edição/push): o outro aparelho pode responder
   * em seguida — volta ao ritmo rápido sem puxar agora. */
  notifyActivity(): void {
    this.step = 0;
    if (!this.running || !this.visible || this.inFlight) return;
    this.cancelTimer();
    this.schedule();
  }

  private cancelTimer(): void {
    if (this.timerId !== null) {
      this.timer.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  private schedule(): void {
    if (!this.running || !this.visible || this.inFlight) return;
    this.cancelTimer();
    this.timerId = this.timer.setTimeout(() => {
      this.timerId = null;
      void this.runPull();
    }, this.currentIntervalMs);
  }

  private async runPull(fromTrigger = false): Promise<void> {
    if (this.inFlight) {
      // Coalescing: vários gatilhos durante um voo = um pull depois.
      this.queuedTrigger = true;
      return;
    }
    this.inFlight = true;
    let changed = false;
    try {
      changed = await this.deps.pull();
    } catch {
      // Erro de pull não acelera nem trava o polling: conta como sem
      // mudança para o backoff (offline não vira martelada de retry;
      // o evento online puxa na hora quando a rede volta).
      changed = false;
    } finally {
      this.inFlight = false;
    }
    if (!this.running) return;
    if (changed || fromTrigger) {
      // Pull de gatilho (volta/foco/online) não conta para o
      // backoff: quem acabou de voltar fica no ritmo rápido mais um
      // ciclo; o backoff só avança em pull agendado sem mudança.
      this.step = 0;
    } else if (this.step < POLL_INTERVALS_MS.length - 1) {
      this.step += 1;
    }
    if (this.queuedTrigger) {
      this.queuedTrigger = false;
      this.step = 0;
      if (this.visible) {
        void this.runPull(true);
        return;
      }
    }
    this.schedule();
  }
}
