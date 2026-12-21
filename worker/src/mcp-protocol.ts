/**
 * Protocolo MCP Streamable HTTP, handler JSON-RPC enxuto sem SDK (D1):
 * revisão vigente 2026-07-28 (stateless, server/discover, _meta por
 * request, headers validados contra o corpo) e legado
 * 2025-11-25/2025-06-18/2025-03-26 (initialize), também stateless —
 * o servidor nunca emite Mcp-Session-Id e ignora o header se vier.
 *
 * Módulo puro: sem D1 e sem auth. Recebe o despachante de tools/call e
 * o limite de protocolo injetados; devolve a Response mais os rótulos
 * fechados de método/tool/outcome para a observabilidade (nunca
 * argumentos, token, código ou clientInfo).
 */

import {
  SERVER_INFO,
  SERVER_INSTRUCTIONS,
  TOOLS,
  publicToolDef,
  toolDef,
} from './mcp-catalog.ts';
import type { ToolCallContext, ToolOutcome } from './mcp-tools.ts';
import type { AuthKind } from './observability.ts';

export const MODERN_VERSION = '2026-07-28';
export const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;
export const SUPPORTED_VERSIONS = [MODERN_VERSION, ...LEGACY_VERSIONS];
export const MAX_MCP_BODY_BYTES = 64 * 1024;

export interface McpProtocolDeps {
  dispatch(
    name: string,
    args: Record<string, unknown>,
    ctx: ToolCallContext,
  ): Promise<ToolOutcome>;
  /** Limite dos métodos de protocolo sem credencial, por IP. */
  checkProtocolRateLimit(ip: string): Promise<boolean>;
}

export interface McpHandleResult {
  response: Response;
  /** Método da lista fechada (desconhecido vira 'other'). */
  mcpMethod: string;
  /** Tool da lista fechada (desconhecida vira 'other'; sem tool, 'none'). */
  mcpTool: string;
  outcome:
    | 'ok'
    | 'tool_error'
    | 'scope_denied'
    | 'protocol_error'
    | 'unauthorized'
    | 'rate_limited';
  /** Credencial que autenticou a chamada (log, REQ-HARD-31). */
  authKind: AuthKind;
}

const KNOWN_METHODS = new Set([
  'server/discover',
  'initialize',
  'ping',
  'tools/list',
  'tools/call',
  'notifications/initialized',
  'notifications/cancelled',
]);

function methodLabel(method: unknown): string {
  return typeof method === 'string' && KNOWN_METHODS.has(method) ? method : 'other';
}

function toolLabel(name: unknown): string {
  return typeof name === 'string' && toolDef(name) ? name : 'other';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function jsonResponse(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    // no-store em toda resposta do /mcp: corpo de tool pode carregar
    // token/código/dado do casal e nunca pode parar em cache.
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

type JsonRpcId = string | number;

function resultResponse(id: JsonRpcId, result: Record<string, unknown>, status = 200): Response {
  return jsonResponse({ jsonrpc: '2.0', id, result }, status);
}

function errorResponse(
  id: JsonRpcId | null,
  code: number,
  message: string,
  status: number,
  data?: unknown,
  headers: Record<string, string> = {},
): Response {
  const error: Record<string, unknown> = { code, message };
  if (data !== undefined) error['data'] = data;
  return jsonResponse({ jsonrpc: '2.0', id, error }, status, headers);
}

function done(
  response: Response,
  mcpMethod: string,
  mcpTool: string,
  outcome: McpHandleResult['outcome'],
  authKind: AuthKind = 'none',
): McpHandleResult {
  return { response, mcpMethod, mcpTool, outcome, authKind };
}

function capabilities(): Record<string, unknown> {
  return { tools: { listChanged: false } };
}

export async function handleMcpRequest(
  req: Request,
  deps: McpProtocolDeps,
  ctx: ToolCallContext,
): Promise<McpHandleResult> {
  try {
    return await handleMcpRequestInner(req, deps, ctx);
  } catch {
    // Exceção interna fora do dispatch (leitura de corpo, limite de
    // protocolo, D1): -32603 genérico em JSON-RPC, com rótulos fechados
    // para o log — nunca o 500 fora de protocolo do catch de rota.
    return done(
      errorResponse(null, -32603, 'erro interno', 500),
      'other',
      'none',
      'protocol_error',
    );
  }
}

async function handleMcpRequestInner(
  req: Request,
  deps: McpProtocolDeps,
  ctx: ToolCallContext,
): Promise<McpHandleResult> {
  // Rejeição de protocolo sem credencial conta no limite de 300/hora
  // por IP (REQ-MCP-16 emendado): JSON inválido, invalid request,
  // params inválidos, header divergente e versão não suportada.
  // Estourou, vira 429 genérico. Rejeição barata que NÃO conta (sem
  // tocar o D1): Content-Type errado (415), corpo acima do teto (413)
  // e, na rota, OPTIONS/GET/Origin — documentado na spec.
  const countedRejection = async (
    response: Response,
    mcpMethod: string,
    mcpTool: string,
    id: JsonRpcId | null,
  ): Promise<McpHandleResult> => {
    const within = await deps.checkProtocolRateLimit(ctx.ip);
    if (!within) {
      return done(
        errorResponse(id, -32000, 'muitas tentativas, tente mais tarde', 429),
        mcpMethod,
        mcpTool,
        'rate_limited',
      );
    }
    return done(response, mcpMethod, mcpTool, 'protocol_error');
  };
  // Content-Type e teto de corpo antes de parsear (REQ-MCP-02).
  const contentType = (req.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    return done(
      errorResponse(null, -32600, 'Content-Type precisa ser application/json', 415),
      'other',
      'none',
      'protocol_error',
    );
  }
  const contentLength = Number(req.headers.get('Content-Length') ?? '0');
  if (contentLength > MAX_MCP_BODY_BYTES) {
    return done(
      errorResponse(null, -32000, 'corpo muito grande', 413),
      'other',
      'none',
      'protocol_error',
    );
  }
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > MAX_MCP_BODY_BYTES) {
    return done(
      errorResponse(null, -32000, 'corpo muito grande', 413),
      'other',
      'none',
      'protocol_error',
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return countedRejection(
      errorResponse(null, -32700, 'parse error', 400),
      'other',
      'none',
      null,
    );
  }
  // Um único objeto JSON-RPC por request: batch (array) e resposta do
  // cliente são recusados sem tocar o D1 (REQ-MCP-01).
  if (!isRecord(parsed) || parsed['jsonrpc'] !== '2.0' || typeof parsed['method'] !== 'string') {
    return countedRejection(
      errorResponse(null, -32600, 'invalid request', 400),
      'other',
      'none',
      null,
    );
  }
  const method = parsed['method'];
  const label = methodLabel(method);
  const hasId = Object.prototype.hasOwnProperty.call(parsed, 'id');
  const id = parsed['id'];
  const params = parsed['params'];
  if (params !== undefined && !isRecord(params)) {
    const errorId = hasId && (typeof id === 'string' || typeof id === 'number') ? id : null;
    return countedRejection(
      errorResponse(errorId, -32602, 'params inválidos', 400),
      label,
      'none',
      errorId,
    );
  }
  const paramsObj: Record<string, unknown> = params ?? {};

  // Notificação: sem id, sem resposta (202). Método notifications/*
  // com id é request comum e cai no método desconhecido abaixo.
  if (!hasId) {
    if (method.startsWith('notifications/')) {
      const within = await deps.checkProtocolRateLimit(ctx.ip);
      if (!within) {
        return done(
          errorResponse(null, -32000, 'muitas tentativas, tente mais tarde', 429),
          label,
          'none',
          'rate_limited',
        );
      }
      return done(
        new Response(null, { status: 202, headers: { 'Cache-Control': 'no-store' } }),
        label,
        'none',
        'ok',
      );
    }
    return countedRejection(
      errorResponse(null, -32600, 'invalid request', 400),
      label,
      'none',
      null,
    );
  }
  if (typeof id !== 'string' && typeof id !== 'number') {
    return countedRejection(
      errorResponse(null, -32600, 'invalid request', 400),
      label,
      'none',
      null,
    );
  }

  // ---- Era do protocolo (detectada por request; D2) ----
  const meta = isRecord(paramsObj['_meta']) ? paramsObj['_meta'] : undefined;
  const metaVersion =
    meta && typeof meta['io.modelcontextprotocol/protocolVersion'] === 'string'
      ? (meta['io.modelcontextprotocol/protocolVersion'] as string)
      : undefined;
  const headerVersion = req.headers.get('MCP-Protocol-Version') ?? undefined;
  const isLegacyVersion = (v: string | undefined): boolean =>
    v !== undefined && (LEGACY_VERSIONS as readonly string[]).includes(v);

  let modern = false;
  if (method === 'server/discover' || headerVersion === MODERN_VERSION || metaVersion === MODERN_VERSION) {
    modern = true;
  } else if (
    method !== 'initialize' &&
    ((headerVersion !== undefined && !isLegacyVersion(headerVersion)) ||
      (metaVersion !== undefined && !isLegacyVersion(metaVersion)))
  ) {
    // Versão sinalizada que não conhecemos: se header e _meta divergem
    // é mismatch; concordando (ou um só), é versão não suportada.
    if (headerVersion !== undefined && metaVersion !== undefined && headerVersion !== metaVersion) {
      return countedRejection(
        errorResponse(id, -32020, 'header divergente do corpo', 400),
        label,
        'none',
        id,
      );
    }
    return countedRejection(
      errorResponse(id, -32022, 'versão de protocolo não suportada', 400, {
        supported: [...SUPPORTED_VERSIONS],
      }),
      label,
      'none',
      id,
    );
  }

  if (modern) {
    // Headers obrigatórios validados contra o corpo (REQ-MCP-04). A
    // versão sinalizada precisa ser a moderna nos dois lugares.
    const headerMethod = req.headers.get('Mcp-Method') ?? undefined;
    let mismatch =
      headerVersion !== MODERN_VERSION || metaVersion !== MODERN_VERSION || headerMethod !== method;
    if (method === 'tools/call') {
      const headerName = req.headers.get('Mcp-Name') ?? undefined;
      if (headerName === undefined || headerName !== paramsObj['name']) mismatch = true;
    }
    if (mismatch) {
      // Versão moderna desconhecida concordando nos dois lugares já
      // caiu no -32022 acima; aqui é ausência ou divergência.
      if (
        headerVersion !== undefined &&
        headerVersion === metaVersion &&
        headerVersion !== MODERN_VERSION &&
        !isLegacyVersion(headerVersion)
      ) {
        return countedRejection(
          errorResponse(id, -32022, 'versão de protocolo não suportada', 400, {
            supported: [...SUPPORTED_VERSIONS],
          }),
          label,
          'none',
          id,
        );
      }
      return countedRejection(
        errorResponse(id, -32020, 'header divergente do corpo', 400),
        label,
        method === 'tools/call' ? toolLabel(paramsObj['name']) : 'none',
        id,
      );
    }
  }

  // Métodos de protocolo sem credencial têm limite próprio por IP.
  // tools/call é limitado nas tools (bootstrap pelos limites do REST,
  // dados por central; falha de credencial conta aqui via dispatch).
  if (method !== 'tools/call') {
    const within = await deps.checkProtocolRateLimit(ctx.ip);
    if (!within) {
      return done(
        errorResponse(id, -32000, 'muitas tentativas, tente mais tarde', 429),
        label,
        'none',
        'rate_limited',
      );
    }
  }

  switch (method) {
    case 'server/discover': {
      return done(
        resultResponse(id, {
          resultType: 'complete',
          supportedVersions: [...SUPPORTED_VERSIONS],
          capabilities: capabilities(),
          serverInfo: SERVER_INFO,
          instructions: SERVER_INSTRUCTIONS,
          ttlMs: 0,
          cacheScope: 'private',
        }),
        label,
        'none',
        'ok',
      );
    }
    case 'initialize': {
      if (modern) {
        return done(
          errorResponse(id, -32601, 'método não encontrado', 404),
          label,
          'none',
          'protocol_error',
        );
      }
      const requested = paramsObj['protocolVersion'];
      if (typeof requested !== 'string') {
        return done(
          errorResponse(id, -32602, 'params inválidos: protocolVersion é obrigatório', 400),
          label,
          'none',
          'protocol_error',
        );
      }
      const negotiated = isLegacyVersion(requested) ? requested : LEGACY_VERSIONS[0];
      return done(
        resultResponse(id, {
          protocolVersion: negotiated,
          capabilities: capabilities(),
          serverInfo: SERVER_INFO,
          instructions: SERVER_INSTRUCTIONS,
        }),
        label,
        'none',
        'ok',
      );
    }
    case 'ping': {
      return done(resultResponse(id, {}), label, 'none', 'ok');
    }
    case 'tools/list': {
      const result: Record<string, unknown> = { tools: TOOLS.map(publicToolDef) };
      if (modern) {
        result['resultType'] = 'complete';
        result['ttlMs'] = 0;
        result['cacheScope'] = 'private';
      }
      return done(resultResponse(id, result), label, 'none', 'ok');
    }
    case 'tools/call': {
      const name = paramsObj['name'];
      const args = paramsObj['arguments'];
      if (typeof name !== 'string' || (args !== undefined && !isRecord(args))) {
        return countedRejection(
          errorResponse(id, -32602, 'params inválidos: name e arguments (objeto) são esperados', 400),
          label,
          toolLabel(name),
          id,
        );
      }
      let outcome: ToolOutcome;
      try {
        outcome = await deps.dispatch(name, args ?? {}, ctx);
      } catch {
        // Exceção interna da tool: -32603 genérico, sem stack/SQL, com
        // mcpMethod/mcpTool fechados para o log (REQ-MCP-09/34).
        return done(
          errorResponse(id, -32603, 'erro interno', 500),
          label,
          toolLabel(name),
          'protocol_error',
        );
      }
      const tLabel = toolLabel(name);
      switch (outcome.kind) {
        case 'ok': {
          const result: Record<string, unknown> = {
            content: [{ type: 'text', text: JSON.stringify(outcome.structured) }],
            structuredContent: outcome.structured,
            isError: false,
          };
          if (modern) result['resultType'] = 'complete';
          return done(resultResponse(id, result), label, tLabel, 'ok', outcome.authKind);
        }
        case 'tool_error': {
          const result: Record<string, unknown> = {
            content: [{ type: 'text', text: outcome.message }],
            isError: true,
          };
          if (modern) result['resultType'] = 'complete';
          return done(resultResponse(id, result), label, tLabel, 'tool_error', outcome.authKind);
        }
        case 'scope_denied': {
          // Credencial válida sem escopo (REQ-HARD-13): erro de
          // execução nomeando o escopo, não 401.
          const result: Record<string, unknown> = {
            content: [{ type: 'text', text: outcome.message }],
            isError: true,
          };
          if (modern) result['resultType'] = 'complete';
          return done(resultResponse(id, result), label, tLabel, 'scope_denied', outcome.authKind);
        }
        case 'unauthorized':
          return done(
            errorResponse(id, -32001, 'não autorizado', 401, undefined, {
              'WWW-Authenticate': 'Bearer realm="central-do-casal"',
            }),
            label,
            tLabel,
            'unauthorized',
            outcome.authKind,
          );
        case 'rate_limited':
          return done(
            errorResponse(id, -32000, 'muitas tentativas, tente mais tarde', 429),
            label,
            tLabel,
            'rate_limited',
            outcome.authKind,
          );
        case 'protocol_error':
          return done(
            errorResponse(id, outcome.code, outcome.message, 400),
            label,
            tLabel,
            'protocol_error',
            outcome.authKind,
          );
        case 'internal':
          return done(
            errorResponse(id, -32603, 'erro interno', 500),
            label,
            tLabel,
            'protocol_error',
          );
      }
      break;
    }
    default:
      return done(
        errorResponse(id, -32601, 'método não encontrado', modern ? 404 : 200),
        label,
        'none',
        'protocol_error',
      );
  }
  // Inalcançável: o switch cobre todos os métodos.
  return done(errorResponse(id, -32603, 'erro interno', 500), label, 'none', 'protocol_error');
}
