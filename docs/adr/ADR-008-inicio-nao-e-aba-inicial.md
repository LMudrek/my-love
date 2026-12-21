# ADR-008 — Início é a primeira aba, mas não a tela de abertura

**Estado:** aceita em 21/12/2026 (F3 PR-C, PR #15).

## Contexto
O Início (dashboard) entrou como primeira aba na navegação, como no
artefato. Mas a sessão real do casal já estava em uso abrindo em
Filmes e séries; trocar a tela de abertura mudaria o comportamento de
quem já usa o app todo dia, sem pedido.

## Decisão
Início é a primeira aba da navegação; a abertura do app continua em
Filmes e séries. Se o casal quiser abrir no Início, é uma mudança de
uma linha (`tab = signal<Tab>('home')` em `app.ts`) — decisão de
produto deles, não da refatoração.

## Consequências
Comportamento preservado para a sessão real; o dashboard fica a um
toque. Registrado para ninguém "corrigir" por engano achando que é
bug.
