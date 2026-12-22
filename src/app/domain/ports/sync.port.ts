import { SyncState } from '../sync/merge';

/**
 * Porta de sincronização com a central (T10/T12).
 * Erro HTTP vira HttpError (domain/sync/join-flow) com o status;
 * erro de rede/timeout propaga como veio do transporte.
 *
 * Pull condicional (fase performance/quota): o cliente guarda a
 * versão de sync da central que já tem e a manda no pull; se nada
 * mudou, o servidor responde "unchanged" (304) sem mandar o estado
 * inteiro de novo. Versão nula = ainda não sabe (primeiro pull ou
 * Worker antigo sem ETag) → pull completo sempre.
 */
export type PullResult =
  | { kind: 'unchanged'; version: number }
  | { kind: 'state'; state: SyncState; version: number | null };

export interface PushResult {
  state: SyncState;
  /** Versão da central após o push (null = Worker antigo sem ETag). */
  version: number | null;
}

export interface SyncPort {
  pull(version: number | null): Promise<PullResult>;
  push(state: SyncState): Promise<PushResult>;
}
