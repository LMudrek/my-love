# language: pt
Funcionalidade: Integridade de layout em todas as abas

  Cenário: Nenhuma aba estoura, sobrepõe ou cola
    Dado que a auditoria percorre as 10 abas em desktop e mobile
    Quando ela coleta as violações numa passada única por estado
    Então não há overflow horizontal, botão sobreposto nem alvo menor que 44px
    E nenhum texto estoura a própria caixa

  Cenário: Campo nunca estoura o card
    Dado que os formulários estão abertos, incluindo a engrenagem do Casamento
    Quando a auditoria mede cada input, select e textarea visível
    Então nenhum campo passa do pai nem da viewport

  Cenário: Botão de adicionar respira
    Dado que o botão "Adicionar fornecedor" e os formulários estão visíveis
    Quando a auditoria mede o vão para os blocos vizinhos
    Então o respiro é de pelo menos 12px acima e abaixo
