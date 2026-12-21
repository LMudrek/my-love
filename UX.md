# UX e content design

A Central do Casal é o caderno compartilhado de Leonardo e Júlia: íntimo, exato e sereno. A identidade é papel creme, tinta azul-marinho, fio dourado fino e tipografia serifada.

## Regras

- O primeiro acesso explica o produto em três passos, sem modal. O guia pode ser pulado e revisto em **Rever guia**; quem já tem sessão não é interrompido.
- Criar uma central e entrar com código são caminhos separados. Logo depois de conectar, copiar/compartilhar o convite e fazer a primeira marcação são as ações principais; nas visitas seguintes a central vira uma faixa compacta de status, com código, convite e sair atrás do botão **Central**.
- A navegação agrupa as dez seções em **Juntos**, **Vida a dois** e **Dinheiro**. A seção atual é o botão dourado com texto marinho e `aria-current`.
- Cada módulo diz para que serve em uma linha, mostra uma ação primária óbvia e usa estados vazios que ensinam a próxima ação.
- Botões usam verbo e objeto. Erros dizem o que conferir e como tentar de novo. Sucesso e sincronização aparecem em linguagem do casal, não só no rodapé.
- O dourado é o tom original aprovado `#a9852f` e não muda de tom. Ele entra como preenchimento, borda e marca; texto pequeno sobre creme é marinho/azul e texto sobre dourado é marinho grande e negrito (3,37:1, AA para texto grande). Foco é visível, alvos têm pelo menos 44 px e movimento respeita `prefers-reduced-motion`.
- Sem eyebrow sobre título, sem "próximo passo" narrando o formulário logo abaixo, sem faixa colorida na borda de card, gradiente genérico, card dentro de card sem função, emoji como ícone ou texto de preenchimento. Número só onde a ordem é real (os 3 passos do guia); ponto de cor só onde identifica a pessoa.
- Resumo é gráfico antes de texto: anel/barras com número grande e rótulo curto; alinhamento com o orçamento usa ícone + cor + palavra, nunca só cor nem só porcentagem em frase. Configuração rara (data, estimativa) fica atrás da engrenagem. Card mostra título, valor e sinais; observação, contato e ações só ao expandir ("Mais detalhes", `aria-expanded`). Nenhum painel flutua sobre botões do conteúdo — expandir empurra o fluxo. Layout das 10 abas é testado no E2E (sem overflow, sem botões sobrepostos, alvos ≥44px, desktop e mobile).

## Fontes aplicadas

`heydamir/unslop` (auditoria antes do redesenho, chrome quieto, passes de espaçamento/cor/copy/tipo/layout/detalhes/motion), `felipebasurto/unslop-ui` (U1 eyebrow, U4 botsplaining, U6 status enxuto, U24 sem faixa de borda, superfície U17–U20/U25), skills TLC de frontend/design/acessibilidade/qualidade/Playwright e as referências já adotadas `anti-ui-slop` e Apple HIG. Hero de landing, imagem gerada, efeitos decorativos, dark mode obrigatório, SEO, tour modal e regras de gráfico/dashboard foram descartados por não servirem a um app privado de uso diário sem gráficos. O propósito de uma linha por módulo ficou: é fato concreto que o título não diz, não subtítulo reflexo.
