import { computed, inject, Injectable } from '@angular/core';
import { StoreService } from '../../core/services/store.service';
import { SyncService } from '../../core/services/sync.service';
import { syncFooterText } from '../../domain/sync/sync-decision';

/**
 * Facade do shell (T16): rodapé de sincronização, exportar e apagar
 * tudo para o App. Injetar o SyncService aqui também é o que liga o
 * sync na abertura (providedIn root é lazy) — a T20 troca isso por
 * APP_INITIALIZER explícito.
 */
@Injectable({ providedIn: 'root' })
export class ShellFacade {
  private readonly store = inject(StoreService);
  private readonly sync = inject(SyncService);

  readonly mode = this.sync.mode;
  readonly status = this.sync.status;
  readonly lastSyncAt = this.sync.lastSyncAt;

  /** Texto do rodapé (T18: computed, não chamada de método no template). */
  readonly footerText = computed(() =>
    syncFooterText(this.mode(), this.status(), this.lastSyncAt()),
  );

  exportJson(): string {
    // Inclui os tombstones (B10): sem eles, reimportar o JSON ressuscita
    // itens apagados.
    return JSON.stringify(this.store.exportState(), null, 2);
  }

  clearAll(): void {
    this.store.clearAll();
    // Garante o push dos tombstones (H2): o effect do SyncService
    // também dispara, mas o push não pode depender só dele.
    this.sync.notifyLocalChange();
  }
}
