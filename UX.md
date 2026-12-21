# UX e content design

A Central do Casal é o caderno compartilhado de Leonardo e Júlia: íntimo, exato e sereno. A identidade é papel creme, tinta azul-marinho, fio dourado fino e tipografia serifada.

## Regras

- O primeiro acesso explica o produto em três passos, sem modal. O guia pode ser pulado e revisto em **Rever guia**; quem já tem sessão não é interrompido.
- Criar uma central e entrar com código são caminhos separados. Depois de conectar, copiar/compartilhar o convite e fazer a primeira marcação são as ações principais.
- A navegação agrupa as dez seções em **Juntos**, **Vida a dois** e **Dinheiro**. A seção atual é indicada por cor, fio dourado e `aria-current`.
- Cada módulo diz para que serve em uma linha, mostra uma ação primária óbvia e usa estados vazios que ensinam a próxima ação.
- Botões usam verbo e objeto. Erros dizem o que conferir e como tentar de novo. Sucesso e sincronização aparecem em linguagem do casal, não só no rodapé.
- O dourado decorativo é `--gold`; texto e controles usam `--gold-ink`, que atinge WCAG AA sobre creme e branco quente. Foco é visível, alvos têm pelo menos 44 px e movimento respeita `prefers-reduced-motion`.
- Sem gradiente genérico, card dentro de card sem função, emoji como ícone ou texto de preenchimento.

## Fontes aplicadas

`heydamir/unslop` (auditoria antes do redesenho, chrome quieto, passes de espaçamento/cor/copy/tipo/layout/detalhes/motion), skills TLC de frontend/design/acessibilidade/qualidade/Playwright e as referências já adotadas `anti-ui-slop` e Apple HIG. Hero de landing, imagem gerada, efeitos decorativos, dark mode obrigatório, SEO e tour modal foram descartados por não servirem a um app privado de uso diário.
