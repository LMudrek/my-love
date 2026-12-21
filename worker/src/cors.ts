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
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Correlation-Id',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    // O front lê o correlation id devolvido para ligar erro local ao
    // log do Worker (REQ-OBS-02).
    'Access-Control-Expose-Headers': 'X-Correlation-Id',
    Vary: 'Origin',
  };
}
