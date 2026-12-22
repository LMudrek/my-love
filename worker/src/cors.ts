/**
 * CORS com allowlist (T24 — REQ-SEC-04).
 * Antes, o Worker refletia QUALQUER `Origin` no
 * `Access-Control-Allow-Origin` — qualquer site podia chamar os
 * endpoints anônimos (`/api/couple`, `/api/couple/join`) do navegador
 * dos seus visitantes, virando frota gratuita para os ataques de
 * S-02/S-03. Agora só as origens da allowlist recebem o header; as
 * demais recebem a resposta sem header CORS (o navegador bloqueia a
 * leitura) e o preflight não autoriza `Authorization`.
 *
 * Consequência registrada: o site antigo `lmudrek.github.io/my-love/`
 * (ainda no ar) deixa de sincronizar — é a direção pretendida (ele
 * deve ser desativado em Settings → Pages do repo), mas quem abrir o
 * endereço antigo verá o app parado no modo local.
 */

export const ALLOWED_ORIGINS = ['https://my-love-4kk.pages.dev', 'http://localhost:4200'];

/** Headers CORS só quando a origem está na allowlist; `{}` caso contrário. */
export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  if (!origin || !ALLOWED_ORIGINS.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, X-Correlation-Id, If-None-Match',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    // O front lê o correlation id devolvido para ligar erro local ao
    // log do Worker (REQ-OBS-02).
    // ETag é a versão de sync do pull condicional (fase
    // performance/quota): o front precisa lê-lo da resposta.
    'Access-Control-Expose-Headers': 'X-Correlation-Id, ETag',
    // Preflight cacheado por 1 dia: sem isto o navegador repete o
    // OPTIONS a cada poucos segundos de polling (quota de requests
    // do Worker também é free tier).
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

/**
 * Origem do /mcp (REQ-MCP-30/31, D6): cliente MCP típico não é browser
 * e não manda Origin — sem Origin, processa. Com Origin, ela precisa
 * estar na allowlist atual ou ser localhost/127.0.0.1 em qualquer porta
 * (MCP Inspector e hosts locais); qualquer outra é 403 antes de ler
 * corpo ou D1 (DNS rebinding). Nunca `*`. As rotas /api/* não usam
 * isto: a allowlist delas continua só a de cima.
 */
export function isMcpOriginAllowed(origin: string): boolean {
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin);
}

/** Headers CORS do /mcp, só para origem permitida; `{}` sem Origin. */
export function mcpCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  if (!origin || !isMcpOriginAllowed(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, MCP-Protocol-Version, Mcp-Method, Mcp-Name, ' +
      'Mcp-Session-Id, X-Correlation-Id, X-Api-Key, Api-Key',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Expose-Headers': 'X-Correlation-Id',
    Vary: 'Origin',
  };
}
