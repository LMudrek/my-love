import { computed, inject, Injectable } from '@angular/core';
import { StoreService } from '@presentation/state/store.service';
import { SyncService } from '@presentation/state/sync.service';
import { syncFooterText } from '@domain/sync/sync-decision';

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

  /** Estado da conexão em linguagem direta, visível no topo. */
  readonly connectionText = computed(() => {
    if (this.mode() !== 'cloud') return 'Neste aparelho por enquanto';
    switch (this.status()) {
      case 'offline':
        return 'Sem conexão · mudanças guardadas neste aparelho';
      case 'error':
        return 'Não consegui sincronizar · vou tentar de novo';
      case 'syncing':
        return 'Sincronizando com a central…';
      default:
        return this.lastSyncAt() === null
          ? 'Conectado à central'
          : 'Tudo sincronizado entre vocês';
    }
  });

  exportJson(): string {
    // Export v2 (F3): todas as coleções + tombstones (B10 — sem eles,
    // reimportar o JSON ressuscita itens apagados). O import aceita
    // este formato e o v1 antigo.
    return JSON.stringify({ version: 2, ...this.store.exportState() }, null, 2);
  }

  clearAll(): void {
    this.store.clearAll();
    // Garante o push dos tombstones (H2): o effect do SyncService
    // também dispara, mas o push não pode depender só dele.
    this.sync.notifyLocalChange();
  }
}
