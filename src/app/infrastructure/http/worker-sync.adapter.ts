import { SyncPort } from '../../domain/ports/sync.port';
import { SyncState } from '../../domain/sync/merge';
import { parseSyncState } from '../../domain/sync/validation';
import { WorkerHttpClient } from './worker-http-client';

/** Adaptador HTTP da porta SyncPort (T12): GET/PUT /api/sync. */
export class WorkerSyncAdapter implements SyncPort {
  constructor(private readonly http: WorkerHttpClient) {}

  async pull(): Promise<SyncState> {
    // parseSyncState completa coleções ausentes (Worker antigo) e
    // derruba item inválido — a resposta nunca entra crua no estado.
    return parseSyncState(await this.http.callJson<unknown>('/api/sync', 'GET'));
  }

  async push(state: SyncState): Promise<SyncState> {
    return parseSyncState(await this.http.callJson<unknown>('/api/sync', 'PUT', state));
  }
}
