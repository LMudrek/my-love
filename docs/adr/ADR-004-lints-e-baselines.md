# ADR-004 — Lints como portão, baselines com data para morrer

**Estado:** aceita em 21/12/2026 (Fase 0, PR #6); baselines encerradas
na F2 (PRs #11/#12).

## Contexto
Não havia ESLint no projeto; fronteiras hexagonais, OnPush e
`confirm()` nativo dependiam de disciplina manual. Ligar tudo como
error de uma vez reprovaria o código existente e travaria a evolução;
deixar como warning para sempre viraria ruído ignorado.

## Decisão
`npm run lint` é portão no CI: ESLint flat em todo o projeto
(angular-eslint com templates/a11y, fronteiras hexagonais como error,
regras de segurança), Stylelint, lint de workflows (YAML, actions
fixadas por SHA, sem `pull_request_target`), checagem de segredos e
Prettier em escopo controlado (só arquivos de lint/scripts — o repo
inteiro entraria num PR gigante de reformatação). Violações conhecidas
entram como **baseline warning documentada com a fase que a mata**
(OnPush ×7 → T18; `confirm()` ×3 → T19) e viram error quando a fase
corrige. Hoje o lint é zero warnings.

## Consequências
Regra nova entra como error ou como baseline com dono e prazo — nunca
como exceção silenciosa. O escopo do Prettier cresce conforme as
fases tocam os arquivos.
