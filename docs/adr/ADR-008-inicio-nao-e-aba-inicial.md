# ADR-008 — Início é a primeira aba e a tela de abertura

**Estado:** revista em 21/12/2026 por decisão do Leonardo ("devemos
alterar pro default sempre ser no início"). Substitui a decisão
original do PR #15 (F3 PR-C), que mantinha a abertura em Filmes e
séries para preservar o comportamento da sessão real.

## Contexto
O Início (dashboard) entrou como primeira aba na navegação, como no
artefato, mas a abertura continuou em Filmes e séries para não mudar
o comportamento de quem já usava o app. Depois da fase UX/CX
(onboarding guiado, navegação agrupada), o Leonardo determinou que o
default deve ser sempre o Início.

## Decisão
A abertura do app é sempre o Início — em toda abertura e
recarregamento, com ou sem sessão, com ou sem onboarding pendente
(`tab = signal<Tab>('home')` em `app.ts`). O guia de primeiro acesso
continua aparecendo para quem não conectou nem pulou, sem interromper
quem já tem sessão. Nenhuma aba é lembrada entre aberturas.

## Consequências
Quem abre o app cai no dashboard (saudação, resumos, próximos
compromissos) e navega dali. Specs E2E de módulo navegam
explicitamente para a sua aba (`helpers/navigation.ts`); o sintético
pós-deploy assertiva a abertura no Início em desktop e mobile.
