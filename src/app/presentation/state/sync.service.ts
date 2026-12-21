import { effect, inject, Injectable, signal } from '@angular/core';
import {
  CoupleDeps,
  createCouple as createCoupleUseCase,
  joinCouple as joinCoupleUseCase,
  leaveCouple as leaveCoupleUseCase,
  regenerateCode as regenerateCodeUseCase,
} from '@application/couple/couple-use-cases';
import { SyncEngine } from '@application/sync/sync-engine';
import { PersonId } from '@domain/catalog/person';
import {
  CreateMcpTokenInput,
  CreatedMcpToken,
  McpTokenInfo,
} from '@domain/ports/couple.port';
import { JoinSession } from '@domain/sync/join-flow';
import { SyncMode, SyncStatus } from '@domain/sync/sync-decision';
import { environment } from '../../../environments/environment';
import { COUPLE_PORT, SESSION_STORE, SYNC_PORT } from './ports.tokens';
import { StoreService } from './store.service';

const POLL_MS = 15_000;

export type { SyncMode, SyncStatus };

type CoupleSession = JoinSession;

/**
 * Sincronização com a nuvem (Cloudflare Worker + D1).
 * Sem `workerUrl` configurado, o serviço fica inerte e o app é o MVP 1
 * puro (só localStorage). Com URL + sessão da central, o cache local
 * continua sendo a fonte de verdade imediata e a nuvem é o espelho
 * compartilhado: push com debounce após cada mudança + pull a cada 15 s
 * com a aba visível. Offline, as mudanças ficam no cache e o push é
 * tentado de novo quando a rede volta (flag pendingSync).
 *
 * A máquina de estados do sync (quando dar push, dedup, eco do effect)
 * vive no caso de uso sync-now (`application/sync/sync-engine.ts`) e as
 * intenções da central nos casos de uso de `application/couple/` (T15);
 * este serviço é só a casca fina (T14) que liga motor, portas e sinais.
 */
@Injectable({ providedIn: 'root' })
export class SyncService {
  private readonly store = inject(StoreService);

  // Portas injetadas por token (T21): sessão local e HTTP do Worker
  // atrás de contrato; o adaptador é escolhido no app.config.ts.
  private readonly sessionStore = inject(SESSION_STORE);
  private readonly syncPort = inject(SYNC_PORT);
  private readonly couplePort = inject(COUPLE_PORT);

  readonly enabled = environment.workerUrl.trim().length > 0;
  readonly mode = signal<SyncMode>('local');
  readonly status = signal<SyncStatus>('idle');
  readonly session = signal<CoupleSession | null>(this.sessionStore.load());
  readonly lastSyncAt = signal<number | null>(null);
  /** Verdadeiro quando o Worker respondeu 401: a sessão expirou (B5) e
   * o usuário precisa entrar de novo com o código. */
  readonly sessionExpired = signal(false);

  private pollTimer: ReturnType<typeof setInterval> | null = null;

  /** O motor puro decide push/pull; aqui só ligamos store, portas e sinais. */
  private readonly engine = new SyncEngine({
    getState: () => this.store.exportState(),
    applyState: (state) => this.store.replaceAll(state),
    transport: {
      get: () => this.syncPort.pull(),
      put: (state) => this.syncPort.push(state),
    },
    onSessionInvalid: () => this.handleSessionInvalid(),
    onStatus: (status) => this.status.set(status),
    onSyncAt: (at) => this.lastSyncAt.set(at),
    isOnline: () => navigator.onLine,
  });

  constructor() {
    // Toda mudança local (após o carregamento inicial) agenda um push.
    // O motor ignora o eco: a troca de estado vinda do próprio sync
    // (replaceAll após pull/push) não é mudança local (H1).
    let firstRun = true;
    effect(() => {
      this.store.syncState();
      if (firstRun) {
        firstRun = false;
        return;
      }
      this.engine.notifyLocalChange();
    });
    if (!this.enabled) return;
    if (this.session()) {
      this.mode.set('cloud');
      this.startPolling();
      void this.pullThenPush();
    }
    window.addEventListener('online', () => {
      if (this.mode() === 'cloud') void this.pullThenPush();
    });
    window.addEventListener('offline', () => this.status.set('offline'));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.mode() === 'cloud') void this.pull();
    });
  }

  /** Chamado pelo StoreService (via App) quando o estado local muda. */
  notifyLocalChange(): void {
    if (this.mode() !== 'cloud') return;
    this.engine.notifyLocalChange();
  }

  /** Ganchos de apresentação para os casos de uso da central (T15). */
  private readonly coupleDeps: CoupleDeps = {
    couplePort: this.couplePort,
    engine: this.engine,
    saveSession: (session) => {
      if (session) {
        this.saveSession(session);
      } else {
        this.sessionStore.clear();
        this.session.set(null);
      }
    },
    onEnterCloud: () => {
      this.sessionExpired.set(false);
      this.mode.set('cloud');
      this.startPolling();
    },
    onLeaveCloud: () => {
      this.stopPolling();
      this.mode.set('local');
      this.status.set('idle');
    },
  };

  async createCouple(person: PersonId): Promise<string> {
    return createCoupleUseCase(this.coupleDeps, person);
  }

  /** Gera um novo código de convite (T23/REQ-SEC-07): o anterior deixa
   * de valer. Atualiza a sessão local para a tela mostrar o código novo. */
  async regenerateCode(): Promise<string> {
    return regenerateCodeUseCase(this.coupleDeps, this.session());
  }

  /** Gestão de tokens MCP de agente (só com sessão de membro). */
  listMcpTokens(): Promise<McpTokenInfo[]> {
    return this.couplePort.listMcpTokens();
  }

  createMcpToken(input: CreateMcpTokenInput): Promise<CreatedMcpToken> {
    return this.couplePort.createMcpToken(input);
  }

  revokeMcpToken(id: string): Promise<void> {
    return this.couplePort.revokeMcpToken(id);
  }

  async joinCouple(code: string, person: PersonId): Promise<void> {
    return joinCoupleUseCase(this.coupleDeps, code, person);
  }

  leaveCouple(): void {
    leaveCoupleUseCase(this.coupleDeps);
  }

  async pullThenPush(): Promise<void> {
    if (this.mode() !== 'cloud') return;
    await this.engine.pullThenPush();
  }

  async pull(): Promise<void> {
    if (this.mode() !== 'cloud') return;
    await this.engine.pull();
  }

  async push(): Promise<void> {
    if (this.mode() !== 'cloud') return;
    await this.engine.push();
  }

  private saveSession(session: CoupleSession): void {
    this.sessionStore.save(session);
    this.session.set(session);
  }

  /**
   * 401 do Worker (B5): o token não vale mais — outra entrada com a
   * mesma person num 2º aparelho (até o deploy da migração 0002) ou
   * sessão revogada. Derruba a sessão local e avisa a UI para pedir
   * re-entrada; os dados locais ficam no aparelho.
   */
  private handleSessionInvalid(): void {
    this.stopPolling();
    this.sessionStore.clear();
    this.session.set(null);
    this.mode.set('local');
    this.status.set('error');
    this.sessionExpired.set(true);
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollTimer = setInterval(() => {
      if (!document.hidden) void this.pull();
    }, POLL_MS);
  }

  private stopPolling(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

}
