import { HttpError } from './http-errors';

export interface WorkerHttpClientOptions {
  baseUrl: string;
  /** Token da sessão atual (null sem sessão). Lido a cada chamada. */
  getToken: () => string | null;
  /** Telemetria de falha (observability): método, rota, detalhe, cid. */
  onFailure?: (method: string, path: string, detail: string, correlationId: string) => void;
  /** Sucesso com sessão: aproveita para enviar telemetria pendente. */
  onSuccess?: (token: string) => void;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  newCorrelationId?: () => string;
}

const DEFAULT_TIMEOUT_MS = 8000;

/**
 * Cliente HTTP do Worker (T12): o `fetch` mora num lugar só, com
 * timeout de 8 s, erro tipado (HttpError com status — H3) e
 * correlation id por chamada (REQ-OBS-02, em ?cid= para não quebrar
 * o preflight contra Worker ainda não atualizado).
 * Sem Angular: dependências entram pelo construtor e o teste usa
 * fetch mockado.
 */
export class WorkerHttpClient {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private readonly newCorrelationId: () => string;

  constructor(private readonly options: WorkerHttpClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
    this.fetchFn = options.fetchFn ?? ((...args) => fetch(...args));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.newCorrelationId = options.newCorrelationId ?? (() => crypto.randomUUID());
  }

  async callJson<T>(path: string, method: string, body?: unknown): Promise<T> {
    const token = this.options.getToken();
    const correlationId = this.newCorrelationId();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchFn(`${this.baseUrl}${path}?cid=${correlationId}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) {
        this.options.onFailure?.(method, path, `HTTP ${res.status}`, correlationId);
        throw new HttpError(res.status);
      }
      if (token) this.options.onSuccess?.(token);
      // 204 (revogar token MCP) não tem corpo para parsear.
      if (res.status === 204) return undefined as T;
      return (await res.json()) as T;
    } catch (err) {
      if (!(err instanceof HttpError)) {
        this.options.onFailure?.(
          method,
          path,
          err instanceof Error ? err.message : 'falha de rede no sync',
          correlationId,
        );
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }
}
