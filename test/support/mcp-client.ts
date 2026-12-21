// Cliente MCP de teste — enxuto e tipado (fase Test as Code).
//
// JSON-RPC 2.0 sobre HTTP, um objeto por request, do mesmo jeito que um
// cliente MCP real fala com POST /mcp (ver MCP.md): era moderna
// (2026-07-28, stateless, headers Mcp-Method/Mcp-Name validados) e era
// legada (initialize + tools/call sem headers de método). Sem
// dependência: fetch global do Node 24.
//
// Quem usa: suíte E2E MCP (test/e2e-mcp/, Worker local), contratos MCP
// (test/contract/, Worker live), smoke de produção
// (test/synthetic/check-mcp.mjs) e passos BDD do ciclo E2E. Antes
// desta fase cada contrato tinha seu próprio rpc() duplicado.
//
// O cliente NÃO esconde erro: devolve status/headers/json crus e os
// helpers expectStructured/expectToolError fazem a asserção padrão dos
// testes (sucesso de tool x erro de execução com preview/mensagem).
import assert from 'node:assert/strict';

export type Person = 'leonardo' | 'julia';

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface ToolResult {
  isError: boolean;
  content?: Array<{ type: string; text: string }>;
  structuredContent?: Record<string, unknown>;
  resultType?: string;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string | null;
  result?: Record<string, unknown> & Partial<ToolResult>;
  error?: JsonRpcError;
}

export interface RpcResponse {
  status: number;
  headers: Headers;
  json: JsonRpcResponse | null;
}

export interface RestResponse {
  status: number;
  headers: Headers;
  // Corpo REST é JSON livre por rota; o teste estreita o que usa.
  json: Record<string, unknown>;
}

export interface CallOptions {
  /** Bearer token (MCP ou membro legado). Ausente = sem credencial. */
  token?: string;
  headers?: Record<string, string>;
  /** Era moderna 2026-07-28: _meta + headers validados pelo servidor. */
  modern?: boolean;
  /** Mcp-Name da era moderna (tools/call); padrão: nome da tool. */
  name?: string;
}

export interface McpClientOptions {
  /**
   * IP simulado do cliente. Só o Worker local de teste honra (header
   * x-test-client-ip → CF-Connecting-IP); em produção a borda define o
   * IP e o header é ignorado. Serve para rate limit determinístico.
   */
  ip?: string;
  /** User-Agent descritivo (Browser Integrity Check da zona, MCP.md). */
  userAgent?: string;
}

export class McpClient {
  readonly baseUrl: string;
  private seq = 0;
  private readonly ip?: string;
  private readonly userAgent: string;

  constructor(baseUrl: string, options: McpClientOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.ip = options.ip;
    this.userAgent = options.userAgent ?? 'central-do-casal-test-client/1.0';
  }

  private baseHeaders(options: CallOptions): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': this.userAgent,
      ...(this.ip ? { 'x-test-client-ip': this.ip } : {}),
      ...options.headers,
    };
    if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
    return headers;
  }

  /** Um request JSON-RPC cru para POST /mcp. */
  async rpc(
    method: string,
    params: Record<string, unknown> = {},
    options: CallOptions = {},
  ): Promise<RpcResponse> {
    const body: Record<string, unknown> = {
      jsonrpc: '2.0',
      id: ++this.seq,
      method,
      params,
    };
    const headers = this.baseHeaders(options);
    if (options.modern) {
      body['params'] = {
        ...params,
        _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' },
      };
      headers['MCP-Protocol-Version'] = '2026-07-28';
      headers['Mcp-Method'] = method;
      if (options.name) headers['Mcp-Name'] = options.name;
    }
    const res = await fetch(`${this.baseUrl}/mcp`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => null)) as JsonRpcResponse | null;
    return { status: res.status, headers: res.headers, json };
  }

  /** tools/call com nome e argumentos. */
  callTool(
    name: string,
    args: Record<string, unknown> = {},
    options: CallOptions = {},
  ): Promise<RpcResponse> {
    return this.rpc('tools/call', { name, arguments: args }, { name, ...options });
  }

  /** server/discover (era moderna, sem credencial). */
  discover(): Promise<RpcResponse> {
    return this.rpc('server/discover', {}, { modern: true });
  }

  /** initialize (era legada). */
  initialize(protocolVersion = '2025-06-18'): Promise<RpcResponse> {
    return this.rpc('initialize', {
      protocolVersion,
      capabilities: {},
      clientInfo: { name: 'central-do-casal-test-client', version: '1.0' },
    });
  }

  /** tools/list (aberto, sem credencial). */
  listTools(options: CallOptions = {}): Promise<RpcResponse> {
    return this.rpc('tools/list', {}, options);
  }

  /**
   * REST auxiliar do mesmo Worker (sync, emissão/revogação de token
   * MCP, criar/entrar) — o ciclo de vida do agente mistura os dois:
   * humano emite/revoga por REST, agente trabalha por MCP.
   */
  async rest(
    path: string,
    options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<RestResponse> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers: this.baseHeaders({ token: options.token, headers: options.headers }),
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, headers: res.headers, json };
  }
}

/** Asserção padrão de sucesso de tool: devolve o structuredContent. */
export function expectStructured<T>(res: RpcResponse): T {
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json?.result?.isError, false, JSON.stringify(res.json));
  return res.json?.result?.structuredContent as T;
}

/** Asserção padrão de erro de execução de tool: devolve o texto. */
export function expectToolError(res: RpcResponse): string {
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json?.result?.isError, true, JSON.stringify(res.json));
  return res.json?.result?.content?.[0]?.text ?? '';
}
