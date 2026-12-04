import { effect, Injectable, inject, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { mergeSyncStates, SyncState } from '../cloud/sync-logic';
import { PersonId } from '../models';
import { StoreService } from './store.service';

const COUPLE_KEY = 'central-do-casal-couple-v1';
const POLL_MS = 15_000;

export type SyncMode = 'local' | 'cloud';
export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';

interface CoupleSession {
  coupleId: string;
  memberToken: string;
  person: PersonId;
  code: string;
}

function loadSession(): CoupleSession | null {
  try {
    const raw = localStorage.getItem(COUPLE_KEY);
    return raw ? (JSON.parse(raw) as CoupleSession) : null;
  } catch {
    return null;
  }
}

/**
 * Sincronização com a nuvem (Cloudflare Worker + D1).
 * Sem `workerUrl` configurado, o serviço fica inerte e o app é o MVP 1
 * puro (só localStorage). Com URL + sessão da central, o cache local
 * continua sendo a fonte de verdade imediata e a nuvem é o espelho
 * compartilhado: push com debounce após cada mudança + pull a cada 15 s
 * com a aba visível. Offline, as mudanças ficam no cache e o push é
 * tentado de novo quando a rede volta (flag pendingSync).
 */
@Injectable({ providedIn: 'root' })
export class SyncService {
  private readonly store = inject(StoreService);

  readonly enabled = environment.workerUrl.trim().length > 0;
  readonly mode = signal<SyncMode>('local');
  readonly status = signal<SyncStatus>('idle');
  readonly session = signal<CoupleSession | null>(loadSession());
  readonly lastSyncAt = signal<number | null>(null);

  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private pushPending = false;
  private syncing = false;
  private lastPushedJson = '';

  constructor() {
    // Toda mudança local (após o carregamento inicial) agenda um push.
    let firstRun = true;
    effect(() => {
      this.store.titles();
      this.store.roles();
      if (firstRun) {
        firstRun = false;
        return;
      }
      if (!this.syncing) this.notifyLocalChange();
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
    this.pushPending = true;
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => void this.push(), 1000);
  }

  async createCouple(person: PersonId): Promise<string> {
    const res = await this.call('/api/couple', 'POST', { person });
    const data = (await res.json()) as { coupleId: string; code: string; memberToken: string };
    this.saveSession({ coupleId: data.coupleId, memberToken: data.memberToken, person, code: data.code });
    this.mode.set('cloud');
    this.startPolling();
    await this.push();
    return data.code;
  }

  async joinCouple(code: string, person: PersonId): Promise<void> {
    const res = await this.call('/api/couple/join', 'POST', { code: code.trim().toUpperCase(), person });
    const data = (await res.json()) as { coupleId: string; memberToken: string };
    this.saveSession({ coupleId: data.coupleId, memberToken: data.memberToken, person, code: code.trim().toUpperCase() });
    this.mode.set('cloud');
    this.startPolling();
    await this.pullThenPush();
  }

  leaveCouple(): void {
    this.stopPolling();
    localStorage.removeItem(COUPLE_KEY);
    this.session.set(null);
    this.mode.set('local');
    this.status.set('idle');
  }

  async pullThenPush(): Promise<void> {
    await this.pull();
    await this.push();
  }

  async pull(): Promise<void> {
    if (this.mode() !== 'cloud' || this.syncing) return;
    this.syncing = true;
    this.status.set('syncing');
    try {
      const res = await this.call('/api/sync', 'GET');
      const remote = (await res.json()) as SyncState;
      const merged = mergeSyncStates(this.store.exportState(), remote);
      this.store.replaceAll(merged);
      this.lastSyncAt.set(Date.now());
      this.status.set('idle');
    } catch {
      this.status.set(navigator.onLine === false ? 'offline' : 'error');
    } finally {
      this.syncing = false;
    }
    // Havia escrita local pendente (push falhou antes): tenta de novo agora.
    if (this.pushPending) void this.push();
  }

  async push(): Promise<void> {
    if (this.mode() !== 'cloud' || this.syncing) return;
    const state = this.store.exportState();
    const json = JSON.stringify(state);
    if (json === this.lastPushedJson && !this.pushPending) return;
    this.syncing = true;
    this.status.set('syncing');
    try {
      const res = await this.call('/api/sync', 'PUT', state);
      const merged = (await res.json()) as SyncState;
      this.store.replaceAll(merged);
      this.lastPushedJson = JSON.stringify(this.store.exportState());
      this.pushPending = false;
      this.lastSyncAt.set(Date.now());
      this.status.set('idle');
    } catch {
      this.pushPending = true;
      this.status.set(navigator.onLine === false ? 'offline' : 'error');
    } finally {
      this.syncing = false;
    }
  }

  private saveSession(session: CoupleSession): void {
    try {
      localStorage.setItem(COUPLE_KEY, JSON.stringify(session));
    } catch {
      // Sem storage, a sessão vive só em memória nesta aba.
    }
    this.session.set(session);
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

  private async call(path: string, method: string, body?: unknown): Promise<Response> {
    const session = this.session();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${environment.workerUrl.replace(/\/$/, '')}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(session ? { Authorization: `Bearer ${session.memberToken}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } finally {
      clearTimeout(timeout);
    }
  }
}
