# language: pt
Funcionalidade: Agente gerencia a central via MCP

  Cenário: Criar central pelo agente e gerenciar um título
    Dado que um agente sem credencial lista as tools do servidor MCP
    Quando ele cria uma central para Leonardo
    Então ele recebe código de convite e token de membro com aviso de guarda
    Quando ele adiciona o título "Duna 2" marcado por Leonardo
    Então a listagem de títulos mostra "Duna 2" marcado por Leonardo

  Cenário: Entrar com código e votar só por si
    Dado que existe uma central com o título "Duna 2" marcado por Leonardo
    Quando o agente da Júlia entra com o código de convite
    E ela marca "Duna 2" pela tool de edição
    Então o título fica marcado pelos dois
    Quando Leonardo desmarca "Duna 2" pela tool de edição
    Então o título continua marcado só pela Júlia

  Cenário: Sem token não lê nem escreve
    Dado que existe uma central com dados
    Quando um agente sem token pede o resumo da central
    Então o servidor responde não autorizado sem revelar dado nenhum
    Quando um agente com token inventado tenta adicionar um item
    Então o servidor responde não autorizado e nada é escrito

  Cenário: Código errado não distingue inexistente de expirado
    Quando um agente tenta entrar com um código que não existe
    Então ele vê "central não encontrada ou código expirado"

  Cenário: Campo inválido é recusado nomeando o campo
    Dado que o agente de Leonardo está autenticado na central
    Quando ele adiciona um gasto com valor negativo
    Então a tool recusa nomeando o campo do valor
    E nenhum gasto é gravado

  Cenário: Não existe apagar tudo nem remover a configuração do casamento
    Dado que o agente de Leonardo está autenticado na central
    Então nenhuma tool apaga a central inteira
    Quando ele tenta remover a configuração do casamento
    Então a tool recusa e orienta a limpar a data pela edição

  Cenário: Agente só de leitura observa e não mexe
    Dado que existe uma central com o título "Duna 2" marcado por Leonardo
    E um token MCP só de leitura do Leonardo
    Quando o agente de leitura lista os títulos
    Então ele vê "Duna 2"
    Quando ele tenta adicionar um título
    Então a tool recusa por escopo insuficiente e nada é escrito
    Quando ele tenta gerar um código novo
    Então a tool recusa por escopo insuficiente e nada é escrito

  Cenário: Remover pede confirmação com preview
    Dado que existe uma central com o título "Duna 2" marcado por Leonardo
    Quando Leonardo pede para remover "Duna 2" sem confirmar
    Então a tool devolve o preview e o título continua lá
    Quando ele confirma a remoção
    Então o título some da listagem
