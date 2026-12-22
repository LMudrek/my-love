import { PullResult, PushResult, SyncPort } from '../../domain/ports/sync.port';
import { SyncState } from '../../domain/sync/merge';
import { parseSyncState } from '../../domain/sync/validation';
import { WorkerHttpClient } from './worker-http-client';

/** Versão de sync do ETag (`"v<n>"` ou fraco `W/"v<n>"` — a borda
 * Cloudflare enfraquece o ETag ao comprimir; provado em produção);
 * null = ausente/malformado (Worker antigo) — pull completo. */
function versionFromEtag(etag: string | null): number | null {
  if (!etag) return null;
  const match = /^(?:W\/)?"?v(\d+)"?$/.exec(etag.trim());
  return match ? Number(match[1]) : null;
}

/** Adaptador HTTP da porta SyncPort (T12): GET/PUT /api/sync, com
 * pull condicional por ETag/If-None-Match (fase performance/quota). */
export class WorkerSyncAdapter implements SyncPort {
  constructor(private readonly http: WorkerHttpClient) {}

  async pull(version: number | null): Promise<PullResult> {
    const res = await this.http.callJsonResponse<unknown>(
      '/api/sync',
      'GET',
      undefined,
      version === null ? undefined : { 'If-None-Match': `"v${version}"` },
    );
    if (res.status === 304) {
      // Nada mudou desde a versão que o cliente já tem. A versão do
      // 304 é a mesma pedida; se o ETag vier estranho, vale a pedida.
      return { kind: 'unchanged', version: versionFromEtag(res.etag) ?? version ?? 0 };
    }
    // parseSyncState completa coleções ausentes (Worker antigo) e
    // derruba item inválido — a resposta nunca entra crua no estado.
    return { kind: 'state', state: parseSyncState(res.data), version: versionFromEtag(res.etag) };
  }

  async push(state: SyncState): Promise<PushResult> {
    const res = await this.http.callJsonResponse<unknown>('/api/sync', 'PUT', state);
    return { state: parseSyncState(res.data), version: versionFromEtag(res.etag) };
  }
}
