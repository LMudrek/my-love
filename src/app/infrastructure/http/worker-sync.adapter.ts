import { SyncPort } from '../../domain/ports/sync.port';
import { SyncState } from '../../domain/sync/merge';
import { WorkerHttpClient } from './worker-http-client';

/** Adaptador HTTP da porta SyncPort (T12): GET/PUT /api/sync. */
export class WorkerSyncAdapter implements SyncPort {
  constructor(private readonly http: WorkerHttpClient) {}

  pull(): Promise<SyncState> {
    return this.http.callJson<SyncState>('/api/sync', 'GET');
  }

  push(state: SyncState): Promise<SyncState> {
    return this.http.callJson<SyncState>('/api/sync', 'PUT', state);
  }
}
