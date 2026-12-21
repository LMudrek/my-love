import { JoinSession } from '../sync/join-flow';

/** Porta da sessão da central neste aparelho (T10/T11). */
export interface SessionStore {
  load(): JoinSession | null;
  save(session: JoinSession): void;
  clear(): void;
}
