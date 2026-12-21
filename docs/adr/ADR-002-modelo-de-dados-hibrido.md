# ADR-002 — Modelo de dados híbrido: coleções tipadas + motor genérico

**Estado:** aceita em 20/12/2026 (spec de paridade F0); entregue na F3
PR-A (PR #13, migração D1 0004).

## Contexto
A paridade com o artefato "Nós Dois" exigia 8 módulos novos. O
artefato usa um modelo genérico de itens por área. Alternativas:
(A) genérico puro, migrando títulos/rolês para dentro dele;
(B) coleções tipadas por módulo ao lado de `titles`/`roles` intocados.

## Decisão
B, com motor genérico por baixo: **domínio e fio (sync/export) são
tipados por módulo; armazenamento e merge são genéricos.**
- `SyncStateV2`: `titles`, `roles` (inalterados) + `agenda`, `wedding`
  (singleton, id fixo `casamento-data`), `vendors`, `trips`, `incomes`
  (id determinístico `renda-YYYY-MM`), `expenses`, `wishes`, `market`,
  `deleted` (tombstones com kind por coleção).
- Registro central de coleções (`domain/sync/collections.ts`): merge,
  apagar tudo, import e export iteram o registro.
- Itens novos carregam `fieldAt` (carimbo por campo); limpar campo usa
  `''`/`null` explícito, nunca `undefined`.
- D1: títulos/rolês nas tabelas atuais; módulos novos numa tabela
  genérica `items(id, couple_id, area, data JSON, updated_at)`.
  Área nova = allowlist nova + coleção nova, sem migração nova.
- Export v2; import aceita v1 (arquivos antigos) e rejeita versão
  futura desconhecida sem importar metade.

## Consequências
Os dados vivos do casal (títulos/rolês) nunca migraram — o caminho de
maior risco foi evitado. Invariantes (mês único, singleton) vivem no
agregado. O custo é mais coleções para conhecer, mitigado pelo
registro central e pela validação por coleção no Worker.
