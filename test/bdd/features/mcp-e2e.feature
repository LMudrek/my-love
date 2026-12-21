# language: pt
Funcionalidade: Ciclo de vida do agente MCP ponta a ponta

  # Diferente de mcp.feature (handlers com estado em memória), aqui o
  # agente fala HTTP/JSON-RPC com o Worker real local (SQL de verdade),
  # como um cliente MCP de verdade — ver TESTING.md.

  Cenário: Agente descobre, cria a central, trabalha e é revogado
    Dado que um agente descobre o servidor MCP e lista as 9 tools
    Quando ele cria uma central para Leonardo pelo MCP
    Então ele recebe código de convite e token MCP de escrita
    Quando o humano emite um token MCP só de leitura
    Então o agente de leitura vê o resumo e não consegue escrever
    Quando o humano revoga o token de leitura
    Então a chamada seguinte do agente de leitura é não autorizada

  Cenário: Destrutivo pede confirmação com preview antes de apagar
    Dado que existe uma central criada pelo agente com o título "Duna 2"
    Quando o agente pede para remover "Duna 2" sem confirmar
    Então ele recebe o preview e o título continua lá
    Quando o agente confirma a remoção ponta a ponta
    Então o título some da listagem e do sync do aparelho

  Cenário: Item do agente aparece no aparelho e o do aparelho aparece para o agente
    Dado que existe uma central criada pelo agente com o título "Duna 2"
    Então o aparelho do Leonardo vê "Duna 2" no sync
    Quando o aparelho adiciona "Café" no mercado pelo sync
    Então o agente lista "Café" no mercado pela tool

  Cenário: Uma central não enxerga a outra
    Dado que existem duas centrais criadas por agentes diferentes
    Quando o agente da segunda tenta editar um título da primeira
    Então a tool responde que o item não foi encontrado
    E o título da primeira continua intacto
