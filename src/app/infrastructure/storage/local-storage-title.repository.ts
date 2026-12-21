import { TitleRepository } from '../../domain/ports/title-repository.port';
import { SyncState } from '../../domain/sync/merge';
import { parseStoredState } from '../../domain/sync/validation';
import { browserStorage, StorageLike } from './storage-like';

export const STATE_STORAGE_KEY = 'central-do-casal-mvp1-v1';

/**
 * Adaptador localStorage da porta TitleRepository (T11).
 * Mesma chave de sempre: a sessão/dados atuais do casal não mudam.
 * Leitura passa pela validação de forma (T9); escrita que falha
 * (cheio/indisponível) é engolida — o app continua em memória.
 */
export class LocalStorageTitleRepository implements TitleRepository {
  constructor(private readonly storage: StorageLike | null = browserStorage()) {}

  loadState(): SyncState {
    try {
      return parseStoredState(this.storage?.getItem(STATE_STORAGE_KEY) ?? null);
    } catch {
      return { titles: [], roles: [], deleted: [] };
    }
  }

  saveState(state: SyncState): void {
    try {
      this.storage?.setItem(STATE_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Armazenamento cheio/indisponível: o app continua em memória.
    }
  }
}
