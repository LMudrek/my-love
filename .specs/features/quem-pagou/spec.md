# Quem pagou quanto — aba Casamento

Aprovado por Leonardo em 21/12/2026 ("Implementa quem pagou quanto, com
divisão editável"), a partir da coluna "Quem pagou" da planilha
"Pagamentos casamento - Ju e Léo".

## Requisitos testáveis

- QP-01: `VendorItem` tem `paidByLeonardoBRL` e `paidByJuliaBRL`
  (`number | null`), em `VENDOR_FIELDS` (merge por campo via `fieldAt`).
- QP-02: Fornecedor antigo sem os campos é lido com os dois como `null`
  (parse do front e sanitização do Worker), sem descartar o item.
- QP-03: Valores negativos são rejeitados no domínio com erro em
  português; no formulário, salvar fica desabilitado com o motivo.
- QP-04: Com os dois valores e `paidBRL` preenchidos, a soma da divisão
  não pode passar de `paidBRL` (domínio rejeita; formulário bloqueia
  com mensagem clara).
- QP-05: O formulário do fornecedor tem os campos opcionais "Pago pelo
  Leonardo (R$)" e "Pago pela Júlia (R$)", preenchidos ao editar e
  limpos ao cancelar/salvar.
- QP-06: A aba Casamento mostra o resumo "Quem já pagou" com o total de
  cada um (só fornecedores fechados) e barra proporcional marinho
  `#1b3a5c` / dourado `#a9852f`, com rótulos em texto (não só cor).
- QP-07: Sem nenhuma divisão registrada, o resumo mostra estado vazio
  honesto, sem inventar valores nem selos.
- QP-08: O card do fornecedor mostra selo discreto: "pago pelo
  Leonardo", "pago pela Júlia" ou "Léo R$ X · Ju R$ Y" quando dividido.
  Sem divisão, nenhum selo.
- QP-09: Cliente antigo (sem os campos) não apaga a divisão no merge:
  campo ausente de um lado é preservado do outro.
- QP-10: Sessão real e dados existentes intactos; backfill dos 8
  fornecedores é passo operacional separado, autorizado, só nos dois
  campos novos.

## Fora de escopo

Divisão automática, acerto de contas entre os dois, histórico de
pagamentos por parcela, mudança no dourado ou na CSP.

## Estimativa x realidade (mesma fase, aprovado 21/12/2026)

- QP-11: `VendorItem.estimatedBRL` e `WeddingConfig.estimatedTotalBRL`
  (`number | null`), editáveis, em `VENDOR_FIELDS`/`WEDDING_FIELDS`,
  compatíveis com dado/cliente antigo, não-negativos.
- QP-12: Bloco compacto "Estimativa x realidade" em frase humana:
  estimado total, já fechado (com % do estimado), já pago e "ainda
  falta fechar" derivado (estimado total − estimativas dos fechados,
  nunca negativo, ausente sem dado). Categorias abertas não viram
  fornecedores "cotando".
- QP-13: Card com estimativa mostra "estimado R$ X · fechado R$ Y
  (+Z%)" ou "dentro do estimado", sem tom de bronca.
