# ADR-010 — TMDB com token de leitura v4 no header, quando houver chave

**Estado:** aceita em 06/12/2026; **aguardando a chave do Leonardo**
(T25). Sem chave, o provedor não é registrado e nada quebra — busca
segue TVMaze + cadastro manual.

## Contexto
A busca de filmes precisa do TMDB (o TVMaze é forte em séries). A
chave vai no bundle do front, ou seja, é pública por natureza. Chave
v3 na query string aparece em logs; token de leitura v4 é read-only e
vai no header.

## Decisão
Quando o Leonardo criar a chave: token de leitura v4 no header
`Authorization` (nunca `api_key` na URL), registrado por injeção no
composition root (`app.config.ts`) antes do TVMaze na lista do
`TITLE_SEARCH_PORT`, com teste unitário (fetch mockado) provando que
a chave vai no header e nunca na URL. O `TmdbSearchAdapter` atual
ainda usa `setApiKey()` mutável — corrigir para injeção no mesmo PR
que ligar a chave (REQ-NG-10). Risco aceito e documentado: chave
pública, escopo só-leitura, rate limit por chave do TMDB.

## Consequências
Filmes passam a aparecer na busca externa. Até lá, nenhum código
morto é deletado: o adapter espera a chave.
