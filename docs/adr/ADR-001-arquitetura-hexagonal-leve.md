# ADR-001 — Arquitetura hexagonal leve, um bounded context, sem NgRx

**Estado:** aceita em 06/12/2026; entregue nas F1 (PRs #8/#9) e F2
(PRs #10–#12) da evolução de paridade.

## Contexto
O app estava sobrecarregado: `sync-logic.ts` com 7 responsabilidades,
`StoreService` misturando estado/persistência/regra, cards injetando o
store e escrevendo no estado, nenhum OnPush, nenhum ESLint. Ao mesmo
tempo é um app de um casal, um mantenedor — hexagonal "completo" com
CQRS/Event Bus seria custo sem retorno.

## Decisão
Hexagonal leve, um bounded context (Central do Casal):
`domain/` puro (zero Angular/DOM/fetch/localStorage) → `application/`
(casos de uso, só portas) → `presentation/` (Angular fino, facades de
signals, cards burros, OnPush + `computed()`); `infrastructure/`
implementa as portas. O composition root é o `app.config.ts`.
Fronteiras são verificadas por lint no CI (import proibido reprova).
Sem NgRx: facades de signals por feature bastam enquanto não houver
≥2 consumidores independentes com efeitos coordenados.
Migração strangler: nenhum PR muda comportamento e estrutura ao mesmo
tempo; o E2E é o contrato da UI.

## Consequências
Domínio e casos de uso testáveis com `node:test`, sem DOM nem rede.
Módulo novo nasce no desenho (agregado + caso de uso + facade +
componente fino + E2E no mesmo PR). O merge do front é fonte única
(`domain/sync/merge.ts`); o Worker mantém um espelho da regra provado
por teste de contrato — a unificação física front↔Worker não foi
feita (o Worker compila separado no wrangler) e segue registrada como
desvio conhecido, não como fato fingido.
