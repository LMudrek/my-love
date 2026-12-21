# CONTEXT.md — linguagem ubíqua da Central do Casal

Os termos que o código, os testes e a conversa usam. Se um termo novo
aparecer, ele entra aqui antes de virar nome de classe/campo. As decisões
de arquitetura estão em `docs/adr/`; a operação em `OBSERVABILITY.md` e
`RELEASING.md`.

## O casal e a central

| Termo | Definição | Evitar |
| --- | --- | --- |
| Central | O espaço compartilhado do casal: um `couple_id`, um código de convite, 2 membros | "conta", "grupo", "sala" |
| Membro | Uma pessoa dentro de uma central (`leonardo` ou `julia`), com um token próprio por aparelho | "usuário", "perfil" |
| Código de convite | 8 caracteres que só servem para ENTRAR na central (expira em 7 dias; gerar novo invalida o anterior) | "senha", "chave" |
| Token de membro | Credencial de alta entropia guardada no navegador do aparelho; no D1 só o SHA-256. Expira em 90 dias deslizantes | "sessão" sozinho (sessão é o par token + pessoa no aparelho) |
| Quem é você aqui? | O seletor Leonardo/Júlia que identifica a pessoa daquele aparelho — não é login | "login", "autenticação" |
| Guia | Orientação de primeiro acesso em 3 passos, local ao aparelho; pode ser pulada e revista, nunca entra no sync | "tour", "tutorial" |
| Tool MCP | Operação nomeada que um agente de IA chama em `POST /mcp` (9 no total: criar/entrar/código/resumos/listar/adicionar/editar/remover) — um item por chamada, sem apagar tudo | "endpoint" (endpoint é a rota), "comando" |
| Credencial do agente | Token MCP escopado (leitura/escrita), validade fixa curta e revogável, emitido na faixa Central e configurado como header `Authorization` do cliente MCP (argumento `mcpToken` é só fallback); token de membro no MCP é legado em deprecação; o código de convite só serve para o bootstrap (`central_entrar`) | "chave de API", "senha do agente" |
| Grupos de navegação | Juntos, Vida a dois e Dinheiro — agrupam as 10 seções sem mudar a ordem; a abertura do app é sempre o Início | "menu", "categorias" |

## Catálogo e rolês (o MVP 1)

| Termo | Definição | Evitar |
| --- | --- | --- |
| Título | Filme ou série na lista | "conteúdo", "mídia" |
| Marcar / Querer | O voto de uma pessoa num título ou rolê (`wantedBy` + `wantedAt` por pessoa) | "curtir", "favoritar" |
| Ver juntos / Ir juntos | Lista derivada: os dois marcaram o mesmo item. Nunca é guardada à mão | "match" no código (ok na conversa) |
| Ainda sem marcação | Grupo derivado dos títulos que ninguém marcou ainda | — |
| Nota | Avaliação 1–5 de cada pessoa, só depois de "Já vimos"; visível na UI | — |
| Rolê | Ideia de passeio com tipo (jantar, cinema, em casa, ao ar livre, viagem curta), lugar, custo e data opcionais | "evento", "atividade" |

## Módulos da paridade (10 abas)

As abas, na ordem da navegação: **Início, Filmes e séries, Rolês, Agenda,
Casamento, Viagens, Desejos, Mercado, Renda, Gastos**. A abertura do app
é sempre o Início, em toda abertura e recarregamento (ADR-008 revisto).

| Termo | Definição |
| --- | --- |
| Início | Dashboard derivado (sem dados próprios): saudação, países visitados, resumos navegáveis, próximos compromissos |
| Compromisso | Item da Agenda: título, data, hora opcional, tipo (compromisso, aniversário, viagem, casamento). Aniversário recorre por mês-dia |
| Fornecedor | Item do Casamento: serviço, contato, valor total, já pago, próximo prazo; estado Cotando → Fechado. Só Fechado entra no resumo financeiro |
| Estimativa x realidade | Estimativa original do casamento (`estimatedTotalBRL` na configuração + `estimatedBRL` por fornecedor) comparada ao já fechado/pago; categorias não fechadas vivem só no total estimado, sem virar fornecedor "cotando" |
| Quem pagou quanto | Divisão editável do já pago de um fornecedor entre Leonardo e Júlia (`paidByLeonardoBRL`/`paidByJuliaBRL`); o resumo "Quem já pagou" soma só os fechados. Sem divisão registrada, nenhum selo é inventado |
| Viagem | Destino, país, data e orçamento opcionais; estados Desejada → Planejada → Feita. Feita alimenta "países visitados" |
| Desejo | Item da lista de desejos com `quem`, preço e link opcionais; estados Quero → Adquirido |
| Mercado | Lista de compras: item Para comprar → No carrinho; "Concluir compra" apaga os do carrinho (com tombstones) |
| Renda | Um registro por mês (`renda-YYYY-MM`): renda de cada um + guardado juntos. Sem cálculo derivado, sem divisão |
| Gasto | Descrição, valor, data (padrão hoje) e `quem`. Sem categoria, sem totais, sem divisão |
| Quem | Atribuição (`julia` / `leonardo` / `casal`) de um gasto/desejo — não é voto. Voto por pessoa só existe em Filmes e Rolês |

## Sync

| Termo | Definição | Evitar |
| --- | --- | --- |
| Sincronizar (sync) | Trocar o estado entre o aparelho e o Worker (pull + push), com cache offline | "salvar na nuvem" |
| Coleção | Lista tipada de itens de um módulo no estado de sync (`titles`, `agenda`, `expenses`…) — registro central em `domain/sync/collections.ts` | "tabela" (tabela é o D1) |
| Tombstone | Registro de exclusão (id + kind + instante) que impede um item apagado de ressuscitar no merge | "lixo", "deleção lógica" |
| Merge por campo | Regra que mescla duas versões do mesmo item campo a campo, em vez de last-write-wins do item inteiro | "merge" sem qualificador |
| `fieldAt` | Carimbo por campo dos módulos novos: edições concorrentes em campos diferentes não se apagam; limpar com `''`/`null` propaga | — |
| Coleção ausente = sem opinião | PUT de cliente antigo sem uma coleção não apaga os dados dela no servidor (ADR-006) | — |
| Apagar tudo | Exclusão de todos os itens de todas as coleções, com tombstones, para propagar aos dois aparelhos | "reset" |
| Exportar / Importar | JSON do estado (v2; import aceita v1 antigo). Tombstone vence import antigo | "backup" sozinho |

## Arquitetura

| Termo | Definição |
| --- | --- |
| Domínio | Regras puras em TS, sem Angular/DOM/fetch/localStorage (`src/app/domain/`) |
| Porta | Interface que o domínio define para o que precisa do mundo (`domain/ports/`) |
| Adaptador | Implementação de uma porta na infraestrutura (HTTP do Worker, localStorage, TVMaze, relógio, ids) |
| Caso de uso | Uma intenção do usuário, testável sem Angular (`src/app/application/`) |
| Facade | Ponte de signals entre componente e casos de uso (`presentation/<feature>/`) |
| Card burro | Componente de lista só com `input()`/`output()`, sem acesso ao estado |
| Composition root | `app.config.ts` — único lugar que conhece os adaptadores concretos |
| Usuário sintético | Checagem pós-deploy/agendada que abre a produção num Chromium real, só leitura, e fotografa as abas |
