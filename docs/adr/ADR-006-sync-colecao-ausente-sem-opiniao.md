# ADR-006 — Sync V2: coleção ausente = sem opinião

**Estado:** aceita em 20/12/2026 (spec F0); entregue e provada por
contrato na F3 PR-A (PR #13).

## Contexto
Com as coleções novas do Sync V2, um aparelho com front antigo
(cache) sincronizando contra o Worker novo mandaria um PUT sem as
coleções novas. Se "ausente" fosse lido como "vazio", o aparelho
desatualizado apagaria Agenda/Casamento/etc. do outro.

## Decisão
No `PUT /api/sync`, coleção ausente significa **"sem opinião"**: o
Worker preserva o que está no D1. Só coleção presente (mesmo vazia)
participa do merge. A escrita no D1 é por diferença (só upsert do que
mudou + deletes/tombstones novos, deletes primeiro) para caber na
quota de escritas do free tier com gastos/mercado. Validação por
coleção (allowlist/tipos/enums/tetos), corpo ≤ 256 KB, item inválido
descartado sem 500, estouro de limite com 413.

## Consequências
Front antigo e novo convivem durante a janela de atualização sem
perda de dados — provado no teste de contrato "cliente antigo não
apaga módulo novo". Apagar de verdade continua sendo tombstone.
