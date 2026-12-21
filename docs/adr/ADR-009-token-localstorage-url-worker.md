# ADR-009 — Token no localStorage; esconder a URL do Worker é não-mitigação

**Estado:** aceita em 06/12/2026 (spec hexagonal, AD-009/AD-010).

## Contexto
O receio inicial era "atacantes acessando o site — em especial a URL
do Worker exposta no front". A URL é um endereço público por natureza:
aparece no Network de qualquer visitante. O risco real é a superfície
da API (rate limit, expiração de token, CORS, limites do PUT, CSP).

## Decisão
- **Esconder/ofuscar a URL do Worker é explicitamente uma
  não-mitigação.** A segurança está em auth + validação + limites:
  código de convite de 8 caracteres com expiração e rotação, rate
  limit por IP (creates 50/hora; join global 30/10 min), token de
  membro com expiração de 90 dias deslizante (só SHA-256 no D1),
  CORS com allowlist, PUT com allowlist/tetos, CSP estrita em script.
- **O token continua no `localStorage`**, com CSP + expiração como
  compensação. Cookie HttpOnly exigiria front e API no mesmo domínio
  (hoje `pages.dev` ≠ `workers.dev`, cookie seria third-party e
  bloqueado); `sessionStorage`/memória pioram a UX sem reduzir o
  risco de XSS. Unificar domínio é decisão futura, não desta evolução.
- "Sair da central" não revoga o token no servidor (decisão do
  Leonardo); o token expira sozinho em até 90 dias.

## Consequências
Nenhum trabalho gasto em obscuridade. Se um token vazar, a janela é
limitada e o uso aparece em `last_seen_at`/`last_ip` + logs.
