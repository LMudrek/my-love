# ADR-007 — Diálogo próprio no lugar de `confirm()`

**Estado:** aceita em 21/12/2026 (T19, PR #12).

## Contexto
Ações destrutivas (apagar tudo, sair da central, apagar item) usavam
o `confirm()` nativo: fora da identidade visual, sem controle de foco,
e um problema conhecido em teste headless.

## Decisão
Diálogo próprio acessível (`ConfirmDialogComponent` + serviço):
`role="alertdialog"`, foco inicial no botão de cancelar (o padrão
seguro), Esc cancela, mensagens idênticas às do `confirm()` anterior.
Quem chama faz `await confirmDialog.confirm('...')`. A regra
`no-alert` do ESLint virou error — `confirm()`/`alert()` nativos não
voltam. Formulário bloqueado explica o motivo na tela (não só botão
desabilitado).

## Consequências
Confirmação consistente com o visual creme/marinho/dourado e
testável no E2E (aceitar/recusar). Todo módulo novo usa o mesmo
diálogo.
