import { effect, Injectable, inject, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { PersonId } from '../../domain/catalog/person';
import { normalizeInviteCode } from '../../domain/couple/invite-code';
import { attemptJoin, JoinSession } from '../../domain/sync/join-flow';
import { SyncMode, SyncStatus } from '../../domain/sync/sync-decision';
import { CouplePort } from '../../domain/ports/couple.port';
import { SessionStore } from '../../domain/ports/session-store.port';
import { SyncPort } from '../../domain/ports/sync.port';
import { WorkerCoupleAdapter } from '../../infrastructure/http/worker-couple.adapter';
import { WorkerHttpClient } from '../../infrastructure/http/worker-http-client';
import { WorkerSyncAdapter } from '../../infrastructure/http/worker-sync.adapter';
import { LocalStorageSessionStore } from '../../infrastructure/storage/local-storage-session.store';
import { SyncEngine } from '../cloud/sync-engine';
import { TelemetryService } from '../observability/telemetry.service';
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
 * vive no SyncEngine puro (`core/cloud/sync-engine.ts`); este serviço é
 * só a casca que liga o motor ao StoreService, às portas e aos sinais.
 */
@Injectable({ providedIn: 'root' })
export class SyncService {
  private readonly store = inject(StoreService);
  private readonly telemetry = inject(TelemetryService);

  // Portas (T10) + adaptadores (T11/T12): sessão local e HTTP do
  // Worker atrás de contrato; o fetch mora no WorkerHttpClient.
  private readonly sessionStore: SessionStore = new LocalStorageSessionStore();
  private readonly http = new WorkerHttpClient({
    baseUrl: environment.workerUrl,
    getToken: () => this.session()?.memberToken ?? null,
    onFailure: (method, path, detail, correlationId) =>
      this.telemetry.record('sync_failed', `${method} ${path} ${detail}`, correlationId),
    onSuccess: (token) => void this.telemetry.flush(token),
  });
  private readonly syncPort: SyncPort = new WorkerSyncAdapter(this.http);
  private readonly couplePort: CouplePort = new WorkerCoupleAdapter(this.http);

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
      this.store.titles();
      this.store.roles();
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

  async createCouple(person: PersonId): Promise<string> {
    const data = await this.couplePort.create(person);
    this.saveSession({ coupleId: data.coupleId, memberToken: data.memberToken, person, code: data.code });
    this.engine.reset();
    this.sessionExpired.set(false);
    this.mode.set('cloud');
    this.startPolling();
    await this.push();
    return data.code;
  }

  /** Gera um novo código de convite (T23/REQ-SEC-07): o anterior deixa
   * de valer. Atualiza a sessão local para a tela mostrar o código novo. */
  async regenerateCode(): Promise<string> {
    const data = await this.couplePort.regenerateCode();
    const session = this.session();
    if (session) this.saveSession({ ...session, code: data.code });
    return data.code;
  }

  async joinCouple(code: string, person: PersonId): Promise<void> {
    const normalized = normalizeInviteCode(code);
    const result = await attemptJoin(
      {
        callJoin: () => this.couplePort.join(normalized, person),
        saveSession: (session) => this.saveSession(session),
        onJoined: () => {
          this.engine.reset();
          this.sessionExpired.set(false);
          this.mode.set('cloud');
          this.startPolling();
        },
        syncAfterJoin: () => this.engine.pullThenPush(),
        lastSyncError: () => this.engine.lastError,
      },
      normalized,
      person,
    );
    if (!result.ok) throw result.failure;
  }

  leaveCouple(): void {
    this.stopPolling();
    this.engine.reset();
    this.sessionStore.clear();
    this.session.set(null);
    this.mode.set('local');
    this.status.set('idle');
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
