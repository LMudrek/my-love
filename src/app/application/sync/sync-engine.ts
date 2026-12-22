import { PullResult, PushResult } from '../../domain/ports/sync.port';
import { getHttpStatus } from '../../domain/sync/join-flow';
import { mergeSyncStates, SyncState } from '../../domain/sync/merge';
import { shouldPush } from '../../domain/sync/sync-decision';

/**
 * Caso de uso sync-now (T15): motor de sync puro (sem Angular, sem
 * fetch) — a máquina de estados que decide quando fazer pull/push. O
 * SyncService é só a casca fina que liga este motor ao estado, às
 * portas e aos sinais do Angular; toda decisão testável vive aqui,
 * rodando com node:test + timers falsos.
 *
 * Regras (H1/H4/B5/B7):
 * - Um push só acontece quando há algo novo: o estado atual difere do
 *   último enviado OU há push pendente (H1: a pendência NUNCA é setada
 *   antes do teste de dedup — era isso que alimentava o loop).
 * - A aplicação de um estado vindo do sync (pull/push) não conta como
 *   mudança local: o `effect()` do serviço dispara `notifyLocalChange()`
 *   para qualquer troca de estado, inclusive a do próprio sync; o motor
 *   reconhece o eco pelo JSON aplicado e ignora (H1).
 * - Notificação durante um voo não é descartada: fica pendente (H4) e,
 *   no retorno do push, o estado local atual é mesclado ao retorno
 *   antes de aplicar — edição em voo nunca é sobrescrita pelo
 *   replaceAll, e a pendência só é limpa se nada mudou desde o export.
 * - 401 do transporte → sessão inválida (B5, front): o motor avisa via
 *   `onSessionInvalid` e o serviço derruba a sessão local.
 * - `reset()` ao sair da central (B7): o dedup da central antiga não
 *   pode suprimir o push na central nova.
 */

export type EngineStatus = 'idle' | 'syncing' | 'offline' | 'error';

export interface SyncTransport {
  /** Pull condicional: manda a versão que o cliente já tem (null =
   * não sabe) e recebe estado novo ou "unchanged" (304). */
  get(version: number | null): Promise<PullResult>;
  put(state: SyncState): Promise<PushResult>;
}

export interface TimerLike {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export interface SyncEngineDeps {
  getState: () => SyncState;
  applyState: (state: SyncState) => void;
  transport: SyncTransport;
  onSessionInvalid?: () => void;
  onStatus?: (status: EngineStatus) => void;
  onSyncAt?: (at: number) => void;
  isOnline?: () => boolean;
  now?: () => number;
  timer?: TimerLike;
  pushDebounceMs?: number;
}

const DEFAULT_DEBOUNCE_MS = 1000;
const REAL_TIMER: TimerLike = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export class SyncEngine {
  status: EngineStatus = 'idle';
  lastSyncAt: number | null = null;
  /** Último erro de pull/push (null quando o último sync deu certo). */
  lastError: unknown = null;
  /** O último pull trouxe mudança do servidor? (304 = false.) É o
   * sinal do polling adaptativo para acelerar/frear o ritmo. */
  lastPullChanged = false;
  /** Versão de sync da central que este aparelho já tem (null =
   * desconhecida: primeiro pull ou Worker antigo sem ETag). */
  serverVersion: number | null = null;

  private syncing = false;
  private pushPending = false;
  private lastPushedJson = '';
  /** JSON do último estado aplicado pelo sync — reconhece o eco no effect. */
  private appliedJson: string | null = null;
  private pushTimer: unknown = null;
  private destroyed = false;

  constructor(private readonly deps: SyncEngineDeps) {}

  private get nowFn(): () => number {
    return this.deps.now ?? Date.now;
  }
  private get timer(): TimerLike {
    return this.deps.timer ?? REAL_TIMER;
  }
  private get online(): () => boolean {
    return (
      this.deps.isOnline ??
      (() => typeof navigator === 'undefined' || navigator.onLine !== false)
    );
  }
  private get debounceMs(): number {
    return this.deps.pushDebounceMs ?? DEFAULT_DEBOUNCE_MS;
  }

  private setStatus(status: EngineStatus): void {
    this.status = status;
    this.deps.onStatus?.(status);
  }
  private setSyncAt(at: number): void {
    this.lastSyncAt = at;
    this.deps.onSyncAt?.(at);
  }

  /** Chamado quando o estado local muda (effect do serviço, import). */
  notifyLocalChange(): void {
    const json = JSON.stringify(this.deps.getState());
    // H1 — eco do próprio sync: o estado atual é exatamente o que o sync
    // acabou de aplicar; não é mudança local, não agenda push.
    if (json === this.appliedJson) return;
    if (this.syncing) {
      // H4 — não descarta: a mudança fica pendente para depois do voo.
      this.pushPending = true;
      return;
    }
    // H1 — o dedup testa ANTES de setar pushPending: setar antes (como
    // o código antigo fazia) fazia o dedup do push() nunca barrar nada.
    if (!shouldPush(this.lastPushedJson, json, this.pushPending)) return;
    this.pushPending = true;
    this.schedulePush();
  }

  async pullThenPush(): Promise<boolean> {
    const pulled = await this.pull();
    const pushed = await this.push();
    return pulled && pushed;
  }

  /** Devolve false quando o pull falha (o erro fica em lastError). */
  async pull(): Promise<boolean> {
    if (this.syncing) return true;
    this.syncing = true;
    this.setStatus('syncing');
    let ok = true;
    try {
      const result = await this.deps.transport.get(this.serverVersion);
      if (result.kind === 'unchanged') {
        // 304: nada mudou no servidor desde a versão que já temos —
        // não aplica estado, não dispara eco, só confirma o sync.
        // Mudança local pendente continua pendente (push logo abaixo).
        this.serverVersion = result.version;
        this.lastPullChanged = false;
      } else {
        const merged = mergeSyncStates(this.deps.getState(), result.state);
        this.applyMerged(merged);
        this.serverVersion = result.version;
        this.lastPullChanged = true;
      }
      this.lastError = null;
      this.setSyncAt(this.nowFn());
      this.setStatus('idle');
    } catch (err) {
      this.lastError = err;
      if (getHttpStatus(err) === 401) this.deps.onSessionInvalid?.();
      this.setStatus(this.online() ? 'error' : 'offline');
      ok = false;
    } finally {
      this.syncing = false;
    }
    // Havia escrita local pendente (push falhou antes): tenta de novo agora.
    if (this.pushPending) void this.push();
    return ok;
  }

  /** Devolve false quando o push falha (o erro fica em lastError). */
  async push(): Promise<boolean> {
    if (this.syncing) return true;
    const state = this.deps.getState();
    const json = JSON.stringify(state);
    if (!shouldPush(this.lastPushedJson, json, this.pushPending)) return true;
    this.syncing = true;
    this.setStatus('syncing');
    try {
      const pushed = await this.deps.transport.put(state);
      const merged = pushed.state;
      // Versão pós-push: o próximo pull manda esta versão e recebe
      // 304 — o aparelho não repuxa o que ele mesmo escreveu (fase
      // performance/quota). Se o Worker devolveu versão velha por
      // escrita concorrente no meio, o próximo pull vem completo e
      // traz o que faltou (regra anti-corrida do servidor).
      this.serverVersion = pushed.version;
      // H4 — o estado local pode ter mudado DURANTE o voo: compara o
      // estado atual com o exportado ANTES de mesclar (o merge em si
      // normaliza o estado — updatedAt etc. — e não conta como mudança).
      const changedDuringFlight = JSON.stringify(this.deps.getState()) !== json;
      const mergedWithLocal = changedDuringFlight
        ? mergeSyncStates(this.deps.getState(), merged)
        : merged;
      this.applyMerged(mergedWithLocal);
      // Só marca como enviado o que de fato foi enviado: se algo mudou
      // desde o export, o estado aplicado tem novidade que o servidor
      // ainda não tem — agenda outro push em vez de limpar a pendência.
      if (!changedDuringFlight) {
        this.lastPushedJson = json;
        this.pushPending = false;
      } else {
        this.pushPending = true;
        this.schedulePush();
      }
      this.lastError = null;
      this.setSyncAt(this.nowFn());
      this.setStatus('idle');
      return true;
    } catch (err) {
      this.lastError = err;
      if (getHttpStatus(err) === 401) this.deps.onSessionInvalid?.();
      this.pushPending = true;
      this.setStatus(this.online() ? 'error' : 'offline');
      return false;
    } finally {
      this.syncing = false;
    }
  }

  /**
   * Reseta o dedup ao sair (ou trocar) de central (B7): sem isso, o
   * lastPushedJson da central antiga suprimiria o push na central nova
   * quando o estado local fosse idêntico.
   */
  reset(): void {
    this.lastPushedJson = '';
    this.appliedJson = null;
    // Versão é da central antiga: na nova, o primeiro pull é completo.
    this.serverVersion = null;
    this.lastPullChanged = false;
    this.pushPending = false;
    if (this.pushTimer !== null) {
      this.timer.clearTimeout(this.pushTimer);
      this.pushTimer = null;
    }
    this.setStatus('idle');
  }

  destroy(): void {
    this.destroyed = true;
    if (this.pushTimer !== null) {
      this.timer.clearTimeout(this.pushTimer);
      this.pushTimer = null;
    }
  }

  private applyMerged(merged: SyncState): void {
    this.deps.applyState(merged);
    this.appliedJson = JSON.stringify(merged);
  }

  private schedulePush(): void {
    if (this.destroyed) return;
    if (this.pushTimer !== null) this.timer.clearTimeout(this.pushTimer);
    this.pushTimer = this.timer.setTimeout(() => {
      this.pushTimer = null;
      void this.push();
    }, this.debounceMs);
  }
}
