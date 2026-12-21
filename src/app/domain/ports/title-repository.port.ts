import { SyncState } from '../sync/merge';

/**
 * Porta de persistência local do estado do casal (T10/T11).
 * O domínio não sabe se é localStorage, memória ou outro meio;
 * a forma salva é o SyncState (títulos + rolês + tombstones).
 */
export interface TitleRepository {
  loadState(): SyncState;
  saveState(state: SyncState): void;
}
