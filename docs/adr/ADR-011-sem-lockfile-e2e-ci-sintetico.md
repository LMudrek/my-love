# ADR-011 — Sem lockfile; E2E só no CI; sintético valida o publicado

**Estado:** aceita em 20/12/2026 (incidente layout/CSP + regra do
Leonardo: só enviar com lint e validações concluídas localmente).

## Contexto
Três fatos do ambiente: (1) sem `package-lock.json` por decisão
vigente — versões entram com faixa compatível com Angular 20;
(2) o Chromium do Playwright não instala na VM de desenvolvimento —
E2E roda no GitHub Actions; (3) em 20/12/2026 a produção quebrou o
layout com CI, deploy e health todos verdes.

## Decisão
- **Sem lockfile**: o CI verde é o portão de compatibilidade de
  dependências; `npm audit` roda no CI (override de `vite` quando o
  audit apontou crítico via `@angular/build`).
- **Gate local completo antes de um único envio/PR por fase**: lint,
  build, `tsc` (app/testes/E2E/Worker), unit e BDD locais verdes; o
  E2E no CI é confirmação final, não ferramenta de debug — nada de
  commits iterativos para o CI.
- **Deploy só é "verificado" como usuário vê**: usuário sintético
  pós-deploy + agendado (6 h) abre a produção em Chromium real, só
  leitura, assertiva layout/CSP/navegação das 10 abas (desktop e
  mobile) e fotografa cada aba. Falha = job vermelho com diagnóstico
  e passos de rollback manual (não há rollback automático: o token
  de CI da Cloudflare não tem escopo Pages).

## Consequências
Menos ruído de CI, produção conferida de verdade a cada merge, e o
custo é disciplina: quem envia já validou local.
