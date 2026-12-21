import { SessionStore } from '../../domain/ports/session-store.port';
import { JoinSession } from '../../domain/sync/join-flow';
import { parseSession } from '../../domain/sync/validation';
import { browserStorage, StorageLike } from './storage-like';

export const SESSION_STORAGE_KEY = 'central-do-casal-couple-v1';

/**
 * Adaptador localStorage da porta SessionStore (T11).
 * Mesma chave de sempre: a sessão ativa do casal continua valendo.
 */
export class LocalStorageSessionStore implements SessionStore {
  constructor(private readonly storage: StorageLike | null = browserStorage()) {}

  load(): JoinSession | null {
    try {
      return parseSession(this.storage?.getItem(SESSION_STORAGE_KEY) ?? null);
    } catch {
      return null;
    }
  }

  save(session: JoinSession): void {
    try {
      this.storage?.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    } catch {
      // Sem storage, a sessão vive só em memória nesta aba.
    }
  }

  clear(): void {
    try {
      this.storage?.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Nada a limpar se o storage não responde.
    }
  }
}
