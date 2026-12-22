# language: pt
Funcionalidade: Central compartilhada entre dois aparelhos

  Cenário: Criar central e entrar com o código
    Dado que Leonardo cria uma central
    Quando o Worker responde com um código de 6 caracteres
    Então Júlia entra com esse código
    E a sessão dela fica salva
    E ela vê a central vazia

  Cenário: Marcar um título num aparelho e ver no outro
    Dado que Leonardo e Júlia estão na mesma central
    E que existe um título "Duna 2" na central
    Quando Leonardo marca "Duna 2" como "quero"
    E o sync completa
    Então Júlia vê "Duna 2" marcado por Leonardo

  Cenário: Ficar offline e reconectar sem perder nada
    Dado que Leonardo está na central
    Quando ele fica offline e marca dois títulos
    E ele volta a ficar online
    Então o sync envia as duas marcações
    E Júlia vê as duas marcações
    E nenhum título aparece duplicado

  Cenário: Apagar um título e ele não ressuscitar
    Dado que Leonardo e Júlia veem o título "Duna 2"
    Quando Leonardo apaga "Duna 2"
    E o sync completa
    Então Júlia não vê mais "Duna 2"
    E quando Júlia faz push, "Duna 2" não volta para Leonardo

  Cenário: Apagar tudo não ressuscita no outro aparelho
    Dado que Leonardo e Júlia veem três títulos
    Quando Leonardo usa "Apagar tudo"
    E o sync completa
    Então Júlia vê a central vazia
    E quando Júlia faz push, nenhum título volta

  Cenário: Entrar com código inexistente
    Dado que Júlia tenta entrar com o código "ZZZZZZ"
    Quando o join falha
    Então ela vê "não encontrei essa central"
    E nenhuma sessão fica salva

  Cenário: Join certo, sync falhou — a mensagem não mente
    Dado que Júlia entrou com um código válido
    Quando o pull seguinte falha
    Então a sessão dela continua salva
    E ela vê um erro de sincronização, não "não encontrei essa central"

  Cenário: Sem token, sem sync
    Quando alguém chama GET /api/sync sem token
    Então o Worker responde 401

  Cenário: App parado não faz push sozinho
    Dado que a central está sincronizada e nada muda
    Quando passam 30 segundos
    Então nenhum PUT /api/sync foi enviado

  Cenário: Mudança depois do pull chega ao servidor
    Dado que Leonardo acabou de receber um pull
    Quando ele marca um título
    Então o próximo push leva a marcação ao servidor

  Cenário: Compromisso da agenda aparece no outro aparelho
    Dado que Leonardo e Júlia estão na mesma central
    Quando Leonardo marca um compromisso "Dentista" na agenda
    E o sync completa
    Então Júlia vê o compromisso "Dentista" na agenda dela

  Cenário: Aparelho parado não baixa a central inteira de novo
    Dado que a central está sincronizada e nada muda
    Quando Leonardo faz pull de novo
    Então o servidor responde que nada mudou, sem mandar o estado
    Quando Júlia adiciona o título "Duna 2" e sincroniza
    E Leonardo faz pull de novo
    Então Leonardo vê o título "Duna 2"
