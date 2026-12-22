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
    const res = await this.callJsonResponse<T>(path, method, body);
    return res.data as T;
  }

  /**
   * Como callJson, mas devolve status e ETag junto — é o que o pull
   * condicional precisa (fase performance/quota): 304 não é erro,
   * não tem corpo e não dispara telemetria de falha. Headers extras
   * (ex.: If-None-Match) entram sem substituir Authorization.
   */
  async callJsonResponse<T>(
    path: string,
    method: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ): Promise<{ status: number; data: T | null; etag: string | null }> {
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
          ...extraHeaders,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const etag = res.headers?.get('ETag') ?? null;
      if (res.status === 304) {
        if (token) this.options.onSuccess?.(token);
        return { status: 304, data: null, etag };
      }
      if (!res.ok) {
        this.options.onFailure?.(method, path, `HTTP ${res.status}`, correlationId);
        throw new HttpError(res.status);
      }
      if (token) this.options.onSuccess?.(token);
      // 204 (revogar token MCP) não tem corpo para parsear.
      if (res.status === 204) return { status: 204, data: null, etag };
      return { status: res.status, data: (await res.json()) as T, etag };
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
