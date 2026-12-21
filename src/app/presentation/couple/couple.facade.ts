import { computed, inject, Injectable } from '@angular/core';
import { StoreService } from '@presentation/state/store.service';
import { SyncService } from '@presentation/state/sync.service';
import { PersonId } from '@domain/catalog/person';
import {
  CreateMcpTokenInput,
  CreatedMcpToken,
  McpTokenInfo,
} from '@domain/ports/couple.port';
import { hasLocalData } from '@domain/sync/sync-decision';
import { ImportData } from '@domain/sync/tombstones';

/**
 * Facade da central (T16): sessão, modo e intenções de
 * criar/entrar/sair/sincronizar/importar para o CoupleComponent.
 */
@Injectable({ providedIn: 'root' })
export class CoupleFacade {
  private readonly sync = inject(SyncService);
  private readonly store = inject(StoreService);

  readonly enabled = this.sync.enabled;
  readonly mode = this.sync.mode;
  readonly status = this.sync.status;
  readonly session = this.sync.session;
  readonly sessionExpired = this.sync.sessionExpired;

  /** Estado da conexão em texto, para a linha de status (T18). */
  readonly statusText = computed(() => {
    switch (this.status()) {
      case 'offline':
        return 'sem conexão — guardando local';
      case 'error':
        return 'erro de sincronização — tentando de novo';
      case 'syncing':
        return 'sincronizando…';
      default:
        return 'sincronizado';
    }
  });

  create(person: PersonId): Promise<string> {
    return this.sync.createCouple(person);
  }

  join(code: string, person: PersonId): Promise<void> {
    return this.sync.joinCouple(code, person);
  }

  leave(): void {
    this.sync.leaveCouple();
  }

  regenerateCode(): Promise<string> {
    return this.sync.regenerateCode();
  }

  listMcpTokens(): Promise<McpTokenInfo[]> {
    return this.sync.listMcpTokens();
  }

  createMcpToken(input: CreateMcpTokenInput): Promise<CreatedMcpToken> {
    return this.sync.createMcpToken(input);
  }

  revokeMcpToken(id: string): Promise<void> {
    return this.sync.revokeMcpToken(id);
  }

  syncNow(): void {
    void this.sync.pullThenPush();
  }

  /** B7: há dados locais que serão enviados ao entrar numa central? */
  hasLocalData(): boolean {
    return hasLocalData(this.store.exportState());
  }

  importJson(data: ImportData): { titles: number; roles: number; total: number } {
    const added = this.store.importJson(data);
    this.sync.notifyLocalChange();
    return added;
  }
}
