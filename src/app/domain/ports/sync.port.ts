import { SyncState } from '../sync/merge';

/**
 * Porta de sincronização com a central (T10/T12).
 * Erro HTTP vira HttpError (domain/sync/join-flow) com o status;
 * erro de rede/timeout propaga como veio do transporte.
 */
export interface SyncPort {
  pull(): Promise<SyncState>;
  push(state: SyncState): Promise<SyncState>;
}
