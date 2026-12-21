# ADR-003 — CSP com `style-src 'unsafe-inline'` como teto

**Estado:** aceita em 20/12/2026 (PR #5, hotfix do incidente de layout).

## Contexto
A CSP de 06/12 (`style-src 'self' https://fonts.googleapis.com`, sem
`'unsafe-inline'`) bloqueava os `<style>` que o Angular injeta em
runtime para os componentes com `styles: [...]`: a home em produção
ficou sem CSS de componente com todos os checks verdes (200 +
/api/health não enxergam layout). O E2E não pegou porque servia sem
os headers de produção.

## Decisão
`style-src 'self' 'unsafe-inline' https://fonts.googleapis.com` é o
teto de frouxidão. `script-src 'self'` continua estrito — nenhum
módulo pode exigir script inline, `eval` ou origem nova sem revisão
explícita. Nonce fixo em site estático não protege nada, por isso não
foi usado. O servidor do E2E lê `public/_headers` e aplica os mesmos
headers (paridade), e há teste de layout/CSP com computed styles.

## Consequências
Estilo inline de componente funciona; a barreira que protege o token
no localStorage (script-src estrito) permanece. Validar o publicado
virou obrigação (ADR-011).
