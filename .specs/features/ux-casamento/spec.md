# UX Casamento — refinamento visual (feedback de Leonardo, 21/12/2026)

Ele gostou de quem-pagou e estimativa (PR #24), mas achou a aba carregada
de texto, pouco intuitiva, com resumo pobre e input de estimativa exposto;
viu também botão sobrepondo botão em alguns lugares. Fontes: unslop,
unslop-ui, skills TLC de front/design/a11y/qualidade/Playwright (texto).

## Requisitos

- REQ-1 Painel do orçamento compacto e visual: anel fechado×estimado,
  barra pago×fechado, números grandes, texto mínimo. Indicador de
  alinhamento geral com ícone + cor + rótulo curto (dentro/acima do
  estimado), nunca só cor. Sem estimativa, estado honesto sem gráfico
  inventado.
- REQ-2 Quem-pagou integrado ao painel como barra gráfica rotulada.
- REQ-3 Data + estimativa total atrás de botão engrenagem (aria-label,
  ≥44px) que abre painel de configuração; nenhum input de estimativa ou
  data exposto na vista principal.
- REQ-4 Card de fornecedor: título, serviço, valor fechado, mini-barra
  pago/total, indicador gráfico de alinhamento vs estimativa (ícone+%)
  e selo quem-pagou curto. Detalhes (contato, prazo, divisão completa,
  estimativa, observação, ações) só ao expandir, com botão
  aria-expanded operável por teclado. Observação longa nunca exposta
  por padrão.
- REQ-5 Auditoria transversal nas 10 abas (desktop e mobile): corrigir
  sobreposições encontradas; E2E de layout por aba — sem overflow
  horizontal da página, nenhum par de botões visíveis sobreposto
  (bounding boxes, tolerância 2px), alvos principais ≥44px de altura.
  Exceções documentadas: skip-link (fora da tela até o foco, por
  desenho) e diálogos modais (sobreposição intencional com foco preso);
  a faixa Central deixa de usar painel absoluto sobre o conteúdo.
- REQ-6 AA mantido: foco visível, dourado #a9852f só como
  preenchimento/marca, rótulos textuais junto de cor/ícone,
  prefers-reduced-motion respeitado (sem animação nova obrigatória).
- REQ-7 Sem mudança de dados/sync: só apresentação + derivados puros
  no domínio. Sessão real intocada; testes com seed local/descartável.

## Derivados novos (domínio puro, unit)

- `vendorPaidPercent`, `vendorAlignment` (dentro/acima/sem-estimativa).
- `estimateSummary` ganha `estimatedClosedBRL`, `variancePercent`
  (fechado vs soma das estimativas dos fechados) e `paidPercent`.
