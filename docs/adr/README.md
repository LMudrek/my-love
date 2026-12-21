# ADRs — Central do Casal

Registro das decisões de arquitetura e produto que moldam o código.
Cada ADR é curto: contexto, decisão, consequência. Decisão nova que
muda comportamento ou estrutura ganha um ADR novo (não edita o antigo —
marca o antigo como substituído).

| ADR | Decisão | Estado |
| --- | --- | --- |
| [001](ADR-001-arquitetura-hexagonal-leve.md) | Arquitetura hexagonal leve, um bounded context, sem NgRx | Aceita (06/12/2026, entregue F1+F2) |
| [002](ADR-002-modelo-de-dados-hibrido.md) | Modelo de dados híbrido: coleções tipadas + motor genérico | Aceita (20/12/2026, entregue F3) |
| [003](ADR-003-csp-style-src-unsafe-inline.md) | CSP com `style-src 'unsafe-inline'` como teto | Aceita (20/12/2026, PR #5) |
| [004](ADR-004-lints-e-baselines.md) | Lints como portão, baselines com data para morrer | Aceita (21/12/2026, PR #6) |
| [005](ADR-005-observability-free-tier.md) | Observability completa no free tier, sem PII | Aceita (21/12/2026, PR #7) |
| [006](ADR-006-sync-colecao-ausente-sem-opiniao.md) | Sync V2: coleção ausente = sem opinião | Aceita (21/12/2026, PR #13) |
| [007](ADR-007-dialogo-proprio.md) | Diálogo próprio no lugar de `confirm()` | Aceita (21/12/2026, PR #12) |
| [008](ADR-008-inicio-nao-e-aba-inicial.md) | Início é a primeira aba e a tela de abertura | Revista (21/12/2026; original PR #15) |
| [009](ADR-009-token-localstorage-url-worker.md) | Token no localStorage; esconder a URL do Worker é não-mitigação | Aceita (06/12/2026) |
| [010](ADR-010-tmdb-chave-publica.md) | TMDB com token de leitura v4 no header, quando houver chave | Aceita, aguardando chave (T25) |
| [011](ADR-011-sem-lockfile-e2e-ci-sintetico.md) | Sem lockfile; E2E só no CI; sintético valida o publicado | Aceita (20/12/2026) |
| [012](ADR-012-mcp-handler-proprio-sem-oauth.md) | MCP com handler próprio, stateless e sem OAuth | Aceita (21/12/2026) |
