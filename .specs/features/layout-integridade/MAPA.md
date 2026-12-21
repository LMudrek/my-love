# Mapa de integridade de layout (21/12/2026)

Checagens por estado, numa passada única por aba (`layoutProblems` em
`test/e2e/audit-layout.spec.ts`, evaluate único): **O** overflow
horizontal da página · **C** campo estourando pai/viewport ·
**S** botões sobrepostos · **R** respiro mínimo 12px de
formulário/botão adicionar · **A** alvo ≥44px · **T** texto
estourando a caixa. Desktop 1280 e mobile 390, dados estressantes,
prints em artefato `audit-screenshots`.

| Aba | Vista principal | Expandido/formulário | Diálogo |
|---|---|---|---|
| Início | O C S R A T — OK | — | — |
| Filmes e séries | O C S R A T — OK | busca/manual na vista — OK | — |
| Rolês | O C S R A T — corrigido (form 8→16px) | formulário na vista — OK | — |
| Agenda | O C S R A T — corrigido (form 8→16px) | formulário na vista (date/time) — OK | — |
| Casamento | O C S R A T — corrigido (botão adicionar colado) | engrenagem (date iOS corrigido), card expandido, formulário — OK | apagar — OK |
| Viagens | O C S R A T — OK | formulário na vista (date) — OK | — |
| Desejos | O C S R A T — OK | formulário na vista — OK | — |
| Mercado | O C S R A T — OK | formulário na vista — OK | — |
| Renda | O C S R A T — OK | formulário na vista — OK | — |
| Gastos | O C S R A T — OK | formulário na vista (date) — OK | — |
| Painel Central | — | aberto sobre qualquer aba — OK | — |

Correções desta fase: respiro do "Adicionar fornecedor" (16px acima
e abaixo, escala dos blocos), respiro dos formulários de Agenda e
Rolês (8→16px), contenção global de input date/time no iOS
(`appearance:none` + `min-inline-size:0` + label `min-width:0`) e
ícone de engrenagem reconhecível.
