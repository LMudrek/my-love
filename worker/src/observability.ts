/**
 * Observability do Worker (fase Observability, REQ-OBS-01..04).
 *
 * Módulo puro: contexto da request, classificação de outcome, evento de
 * log estruturado por ALLOWLIST de chaves e data point de métrica.
 * A regra de privacidade mora aqui e é testada: o evento de log só tem
 * as chaves montadas neste arquivo — token, código de convite, conteúdo
 * de item, IP e PII nunca entram, porque nunca são passados para cá.
 */

export type RouteLabel =
  | 'health'
  | 'couple_create'
  | 'couple_join'
  | 'couple_regenerate'
  | 'sync'
  | 'telemetry'
  | 'mcp'
  | 'mcp_tokens'
  | 'other';

const ROUTES: Record<string, RouteLabel> = {
  '/api/health': 'health',
  '/api/couple': 'couple_create',
  '/api/couple/join': 'couple_join',
  '/api/couple/regenerate-code': 'couple_regenerate',
  '/api/sync': 'sync',
  '/api/telemetry': 'telemetry',
  '/mcp': 'mcp',
};

/** Rótulo de rota por allowlist — path cru nunca vai para log/métrica
 * (cardinalidade e privacidade: path pode conter dado do usuário). */
export function routeLabel(pathname: string): RouteLabel {
  // Gestão de token MCP (REQ-HARD-30): a rota com id
  // (/api/mcp-tokens/:id) entra no mesmo rótulo fechado — o id cru
  // nunca vai para log/métrica.
  if (pathname === '/api/mcp-tokens' || pathname.startsWith('/api/mcp-tokens/')) {
    return 'mcp_tokens';
  }
  return ROUTES[pathname] ?? 'other';
}

const CORRELATION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Correlation id da request: aceita o do cliente só se for UUID
 * (formato que o front gera); qualquer outra coisa é descartada e um
 * novo é gerado — header arbitrário não vira vetor de log injection.
 */
export function correlationIdFrom(headerValue: string | null, generate: () => string): string {
  return headerValue && CORRELATION_ID_RE.test(headerValue) ? headerValue : generate();
}

export type Outcome =
  | 'health_ok'
  | 'health_degraded'
  | 'created'
  | 'joined'
  | 'join_refused'
  | 'regenerated'
  | 'pull'
  | 'pull_unchanged'
  | 'push'
  | 'telemetry'
  | 'preflight'
  | 'unauthorized'
  | 'rate_limited'
  | 'validation_error'
  | 'too_large'
  | 'not_found'
  | 'mcp_ok'
  | 'mcp_tool_error'
  | 'mcp_scope_denied'
  | 'mcp_protocol_error'
  | 'error';

/** Resultado de negócio de uma chamada /mcp (REQ-MCP-35). */
export type McpOutcome =
  | 'ok'
  | 'tool_error'
  | 'scope_denied'
  | 'protocol_error'
  | 'unauthorized'
  | 'rate_limited';

/** Tipo de credencial da chamada /mcp (REQ-HARD-20/31, lista fechada):
 * alimenta a decisão de corte do token de membro no MCP. Nunca o
 * valor, o hash ou o label do token. */
export type AuthKind = 'member' | 'mcp' | 'none';

const MCP_METHODS = new Set([
  'server/discover',
  'initialize',
  'ping',
  'tools/list',
  'tools/call',
  'notifications/initialized',
  'notifications/cancelled',
]);
const MCP_TOOLS = new Set([
  'central_criar',
  'central_entrar',
  'central_codigo_novo',
  'central_resumo',
  'colecao_listar',
  'item_adicionar',
  'item_editar',
  'item_remover',
  'casamento_resumo',
  'none',
]);

/** Rótulo fechado de método MCP para o log (desconhecido vira other). */
export function mcpMethodLabel(method: string): string {
  return MCP_METHODS.has(method) ? method : 'other';
}

/** Rótulo fechado de tool MCP para o log (desconhecida vira other). */
export function mcpToolLabel(tool: string): string {
  return MCP_TOOLS.has(tool) ? tool : 'other';
}

/** Resultado de negócio a partir de rota + método + status. */
export function classifyOutcome(
  route: RouteLabel,
  method: string,
  status: number,
  mcpOutcome?: McpOutcome,
): Outcome {
  if (method === 'OPTIONS') return 'preflight';
  if (status === 429) return 'rate_limited';
  if (status === 401) return 'unauthorized';
  if (status === 413) return 'too_large';
  if (route === 'mcp') {
    if (mcpOutcome === 'ok') return 'mcp_ok';
    if (mcpOutcome === 'scope_denied') return 'mcp_scope_denied';
    if (mcpOutcome === 'tool_error') return 'mcp_tool_error';
    if (mcpOutcome === 'protocol_error') return 'mcp_protocol_error';
    if (status >= 500) return 'error';
    return status === 200 || status === 202 ? 'mcp_ok' : 'mcp_protocol_error';
  }
  if (status >= 500) return route === 'health' ? 'health_degraded' : 'error';
  if (status === 400) return 'validation_error';
  if (route === 'health') return status === 200 ? 'health_ok' : 'health_degraded';
  if (route === 'couple_create') return status === 201 ? 'created' : 'error';
  if (route === 'couple_join') return status === 200 ? 'joined' : 'join_refused';
  if (route === 'couple_regenerate') return status === 200 ? 'regenerated' : 'error';
  // Pull condicional sem mudança (304, fase performance/quota):
  // outcome próprio para acompanhar a taxa de 304 × pull completo
  // no Analytics Engine, sem mudar o schema posicional.
  if (route === 'sync') {
    if (method === 'PUT') return 'push';
    return status === 304 ? 'pull_unchanged' : 'pull';
  }
  if (route === 'telemetry') return 'telemetry';
  if (route === 'mcp_tokens') {
    if (status === 404) return 'not_found';
    return status >= 200 && status < 300 ? 'mcp_ok' : 'validation_error';
  }
  return 'not_found';
}

export interface RequestContext {
  correlationId: string;
  route: RouteLabel;
  method: string;
  startedAt: number;
  /** Contagens seguras de sync (números, nunca conteúdo). */
  counts?: { titles: number; roles: number; deleted: number; payloadBytes: number };
  /** Duração por etapa em ms (auth, d1_read, merge, d1_write...). */
  stagesMs: Record<string, number>;
  /** Eventos de telemetria do cliente aceitos nesta request. */
  clientEvents?: number;
  /** Rótulos fechados do /mcp (nunca argumentos/token/código). */
  mcpMethod?: string;
  mcpTool?: string;
  mcpOutcome?: McpOutcome;
  /** Credencial da chamada /mcp (member|mcp|none, REQ-HARD-31). */
  authKind?: AuthKind;
}

export function newRequestContext(
  correlationId: string,
  route: RouteLabel,
  method: string,
  startedAt: number,
): RequestContext {
  return { correlationId, route, method, startedAt, stagesMs: {} };
}

/** Mede uma etapa assíncrona e registra a duração no contexto. */
export async function measure<T>(
  ctx: RequestContext,
  stage: string,
  now: () => number,
  fn: () => Promise<T>,
): Promise<T> {
  const start = now();
  try {
    return await fn();
  } finally {
    ctx.stagesMs[stage] = Math.round((now() - start) * 10) / 10;
  }
}

export interface LogEvent {
  level: 'info' | 'warn' | 'error';
  ts: string;
  event: 'http_request';
  correlationId: string;
  route: RouteLabel;
  method: string;
  status: number;
  durationMs: number;
  outcome: Outcome;
  counts?: RequestContext['counts'];
  stagesMs: Record<string, number>;
  clientEvents?: number;
  mcpMethod?: string;
  mcpTool?: string;
  authKind?: AuthKind;
}

/**
 * Evento de log estruturado. ALLOWLIST: só estas chaves existem.
 * Nível: 5xx = error, 4xx = warn, resto = info.
 */
export function buildLogEvent(
  ctx: RequestContext,
  status: number,
  finishedAt: number,
): LogEvent {
  const event: LogEvent = {
    level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
    ts: new Date(finishedAt).toISOString(),
    event: 'http_request',
    correlationId: ctx.correlationId,
    route: ctx.route,
    method: ctx.method,
    status,
    durationMs: Math.round((finishedAt - ctx.startedAt) * 10) / 10,
    outcome: classifyOutcome(ctx.route, ctx.method, status, ctx.mcpOutcome),
    stagesMs: ctx.stagesMs,
  };
  if (ctx.counts) event.counts = ctx.counts;
  if (ctx.clientEvents !== undefined) event.clientEvents = ctx.clientEvents;
  if (ctx.route === 'mcp') {
    event.mcpMethod = mcpMethodLabel(ctx.mcpMethod ?? 'other');
    event.mcpTool = mcpToolLabel(ctx.mcpTool ?? 'none');
    event.authKind =
      ctx.authKind === 'member' || ctx.authKind === 'mcp' ? ctx.authKind : 'none';
  }
  return event;
}

export interface MetricDataPoint {
  blobs: string[];
  doubles: number[];
  indexes: string[];
}

/**
 * Data point do Analytics Engine. Schema posicional fixo (documentado
 * em OBSERVABILITY.md — nunca reordenar, só acrescentar no fim):
 * blobs:   [route, method, statusClass, outcome, authKind]
 *          (authKind acrescentado no fim na fase de endurecimento do
 *          MCP, REQ-HARD-20/31: member|mcp|none, para a decisão de
 *          corte do token de membro ser tomada com dado)
 * doubles: [durationMs, payloadBytes, titles, roles, deleted, status]
 * indexes: [route] (chave de amostragem)
 */
export function buildMetricDataPoint(ctx: RequestContext, status: number, finishedAt: number): MetricDataPoint {
  const outcome = classifyOutcome(ctx.route, ctx.method, status, ctx.mcpOutcome);
  return {
    blobs: [
      ctx.route,
      ctx.method,
      `${Math.floor(status / 100)}xx`,
      outcome,
      ctx.route === 'mcp' && (ctx.authKind === 'member' || ctx.authKind === 'mcp')
        ? ctx.authKind
        : 'none',
    ],
    doubles: [
      Math.round((finishedAt - ctx.startedAt) * 10) / 10,
      ctx.counts?.payloadBytes ?? 0,
      ctx.counts?.titles ?? 0,
      ctx.counts?.roles ?? 0,
      ctx.counts?.deleted ?? 0,
      status,
    ],
    indexes: [ctx.route],
  };
}

/** Tipos de evento de telemetria do cliente aceitos (allowlist). */
export const CLIENT_EVENT_TYPES = [
  'client_error',
  'sync_failed',
  'search_failed',
  'join_failed',
] as const;
export type ClientEventType = (typeof CLIENT_EVENT_TYPES)[number];

export interface ClientEvent {
  type: ClientEventType;
  /** Mensagem truncada e sem dado do usuário (o front já manda enxuta;
   * aqui truncamos de novo e removemos quebras de linha). */
  message: string;
  correlationId?: string;
  at: number;
}

const MAX_CLIENT_MESSAGE = 200;

/** Sanitiza um evento de telemetria vindo do cliente; null se inválido. */
export function sanitizeClientEvent(value: unknown): ClientEvent | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const type = CLIENT_EVENT_TYPES.find((t) => t === raw['type']);
  if (!type) return null;
  const message =
    typeof raw['message'] === 'string'
      ? raw['message'].replace(/[\r\n]+/g, ' ').slice(0, MAX_CLIENT_MESSAGE)
      : '';
  const at = typeof raw['at'] === 'number' && Number.isFinite(raw['at']) ? raw['at'] : 0;
  const event: ClientEvent = { type, message, at };
  if (typeof raw['correlationId'] === 'string' && CORRELATION_ID_RE.test(raw['correlationId'])) {
    event.correlationId = raw['correlationId'];
  }
  return event;
}
