# Áureo

Aplicação web _mobile-first_ para registrar hábitos diários — dieta, atividade física, sono, estudo e refeições livres — e acompanhar a evolução em relatórios e gráficos. Os dados são sincronizados com o **Firebase Realtime Database**, o que permite compartilhá-los com um(a) nutricionista, e podem ser exportados em CSV. Também existe como **app Android**, que lê os passos do Samsung Health (pelo Health Connect) e lembra você de caminhar nos dias escolhidos.

O app se chamava Diet Tracker. O repositório, o `appId` do Android e os nomes dos arquivos de backup e do APK continuam com o nome antigo de propósito: trocá-los faria o Android tratar o app como outro e quebraria os backups já feitos.

<p align="center">
  <img src="docs/screenshots/registrar.png" alt="Tela de registro, com a faixa da semana, o anel do dia e os passos de hoje" width="250" />
  <img src="docs/screenshots/relatorio.png" alt="Relatório em abas, com os anéis de aderência às metas" width="250" />
  <img src="docs/screenshots/calendario.png" alt="Histórico em calendário, colorido pela dieta" width="250" />
</p>
<p align="center">
  <img src="docs/screenshots/historico.png" alt="Histórico em lista, com os hábitos, o peso e a anotação de cada dia" width="250" />
  <img src="docs/screenshots/longo-prazo.png" alt="Aba Longo prazo do relatório, com o índice de rotina" width="250" />
  <img src="docs/screenshots/ajustes.png" alt="Menu de ajustes, com a situação de cada assunto" width="250" />
</p>
<p align="center">
  <img src="docs/screenshots/passos.png" alt="Relatório de passos por dia, com a média e a linha da meta" width="250" />
  <img src="docs/screenshots/caminhada.png" alt="Plano de caminhada nos ajustes: dias da semana, horário e lembrete só se a meta não foi batida" width="250" />
  <img src="docs/screenshots/android.png" alt="App Android convidando a conectar o Samsung Health" width="250" />
</p>
<p align="center">
  <img src="docs/screenshots/refeicoes.png" alt="Registrar com o diário de refeições: três fotos do dia, cada uma com a hora" width="250" />
  <img src="docs/screenshots/habitos.png" alt="Hábitos personalizados no Registrar, marcados com um toque" width="250" />
  <img src="docs/screenshots/seus-dados.png" alt="Quadro Seus dados nos ajustes: o que está na nuvem, o que só existe no aparelho e a troca de celular" width="250" />
</p>

<sub>Capturas com dados de exemplo; a última simula o app Android.</sub>

## Sumário

- [Funcionalidades](#funcionalidades)
- [Tecnologias](#tecnologias)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Como executar](#como-executar)
- [Configuração do Firebase](#configuração-do-firebase)
- [Login e proteção dos dados](#login-e-proteção-dos-dados)
- [Backup no Google Drive](#backup-no-google-drive)
- [Sincronização e uso offline](#sincronização-e-uso-offline)
- [Modelo de dados](#modelo-de-dados)
- [Regras de cálculo dos relatórios](#regras-de-cálculo-dos-relatórios)
- [Exportação CSV](#exportação-csv)
- [Compartilhar o resumo](#compartilhar-o-resumo)
- [Deploy](#deploy)
- [App Android](#app-android)
- [Próximos passos](#próximos-passos)

## Funcionalidades

A navegação fica na parte de baixo da tela, com três abas. A engrenagem no topo abre os **Ajustes**.

### ➕ Registrar

- **Faixa da semana** no topo para escolher o dia: os 7 dias até hoje (sem dias futuros), com setas para voltar e avançar 7 dias, botão **Hoje** e o mês, que abre o seletor de data. Embaixo de cada dia, ✓ dourado quando seguiu a dieta, ✕ rosa quando não e um anel vazio sem registro.
- **Um registro por dia.** Ao abrir um dia já registrado, o formulário carrega os dados salvos para edição.
- **Campos:**

  | Hábito           | Opções                                                                    |
  | ---------------- | ------------------------------------------------------------------------- |
  | Dieta            | Segui / Escapei                                                           |
  | Atividade física | Caminhada, Musculação, Pilates ou Fisioterapia · 30 min, 45 min ou 60 min |
  | Sono             | < 6 h, 6–8 h ou > 8 h                                                     |
  | Estudo           | Sim/não · < 2 h, 2–4 h ou > 4 h                                           |
  | Refeição livre   | Sim/não · o que foi comido                                                |
  | Corpo e notas    | Peso em kg (semanal) · anotação do dia (opcionais)                        |

- **Primeiros passos:** enquanto falta algo para o app ficar pronto no aparelho, um cartão baixo no topo mostra um passo por vez, com um botão e o progresso ("1 de 3"): **Fechar o banco** (leva a Ajustes → Conta), **Abrir com a digital** e **Lembrete diário** (os dois só no app Android, ativados ali mesmo). Cada passo é marcado pelo estado real do app, não pelo toque. **Dispensar** encerra o cartão de vez; com tudo feito, ele se despede sozinho. No site, só o passo do banco pode aparecer.
- **Validação:** o app avisa quando falta a duração do exercício ou o tempo de estudo.
- **Pesagem semanal:** o peso é pedido uma vez por semana, no **dia da pesagem** (domingo por padrão; muda em Ajustes). Nesse dia, o cartão **Peso** aparece em destaque no topo do formulário, com o selo **Dia de pesagem**, o campo grande e o último peso como referência. Nos outros dias, o peso é só um botão, **Peso** ("Próxima: domingo"), que abre o campo para uma pesagem extra. Um dia que já tem peso mostra sempre o campo, editável.
- **Pesagem atrasada:** se o dia da pesagem passou sem peso, nos 2 dias seguintes o formulário de hoje mostra o lembrete "Você não se pesou no domingo. **Registrar hoje?**", que abre o campo em destaque (selo **Pesagem da semana**); o peso salvo continua nesse cartão, porque vale pela pesagem que faltou. O ✕ dispensa o lembrete naquela semana, só naquele aparelho (o botão **Peso** continua lá). Ele some sozinho quando o peso é registrado e não aparece para quem ainda não tem nenhuma pesagem.
- **Peso e anotação** são opcionais: vazios, são dois botões lado a lado, **Peso** e **Anotação**, e cada um abre o seu campo, já com o foco; com conteúdo, o campo aparece aberto. O peso aceita vírgula ou ponto, com uma casa decimal, de 30 a 300 kg, e o campo mostra o último peso registrado antes daquele dia e a diferença para ele. A anotação funciona todos os dias e tem até 280 caracteres, com contador.
- **Meta de peso:** junto do campo de peso fica um resumo da meta ("Meta 80,0 kg · faltam 3,2 kg", a barra de progresso e a previsão em uma frase, como "No ritmo atual, por volta de meados de fevereiro de 2027"). Ele acompanha a pesagem que está sendo digitada, e um toque abre a folha para **definir, editar ou remover** a meta: o peso desejado e, se quiser, uma data. Sem meta, aparece só o link **Definir meta de peso** (depois da primeira pesagem). A previsão completa fica no Relatório.
- **Resumo da semana:** no dia da pesagem, um cartão recolhido acima do formulário traz os **7 dias completos anteriores** (no domingo, de domingo a sábado). Aberto, mostra dieta, exercício, sono, refeições livres, passos, a média do sono e dos batimentos medidos pelo relógio e o peso de hoje contra a pesagem anterior, com a semana antes deles ao lado ("antes: 4 de 7 dias"). Os totais são sempre sobre os dias registrados, para um dia sem registro não virar falta. Precisa de pelo menos 3 registros na semana, pode ser dispensado e volta na semana seguinte.
- **Medidas corporais** (opcionais): cintura, quadril, peito, braço e coxa, em centímetros, com uma casa decimal (de 10 a 300). No dia da pesagem, o cartão **Peso** convida com **Adicionar medidas**; nos outros dias, o link **Registrar medidas** aparece junto do campo de peso; um dia que já tem medidas mostra sempre os campos, para corrigir. Cada campo lembra o último registro daquela medida ("última: 91,5 · 13/12") e mostra a variação ao digitar. **Onde medir** abre o guia de onde passar a fita em cada medida (medir sempre do mesmo jeito importa mais que o milímetro). Nenhuma medida é obrigatória, e elas são salvas com o registro do dia.
- **Botão de salvar fixo** na parte de baixo. Quando não há alterações, ele mostra "Tudo salvo".
- **Passos do dia:** um cartão no topo do formulário mostra os passos do dia escolhido, com anel de progresso até a meta (8.000 por padrão), quanto falta, **"Meta atingida"**, e, em uma linha, a fonte e a hora da última atualização ("Samsung Health · atualizado às 21:40"). Os passos vêm do [app Android](#app-android); no app sem permissão de leitura, o cartão vira o convite **Conectar Samsung Health** (ou leva à instalação/atualização do Health Connect). No site, sem nenhum passo sincronizado, nada aparece. Nos dias em que o relógio mediu os **batimentos**, uma linha do cartão diz a média ("72 bpm em média hoje · pico de 138 às 18:42"), e o toque nela abre o **dia hora a hora**. Quando nada do relógio chegou, o cartão diz isso e leva a [Conferir a ligação](#conferir-a-ligação-com-o-relógio).
- **Sono, exercício e peso do Samsung Health** (só no app Android, com as permissões conectadas em Ajustes): assim que os dados do dia chegam, o app **preenche sozinho os campos vazios**: a faixa de sono, o tipo e os minutos de exercício e, quando há pesagem no dia, o peso. Cada campo preenchido assim ganha a etiqueta **Samsung Health**, e uma linha abaixo dos passos diz o que foi preenchido e mostra os números do relógio (ex.: "sono 7 h 12 · caminhada 35 min"). O que você escolheu ou digitou e o que já está gravado no dia **nunca mudam**; mexer num campo tira a etiqueta e ele não é mais preenchido naquele dia, nem depois de reabrir o app. Nada é salvo sozinho: os valores entram no registro quando você toca em Salvar. Um formulário só com valores preenchidos assim não conta como alteração sua (na virada do dia, ele passa para o novo dia). Se os dados mudam com o app aberto (volta de um treino), os campos ainda preenchidos pelo Samsung Health acompanham.

### 📋 Histórico

Registros do mais recente para o mais antigo, em um cartão por mês, com o ícone de cada hábito na cor dele. Tocar em um registro abre o dia para edição. **Editar**, no alto, mostra uma lixeira por dia; ela exclui o registro na hora e mostra um aviso com **Desfazer** por cerca de 9 segundos (o tempo pausa com o ponteiro ou o foco no aviso), que restaura o registro exatamente como era (também offline).

Os passos do dia aparecem logo depois da dieta (com ✓ quando a meta foi batida), e os [hábitos personalizados](#hábitos-personalizados) do dia, depois dos fixos. O peso vem por último, e a anotação do dia fica embaixo do registro, em até duas linhas; quando não cabe, um toque nela mostra o texto inteiro.

O seletor **Lista | Calendário** troca a lista por um **calendário do mês**: dourado quando seguiu a dieta, rosa com ✕ quando não, ponto coral nos dias com refeição livre e anel no dia de hoje. Tocar num dia mostra os hábitos registrados e os passos (também nos dias sem registro), com os botões **Editar** ou **Registrar este dia**. Abaixo da grade fica o resumo do mês (ex.: "Dieta cumprida em 18 de 25 dias", com as refeições livres e os dias sem registro). A grade também funciona pelo teclado (setas, Home/End e Page Up/Page Down).

### 📊 Relatório

Quatro abas, que também trocam pelo teclado (setas, Home e End) e ficam à vista ao rolar: **Resumo**, **Dia a dia**, **Corpo** e **Longo prazo**. O **período** (7, 14, 30 ou 60 dias, ou todo o histórico) aparece só nas abas em que muda alguma coisa. A aba e o período escolhidos continuam os mesmos ao sair do Relatório e voltar, até o app ser aberto de novo. Uma aba sem nada para mostrar diz o que falta registrar.

**Resumo**

- **Aderência às metas:** anéis com o percentual de dias na dieta, com sono ≥ 6 h, com exercício e com estudo.
- **Destaques:** sequência atual comparada ao recorde (com comemoração quando ela o iguala), dieta por dia da semana e até 4 padrões automáticos do período, em frases curtas (ex.: "Nos dias com exercício você cumpre a dieta 82% das vezes, contra 54% sem."). Com passos sincronizados, um dos padrões compara a dieta nos dias em que a meta de passos foi batida com os outros.
- **Números principais:** dias registrados no período, exercício médio, estudo médio e refeições livres por semana ("—" quando o período não tem dados para a conta).
- **Refeições livres por semana:** últimas 6 semanas, com destaque quando o limite (2 por padrão, ajustável) é ultrapassado.
- **Levar daqui**, no fim da aba:
  - **Resumo para o médico:** 3, 6 ou 12 meses só em números (peso, medidas, atividade física, passos, média dos batimentos e do sono medidos pelo relógio, e alimentação), na tela e como texto para compartilhar ou copiar. Ficam de fora as anotações, a descrição das refeições livres, as fotos e o registro privado; testes automáticos conferem que esse código não tem acesso às fotos nem ao registro privado.
  - **Exportar dados:** o CSV do período, com prévia dos 5 registros mais recentes. Veja [Exportação CSV](#exportação-csv).

**Dia a dia**

- **Sono por dia:** gráfico com cores por faixa e rolagem horizontal, com a distribuição das noites por faixa no mesmo cartão.
- **Estudo:** a distribuição dos dias por faixa de horas.
- **Exercício por dia:** os minutos de cada dia, com cor e textura por tipo.
- **Sono medido pelo relógio:** a média por noite, a hora média de dormir (e quanto ela varia) e a de acordar, uma barra por noite, as fases da última noite (profundo, REM e leve), a média dos batimentos dormindo e a diferença na média do dia depois de noites com menos de 6 h. É separado da faixa de sono informada no Registrar e só aparece quando há noite medida no período.
- **Passos por dia:** barras em azul claro nos dias com a meta batida e em azul escuro nos outros, com a meta numa linha tracejada dourada, a média por dia e os dias na meta (ex.: "8 de 14"). Só aparece quando há passos no período.

**Corpo**

- **Peso:** peso atual, variação desde a pesagem anterior, variação no período, **ritmo** (ex.: "−0,3 kg por semana"), mínimo, máximo e a **próxima pesagem** (ex.: "domingo"). O gráfico de linha se adapta à frequência das pesagens do período: com pesagens semanais ou espaçadas, mostra os pontos ligados e uma reta de **tendência**; com pesagens quase diárias, mantém a **média móvel de 7 dias**. Só aparece quando há alguma pesagem no período; com uma só, mostra os números sem o gráfico.
- **Batimentos do dia:** o painel de um dia, com setas para os outros: a média, o **pico com a hora**, a hora mais calma, a comparação com as duas semanas anteriores e um gráfico das 24 horas (a média, a mínima e a máxima de cada hora). Os **exercícios que o relógio registrou** aparecem no horário deles, cada um com a média e o pico, sem precisar anotar nada. O mesmo painel abre pela linha dos batimentos no Registrar.
- **Quando o coração acelera:** o dia típico do período, hora a hora (a partir de 3 dias com o detalhe), a hora que costuma acelerar e a que costuma sossegar, e o **pico médio e o maior em cada tipo de exercício**.
- **Batimentos:** a média do período, a menor e a maior média diária, o **maior pico com o dia e a hora**, em que parte do dia ele costuma vir e um gráfico de linha por dia, com o que o relógio mediu (só no app Android, com a permissão conectada; depois de sincronizados, aparecem também no site). São só os números: o app não diz se um valor é bom ou ruim. Só aparece quando há medida no período.
- **Meta de peso:** o peso desejado, quanto falta, o progresso desde o ponto de partida e a **previsão** de quando a meta seria alcançada no ritmo recente, sempre como um período ("por volta do fim de março de 2027", "Faixa provável: entre 12/03 e 03/04"), nunca um dia exato. O gráfico mostra as pesagens, a tendência, o caminho previsto com a **faixa provável** abrindo em leque, a linha da meta e as marcas de hoje e da data desejada. O app diz cada situação como ela é: poucas pesagens ("Ainda sem previsão", com o que falta), peso parado, peso se afastando da meta, meta atingida, pesagens antigas demais. Com data desejada, diz se o ritmo chega a tempo e, se não, o **ritmo que seria preciso**; um ritmo acima de 1% do peso por semana ganha um aviso curto, sem sermão. Usa todas as pesagens, não só as do período escolhido. Sem meta, o cartão convida a definir uma. Veja [as regras da previsão](#regras-de-cálculo-dos-relatórios).
- **Medidas:** o valor atual de cada medida corporal, a variação **desde o registro anterior** e **desde o primeiro**, e o gráfico da medida escolhida (um toque na lista troca a medida). Também usa todos os registros. Só aparece quando há alguma medida.

**Longo prazo**, sempre com o histórico inteiro

- **Índice de rotina:** um número por mês em **base 100**, como um índice econômico: 100 é a média dos 3 primeiros meses fechados. Combina dieta (40%), exercício (20%), sono (20%), passos (10%) e estudo (10%); o peso corporal não entra. Mostra a variação no mês, no ano e em 12 meses, o gráfico, quanto cada hábito puxou o índice e, em **Como é calculado**, a metodologia. O mês corrente é uma prévia, e um mês com menos de 10 dias registrados (ou menos da metade dos dias) fica sem índice: nada é interpolado.
- **Evolução:** todo o histórico. **Meses** compara mês com mês (dieta, exercício, sono, passos, estudo, refeições livres ou peso), **Anos** põe o mesmo período de dois anos lado a lado, e **Retrospectiva** resume cada ano: totais, maior sequência, evolução do peso, melhor mês e mês mais difícil. Períodos com poucos registros aparecem, mas não são comparados.
- **Registro privado:** o resumo do ano. Fica só nesta aba, longe do que se mostra numa consulta. Veja [Registro privado](#-registro-privado).

**Compartilhar com o(a) nutricionista:** o botão **Compartilhar**, ao lado do título, abre uma folha com a prévia de uma **imagem do resumo** do período escolhido (PNG preto e dourado, 1080 × 1350, pronta para o WhatsApp) e as opções **Copiar texto** (um resumo curto, com emojis e quebras de linha) e **PDF com gráficos**. O mesmo PDF está em **Levar daqui → PDF para nutricionista**: o que foi bem, onde mais escapou, peso, rotina, o que se repete nas anotações e a tabela dos dias. Detalhes em [Compartilhar o resumo](#compartilhar-o-resumo).

### ⚙️ Ajustes

A engrenagem do cabeçalho abre um **menu curto**, com sete linhas. Cada linha mostra a situação atual em uma frase (em laranja ou vermelho quando algo pede atenção) e abre a sua própria página. **Voltar**, na tela ou no botão e gesto do Android, vai da página para o menu, na linha de onde você saiu, e do menu para a aba de origem.

- **Conta:** com o login ligado, mostra o e-mail conectado, o botão **Sair** (com confirmação; os dados continuam no aparelho) e a proteção do banco: "Seus dados estão protegidos" ou, se o banco ainda aceitar acesso sem login, o aviso "Seu banco ainda está aberto", com três botões em ordem (**Copiar regras**, **Abrir o Firebase** e **Conferir**) e o texto das regras recolhido em **Ver regras**. Sem a chave de API, um cartão curto explica o que falta. Veja [Login e proteção dos dados](#login-e-proteção-dos-dados).
- **Metas e peso:** refeições livres por semana (0 a 7, padrão 2), usada no relatório, e dias de exercício por semana (0 a 7, padrão sem meta). Com uma meta de exercício, a faixa da semana mostra o progresso da semana. As metas ficam no Firebase, valem em todos os aparelhos e também funcionam offline. Na mesma página fica o **dia da pesagem**, escolhido nos botões D S T Q Q S S (um só; padrão domingo). É o dia em que o peso aparece em destaque em Registrar e o que o relatório mostra como próxima pesagem. Fica no Firebase, como as metas. A linha **Meta de peso** mostra a meta atual e abre a mesma folha de Registrar e do Relatório para definir, editar ou remover. A seção **Meus hábitos** cria, edita e arquiva os [hábitos personalizados](#hábitos-personalizados).
- **Passos e lembretes:** meta diária de passos (1.000 a 30.000, de 500 em 500, padrão 8.000) e o **Lembrete de caminhada** (desligado por padrão). Ligado, ele mostra o plano: dias da semana (botões D S T Q Q S S; padrão segunda, quarta e sexta), horário (padrão 18:00) e **Só se eu ainda não bati a meta** (ligado por padrão), com a linha "Próximo lembrete: quarta, 18:00". Meta e plano ficam no Firebase, como as outras metas, e o app Android reagenda os lembretes sempre que eles mudam. No app, ligar o lembrete pede antes a permissão de notificações, e a página mostra a situação do Health Connect e das notificações, com os botões para conceder ou abrir os ajustes. No site, um cartão convida a instalar o app Android (os passos e os lembretes só funcionam nele). No app, a linha **Dados do relógio** mostra quais dados do Samsung Health estão conectados (sono, exercício, batimentos e, opcional, peso) e o botão **Conectar**, que pede só o que falta; a linha do Samsung Health lista os tipos conectados ("Conectado · passos, sono, exercício e batimentos").
  - **Lembrar de registrar o dia** (desligado por padrão): ligado, mostra o horário (padrão 21:00) e a linha "Próximo lembrete: hoje, 21:00" (ou "amanhã… · hoje já está registrado"; no dia da pesagem, "· dia de pesagem"). Fica no Firebase, sincronizado campo a campo como o plano de caminhada. No app, ligar pede antes a permissão de notificações.
- **Aparência:** o **tema**, em três cartões com o retrato de cada um (escuro, preto e dourado, que é o padrão; claro, branco e dourado; ou automático, que acompanha o aparelho; tocar escolhe na hora), e a **vibração ao tocar** (ligada por padrão), ao salvar, excluir e alternar opções. Os dois valem só para o aparelho. No app Android a vibração é o retorno tátil do sistema, que segue o ajuste de vibração do celular; no site, só funciona em navegadores com suporte (Android).
- **Segurança e privacidade:** no app Android, **Bloquear o app** com a digital, o rosto ou o bloqueio de tela do celular, o tempo para **bloquear de novo** (imediatamente, 1 minuto ou 5 minutos) e **Ocultar nos apps recentes**, que também bloqueia capturas de tela. Vale só para o aparelho. Veja [Bloqueio do app](#bloqueio-do-app). A mesma página, também no site, tem o [registro privado](#-registro-privado).
- **Backup e fotos:** o **backup completo** em um arquivo .zip (registros, passos, metas, fotos e registro privado), **Importar backup**, o **lembrete de backup** e, recolhidas em **Outras exportações**, o backup só em JSON, o zip só das fotos e o CSV de todo o histórico. Veja [Backup completo](#-backup-completo). A importação valida o arquivo (tipos, faixas, peso de 30 a 300 kg, medidas de 10 a 300 cm, anotação de até 280 caracteres e nomes de campo aceitos pelo Firebase), mostra uma prévia (novos, que vão substituir e iguais), pede confirmação e grava registro a registro, **sem nunca excluir** o que não está no arquivo. Como há um registro por dia, a correspondência é pela data: um registro do backup substitui o do mesmo dia (que mantém o seu `id`), a menos que o daqui tenha sido alterado depois do backup, e nunca move um registro para outro dia. Se o arquivo tiver dois registros no mesmo dia, entra só o mais recente, e a prévia avisa. Os passos do backup também voltam pela data: entram só os dias novos ou com outro total, e um total lido depois do backup fica. Com os batimentos é igual.
  - **Backup no Google Drive:** guarda sozinho uma cópia das fotos de progresso e do registro privado numa pasta oculta do app no seu Google Drive. Tem **Conectar**, a situação em palavras simples ("Tudo salvo no Drive · há 2 min", "Enviando 3 de 12 fotos", "Sem conexão: tento de novo depois", "Toque para reconectar"), **Sincronizar agora** e **Desconectar**, que pergunta se a cópia do Drive fica ou é apagada. Vem desligado: enquanto o projeto no Google Cloud não estiver configurado, a seção mostra só o que falta. Veja [Backup no Google Drive](#backup-no-google-drive).
  - **Fotos de progresso:** quantas fotos estão no aparelho, o espaço usado e o aviso de que elas se perdem sem backup.
- **Sobre:** estado da sincronização, alterações pendentes, ID de usuário e versão do app. No app Android, a linha mostra a versão instalada e o build, e **Procurar atualização** confere na hora se saiu uma versão nova (veja [Atualizações do app](#atualizações-do-app)).

### 📷 Fotos de progresso

Duas fotos por dia, **de frente** e **de lado**, sempre nas mesmas poses, para comparar o corpo ao longo do tempo.

- **Uma vez a cada duas semanas:** o cartão **Fotos de progresso**, no fim do formulário do Registrar, convida no dia da pesagem mais perto de 14 dias depois das últimas fotos. Entre um par e outro ele é só uma linha, com a data das próximas e **Tirar agora**. Na hora, tem um quadro para cada pose. Num dia sem fotos, os dois são baixos, em uma linha, com a silhueta da pose e **Tirar foto**; com foto, crescem para a miniatura, que abre a foto inteira com **Refazer** e **Excluir** (com confirmação). As fotos são gravadas na hora, sem depender do botão de salvar, e valem para o dia escolhido na faixa da semana (hoje ou dias passados, nunca futuros).
- **Poses e dicas:** **Como tirar** mostra as duas silhuetas (de frente: em pé, pés na largura dos ombros e braços um pouco afastados; de lado: de perfil, braços relaxados e olhando para a frente) e as dicas para as fotos saírem sempre iguais: mesmo lugar e mesma luz, celular na altura do peito a uns 2 metros, corpo inteiro no quadro, mesma roupa e mesmo horário (de manhã, em jejum).
- **Câmera do app:** tela cheia com a silhueta da pose por cima da imagem, câmera frontal por padrão (com botão para trocar), **temporizador** (sem, 3 s ou 10 s; padrão 10 s) com contagem em números grandes, bipe a cada segundo e vibração no disparo, e o **Fantasma**, que sobrepõe a foto anterior da mesma pose para alinhar. Depois do disparo: **Usar foto** ou **Tirar outra**; depois da de frente, o app oferece a de lado. A foto da câmera frontal é guardada espelhada, como aparece na tela. A câmera é desligada ao sair da tela e quando o app vai para o segundo plano.
- **Sem a câmera do app** (permissão negada ou navegador sem suporte): depois do guia de poses, **Abrir a câmera do celular** ou **Escolher da galeria**.
- **Histórico → Fotos:** linha do tempo por mês, com a frente e o lado de cada dia. Tocar abre a foto; as setas do teclado, os botões ou o deslize passam pelos dias. No alto fica o **Antes e depois**: duas datas (por padrão, a primeira foto e a mais recente), um divisor que desliza sobre as duas fotos (também pelo teclado), a opção **Lado a lado**, **Frente | Lado** e os dias entre as fotos.
- **As fotos ficam no aparelho.** São fotos do corpo, e o banco do app é aberto: por isso elas não vão para o Firebase e não entram no registro do dia, nos ajustes, no backup em JSON nem no CSV. Ficam no IndexedDB do navegador (banco `diet-photos`), reduzidas para até 1600 px no maior lado (JPEG), com uma miniatura de 320 px. No app Android, as fotos ficam fora do backup automático do Google na nuvem, que tem limite de 25 MB por app (veja [Backup automático do Android](#backup-automático-do-android)). Um teste unitário e os testes de ponta a ponta conferem que o código das fotos não fala com a rede e que nenhuma requisição leva dados de foto. Para guardá-las em outro lugar, faça o [backup completo](#-backup-completo) ou ligue o [backup no Google Drive](#backup-no-google-drive), que é opcional, vem desligado e envia as fotos só para o Drive da sua própria conta.
- **Backup das fotos:** as fotos vão no **backup completo** de **Ajustes → Backup e fotos**, junto de todo o resto. **Se o app for desinstalado ou os dados dele forem limpos, as fotos se perdem**, a menos que o [backup no Google Drive](#backup-no-google-drive) esteja ligado: faça o backup de vez em quando e guarde o arquivo em outro lugar. Na mesma página ficam a quantidade de fotos e o espaço usado. Quem quiser só as fotos tem **Exportar fotos (.zip)** em **Outras exportações**: um JPEG por foto (`AAAA-MM-DD_frente.jpg`, `AAAA-MM-DD_lado.jpg`), que abre em qualquer descompactador. A importação **só acrescenta** as fotos que faltam: nunca apaga nem substitui.

### Diário de refeições

Fotos do que você comeu, sem digitar nada, para rever depois e mostrar à nutricionista. O app só guarda e mostra as fotos: não conta calorias nem lê o que está no prato.

- **Um toque:** a linha **Refeições** do Registrar tem a câmera e as miniaturas do dia. A câmera traseira abre direto; fotografou, a foto fica guardada com a hora e a tela fecha, sem formulário e sem depender do botão de salvar. Também dá para escolher da galeria. São até 8 fotos por dia, de hoje ou de dias que já passaram.
- **Depois, se quiser:** tocar na miniatura abre a foto inteira, com o tipo (**Café**, **Almoço**, **Lanche** ou **Jantar**, já sugerido pela hora), uma legenda curta opcional e **Excluir**, que não pergunta e oferece **Desfazer**.
- **Histórico:** o cartão do dia mostra quantas refeições têm foto. Em **Fotos**, o seletor **Corpo | Refeições** troca entre as fotos de progresso e o diário: os dias em ordem, as fotos de cada um em grade e um visualizador que passa de uma refeição à outra (botões, setas do teclado ou deslize).
- **Compartilhar o dia:** no visualizador ou no dia, monta uma imagem só com as refeições daquele dia (hora, tipo e legenda) e abre o compartilhamento do sistema; no navegador sem compartilhamento de arquivos, a imagem é baixada. É o único caminho pelo qual essas fotos saem do app sem ser por um backup, e só acontece por um toque seu.
- **Onde ficam:** só no aparelho, em um banco só delas no IndexedDB (`diet-meals`, separado do das fotos de progresso), reduzidas para até 1280 px no maior lado (JPEG), com uma miniatura. Não vão para o Firebase e não entram no registro do dia, no backup em JSON nem no CSV.
- **Backup:** vão no [backup completo](#-backup-completo), na pasta `refeicoes/`, e, com ele ligado, no [backup no Google Drive](#backup-no-google-drive). A importação só acrescenta as que faltam. Um backup feito antes de existir o diário continua sendo importado. Um backup **com refeições** precisa de uma versão do app que tenha o diário: uma versão anterior recusa o arquivo inteiro na conferência, sem alterar nada no aparelho.
- **Ajustes → Backup e fotos:** quantas fotos são de progresso, quantas são de refeições e o espaço usado. **Apagar fotos de refeições** tem confirmação e não mexe nas fotos de progresso.
- **Travas:** [`src/lib/meals-privacy.test.js`](src/lib/meals-privacy.test.js) falha se o código das refeições passar a falar com a rede, se o que fala com o Firebase passar a conhecê-las ou se o compartilhamento do dia alcançar as fotos de progresso ou o registro privado. Os testes de ponta a ponta conferem que nenhuma requisição leva dados do diário.

### 🔒 Registro privado

Um registro à parte, com o nome e o ícone que você escolhe (padrão: "Privado"), para marcar os dias de algo que só interessa a você. **Fica só neste aparelho. O backup leva junto.** Não vai para o Firebase e não entra no resumo compartilhado, no PDF nem no CSV. Com o [backup no Google Drive](#backup-no-google-drive) ligado (opcional), uma cópia fica também na pasta oculta do app no seu Drive, e as telas passam a dizer isso.

- **Registrar:** uma linha depois dos hábitos (ícone, nome e interruptor) marca ou desmarca o dia escolhido (nunca um dia futuro). Grava na hora, sem depender do botão de salvar. No primeiro uso, pergunta uma vez o nome e o ícone.
- **Relatório → Longo prazo:** o cartão "{nome} em {ano}" mostra os dias marcados no ano inteiro (não segue o período escolhido), as barras por mês, a média por mês e o último dia, e abre o **Histórico privado**: a grade do ano (toque num dia para marcar ou desmarcar, com Desfazer), os dias por mês e por dia da semana, o ritmo (médias, maior sequência de semanas seguidas, maior intervalo), a comparação com o ano anterior e os totais desde o início.
- **Calendário:** uma marca pequena nos dias marcados e uma linha no detalhe do dia.
- **Ajustes → Segurança e privacidade:** liga ou desliga o registro (desligado, ele some das telas e os dias continuam guardados), muda o nome e o ícone e tem a opção **Ocultar números no relatório** (os números só aparecem ao tocar em **Mostrar**).
- **Backup:** o backup completo (e o backup só em JSON) leva o registro numa seção própria do `backup.json` (`privateLog`), com um registro por data (`{ "on": true, "at": "…" }`, inclusive os dias desmarcados) e o nome e o ícone com a hora da escolha. Ao importar, vale o mais novo de cada dia e de cada escolha; nada é apagado, e os backups antigos, sem a seção, continuam valendo.

### Hábitos personalizados

Além dos hábitos fixos, dá para acompanhar até **6 hábitos seus**, de dois tipos: **sim ou não** (leitura, meditação) e **contagem**, com meta do dia, unidade e quanto cada toque soma (água: 8 copos, de 1 em 1).

- **Criar:** **Ajustes → Metas e peso → Meus hábitos**. Um toque numa sugestão (Água, Leitura, Meditação, Suplemento) já cria o hábito; **Novo hábito** abre a folha com nome, ícone e tipo. Tocar num hábito edita o nome, o ícone e a meta (o tipo não muda depois de criado). **Arquivar** pede confirmação, tira o hábito do Registrar e não apaga nada: os dias marcados continuam no Histórico, e **Reativar** o traz de volta.
- **Registrar:** um cartão baixo, depois dos hábitos fixos, com um chip por hábito. Um toque marca o "sim ou não"; na contagem, cada toque soma ("5/8") e o **−** desfaz um toque. Sem nenhum hábito, sobra a linha **Criar um hábito**.
- **Quando grava:** num dia **já registrado**, cada toque é gravado **na hora**, no próprio registro do dia e pela mesma fila de envio (funciona offline), sem passar pelo botão de salvar nem mexer no que estiver por salvar no formulário. Num dia **ainda sem registro**, os toques ficam guardados no aparelho (`diet-habit-draft`, sobrevivem a fechar o app) e entram no registro quando o dia é salvo, e o cartão avisa: criar o registro sozinho marcaria a dieta e calaria o lembrete do dia. Se o registro desse dia chegar de outro aparelho, o que estava guardado aqui e ele não tem entra nele.
- **Histórico:** os hábitos do dia aparecem na lista, com o ícone de cada um ("Água 8/8 ✓", "Leitura"), e no detalhe do dia do calendário. Os arquivados continuam aparecendo nos dias em que foram marcados.
- **Relatório → Dia a dia:** o cartão **Meus hábitos** mostra, para cada hábito ativo, em quantos dias registrados do período ele foi cumprido (numa contagem, os dias com a meta batida, e a média por dia). Os dias de antes da criação do hábito não contam como falta.
- **CSV e backup:** cada hábito com algum valor nos dias exportados ganha uma coluna no fim do CSV. O backup leva as definições (nas metas) e os valores (nos registros); ao importar, os hábitos que o aparelho não tem entram junto, mesmo sem "usar as metas do backup".
- **O que não muda:** o anel do dia, a sequência na dieta, o índice de rotina e o resumo para o médico não consideram os hábitos personalizados.
- **No código:** [`src/lib/habits.js`](src/lib/habits.js) tem as regras (validação, limites, toque, resumos, colunas do CSV) e [`src/components/habits/`](src/components/habits) as telas. As regras do banco não mudam: elas liberam o nó inteiro do usuário para a conta dele, sem validar campo a campo.

### 💾 Backup completo

Um arquivo só com tudo o que o app guarda, para trocar de celular ou reinstalar o app sem perder nada. Os registros (com o peso, a anotação e as medidas corporais), os passos, os batimentos, o sono medido e as metas (inclusive a meta de peso) também ficam na nuvem; **as fotos e o registro privado só existem no aparelho**, e é este arquivo que os leva.

- **Fazer o backup:** **Ajustes → Backup e fotos → Fazer backup completo (.zip)**. No navegador, o arquivo é baixado. No app Android, ele é gravado na pasta de cache do app e entregue à folha de compartilhamento do sistema: escolha **Salvar no Drive** (ou Arquivos, ou outro destino). O app não envia o arquivo a lugar nenhum por conta própria.
- **O arquivo** se chama `diet-tracker-backup-AAAA-MM-DD.zip` e abre em qualquer descompactador:

  | Item                                                        | O que é                                                              |
  | ----------------------------------------------------------- | -------------------------------------------------------------------- |
  | `backup.json`                                               | Registros, passos, batimentos, sono, metas e registro privado (JSON) |
  | `fotos/AAAA-MM-DD_frente.jpg` e `fotos/AAAA-MM-DD_lado.jpg` | As fotos de progresso, um JPEG por foto                              |
  | `fotos/manifest.json`                                       | O índice das fotos (data, pose, hora em que foi tirada, tamanho)     |
  | `refeicoes/AAAA-MM-DD_HHMMSS_xxxx.jpg`                      | As fotos do diário de refeições, só quando há alguma                 |
  | `refeicoes/manifest.json`                                   | O índice das refeições (dia, hora, tipo, legenda, tamanho)           |
  | `LEIA-ME.txt`                                               | Como restaurar                                                       |

- **Restaurar:** **Ajustes → Backup e fotos → Importar backup**. Uma importação só aceita o backup completo, o backup em JSON de versões anteriores e o zip só das fotos. Antes de gravar, o app mostra em um diálogo tudo o que vai mudar (registros novos, atualizados e iguais; fotos novas e fotos que já estão no aparelho; o que muda no registro privado) e só aplica depois da confirmação. As regras de sempre continuam: importar **nunca exclui** fotos nem registros, e o registro privado é mesclado dia a dia, valendo o mais novo.
- **Arquivo quebrado ou adulterado:** o arquivo vem de fora, então é conferido inteiro antes de qualquer mudança. Só entram os nomes que o app escreve (nada de `..`, caminho absoluto, outra pasta ou outro tipo de arquivo), há limite para a quantidade de itens (60.000) e para o tamanho de cada um (40 MB por foto, 5 MB para o `backup.json`), o CRC de cada item é verificado e cada foto precisa ser um JPEG. Qualquer problema recusa o arquivo inteiro, com uma mensagem que diz o motivo, e **nada é alterado no aparelho**. Se uma foto falhar no meio da gravação, as que já tinham entrado são desfeitas. Por isso, um zip de fotos remontado à mão, com outros nomes ou pastas, não é aceito: use o arquivo como o app exportou.
- **Memória:** um ano de fotos pode passar de 200 MB. O zip é montado em partes, lendo uma foto por vez, e a importação lê um item por vez; o arquivo nunca é carregado inteiro.
- **Lembrete de backup** (só dentro do app, sem notificação do sistema): o aparelho guarda quando foi o último backup completo. Quando há fotos ou registro privado mais novos do que ele e o intervalo escolhido já passou, aparece um aviso no alto do **Registrar**, com **Fazer backup agora** e **Depois** (volta em 3 dias). Em **Ajustes → Backup e fotos**, a linha "Último backup completo: há 9 dias" mostra a situação, e **Lembrete de backup** escolhe o intervalo: toda semana (padrão), a cada 15 dias, todo mês ou nunca. Sem nada novo no aparelho, o aviso não aparece.
- **No app Android, toda exportação sai pela folha de compartilhamento:** a WebView do Android não baixa arquivos, então o backup completo, o zip só das fotos, o backup em JSON, o CSV (dos Ajustes e do Relatório) e os dados exportados pela tela de erro vão para a pasta de cache do app e, dali, para a folha de compartilhamento do sistema. No navegador, todos são um download. Como as exportações do app usam a mesma pasta, esvaziada no começo de cada uma, vale uma por vez: uma segunda, no meio da primeira, é recusada com um aviso.
- **No código:** [`src/lib/full-backup.js`](src/lib/full-backup.js) grava, confere e restaura o arquivo; [`src/lib/backup-reminder.js`](src/lib/backup-reminder.js) tem a regra do lembrete em uma função pura, `shouldRemindBackup({ now, lastBackupAt, interval, snoozedUntil, deviceData, cloudCovered })`. O `cloudCovered` vem do [backup no Google Drive](#backup-no-google-drive): com ele ligado e em dia, o aviso fica quieto. Os testes de privacidade conferem que esses módulos não falam com a rede.

### Trocar de celular

**Ajustes → Backup e fotos** abre com o quadro **Seus dados**, que diz em duas linhas onde cada coisa está: os registros, passos, batimentos e metas ("Na nuvem, na sua conta", com "Tudo enviado" ou "3 alterações esperando internet") e as fotos com o registro privado ("No Google Drive, atualizado há 5 min", "Backup em arquivo há 12 dias" ou "Só neste aparelho: sem cópia"). Quando falta algo, a linha fica em tom de aviso e traz o botão que resolve. A linha **Backup e fotos** do menu de Ajustes repete o resumo.

- **No celular antigo:** no mesmo quadro, **Trocar de celular → Preparar a troca**. Um toque envia o que estava na fila, confere se a nuvem recebeu e, se houver fotos ou registro privado fora do Google Drive, gera o [backup completo](#-backup-completo) para guardar (folha de compartilhamento no app, download no site). Com o Drive conectado e em dia, nenhum arquivo é pedido. O resultado mostra um item por linha, com o que ficou pronto e o que falta; sem internet, o backup gerado leva também o que ainda não subiu.
- **No celular novo:** instale o Áureo, entre com a mesma conta (a folha mostra o e-mail) e traga as fotos, importando o arquivo ou conectando o Google Drive. **Enviar para mim** (no site, **Copiar estas instruções**) manda os três passos para onde você quiser.
- **Boas-vindas:** ao entrar num aparelho sem nada guardado, se a nuvem trouxer registros, uma folha aparece uma única vez: "Seus dados voltaram: 44 dias registrados, desde novembro de 2026", com **Trazer fotos e registro privado** e **Agora não**. Conta nova e vazia não vê a folha, e ela espera a pergunta "Abrir com a digital?" terminar.
- **Fotos que não vieram junto:** o [backup automático do Android](#backup-automático-do-android) devolve os registros e os ajustes no celular novo, mas não as fotos. O app lembra quantas fotos guardava; se abrir sem nenhuma, avisa uma vez ("O app guardava 12 fotos e agora não tem nenhuma") e oferece trazê-las do arquivo ou do Google Drive. Com o Drive já ligado, ele mesmo as traz, sem aviso. Quem exclui as próprias fotos não vê nada.
- **No código:** as regras ficam em funções puras de [`src/lib/data-safety.js`](src/lib/data-safety.js); a tela, em [`src/components/safety/`](src/components/safety). O formato do backup e a sincronização com o Drive não mudam.

### Outros detalhes

- Visual **preto e dourado**. Cada hábito tem uma cor própria (dieta em dourado, exercício em azul, sono em violeta, estudo em verde-água, refeição livre em coral, peso em platina), com textos em contraste de pelo menos 4,5:1 e cores que continuam distintas para quem tem daltonismo vermelho-verde.
- Pode ser instalado na tela inicial do celular (ícone e manifesto próprios) e **abre mesmo sem internet**: um _service worker_ guarda o app no aparelho.
- Quando sai uma versão nova, aparece o aviso **"Nova versão disponível"**; ela só entra ao tocar em **Atualizar**.
- O indicador no canto superior direito mostra se está tudo sincronizado, se há envio pendente, se o app está offline ou se o banco negou o acesso à conta. Tocar nele sincroniza na hora.
- **Cabeçalho do dia**, no alto do Registrar: a data, o título ("Hoje"), o progresso em uma frase ("3 de 4 hábitos hoje", "Dia completo"), a sequência atual de dias na dieta e o **anel do dia**, com um arco por hábito, que se preenche a cada hábito marcado.
- **Movimento curto e com sentido:** a tela nova entra do lado para onde você foi, o indicador da navegação desliza até a aba, as folhas sobem de baixo, os números contam até o valor na primeira vez que aparecem, os anéis e gráficos do Relatório se desenham, e salvar mostra um visto dourado sem travar a tela. Nada passa de 350 ms, e com "reduzir movimento" ligado no aparelho tudo já aparece no lugar.
- Com o app aberto na virada do dia, "hoje" acompanha a data: o formulário que estava no dia anterior, sem alterações, passa para o novo dia.
- Um erro inesperado mostra uma tela de erro com **Recarregar** e a opção de exportar os dados do aparelho em JSON (no app Android, pela folha de compartilhamento), em vez de uma tela em branco.

## Tecnologias

| Camada             | Ferramenta                                                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI                 | [React 19](https://react.dev/)                                                                                                                      |
| Build / dev server | [Vite 8](https://vite.dev/) + `@vitejs/plugin-react`                                                                                                |
| Estilo             | [Tailwind CSS 4](https://tailwindcss.com/), fonte [Plus Jakarta Sans](https://fonts.google.com/specimen/Plus+Jakarta+Sans) servida pelo próprio app |
| Ícones             | [Lucide](https://lucide.dev/) (`lucide-react`)                                                                                                      |
| Gráficos           | [Recharts 3](https://recharts.github.io/)                                                                                                           |
| PWA / offline      | [`vite-plugin-pwa`](https://vite-pwa-org.netlify.app/) (Workbox)                                                                                    |
| Persistência       | [Firebase Realtime Database](https://firebase.google.com/docs/database) (API REST via `fetch`) + `localStorage`                                     |
| Backup no Drive    | [API do Google Drive v3](https://developers.google.com/workspace/drive/api) (REST via `fetch`), só na pasta oculta do app; opcional                 |
| Testes             | Executor nativo do Node (`node --test`) e [Playwright](https://playwright.dev/) contra um Firebase falso                                            |
| App Android        | [Capacitor 9](https://capacitorjs.com/) + plugin próprio em Kotlin (Health Connect e `AlarmManager`)                                                |
| Qualidade          | ESLint, Prettier e GitHub Actions (`.github/workflows/ci.yml`)                                                                                      |

Não há SDK do Firebase nem backend próprio: o app se comunica diretamente com o endpoint REST do banco.

## Estrutura do projeto

```
diet-tracker/
├── index.html                 # HTML de entrada e meta tags para celular
├── vite.config.js             # Vite, Tailwind e PWA (manifesto e service worker)
├── vercel.json                # Cabeçalhos de segurança e de cache na Vercel
├── capacitor.config.json      # App Android (Capacitor): id, nome, fundo e barras do sistema
├── android/                   # Projeto Android nativo, com o plugin DietNative em Kotlin
├── assets/icon.svg            # Fonte do ícone e da splash do app Android
├── scripts/                   # generate-icons.js (ícones do site, ícones e splash do Android) e pdf-fonts.py (fontes do PDF)
├── public/                    # Favicon, ícones do app e política de privacidade
├── tests/e2e/                 # Testes de ponta a ponta (Playwright), o Firebase falso e o Google Drive falso
├── docs/screenshots/          # Capturas usadas neste README
└── src/
    ├── main.jsx               # Ponto de entrada do React
    ├── App.jsx                # Layout, navegação, sincronização e avisos
    ├── config.js              # URL do Firebase, ID do usuário, chave de API do login, repositório das atualizações e ID de cliente do Google
    ├── cloud.js               # O login, o cliente do banco e a conferência da proteção, usados pelo app inteiro
    ├── app-lock.js            # O bloqueio do app deste aparelho, ligado ao app Android
    ├── first-steps.js         # Os primeiros passos deste aparelho: o que conferir ao abrir o app e se o cartão já foi encerrado
    ├── drive.js               # O backup no Google Drive deste aparelho: liga a sincronização aos acervos, ao Drive e à autorização
    ├── index.css              # Estilos globais: fundo preto com brilho dourado, foco e animações
    ├── theme.css              # Tema preto e dourado: escala gold, coral, superfícies e botões
    ├── light.css              # Tema claro (opcional): as mesmas cores, com texto escuro sobre branco e creme
    ├── palette.css            # Paleta de cores do Tailwind 3, mantida no Tailwind 4
    ├── native/                # Ponte com o app Android (index.js), validação dos dados (plan.js), respostas do bloqueio (lock.js) e canal do token do Drive (drive.js)
    ├── components/
    │   ├── AppLock.jsx        # Tela de bloqueio do app Android: fica acima de tudo, inclusive do login
    │   ├── AuthGate.jsx       # Com o login ligado, mostra a tela de login até alguém entrar
    │   ├── LoginScreen.jsx    # Tela de login: entrar, criar conta e pedir nova senha
    │   ├── AppMark.jsx        # Marca do app (o monograma Á) nas telas de login e de bloqueio
    │   ├── BrandGlyph.jsx     # Desenho do monograma, usado no cabeçalho, no login e na impressão
    │   ├── AccountSection.jsx # Página "Conta" dos Ajustes: sair e proteção do banco
    │   ├── WebLink.jsx        # Link para fora do app (no app Android, abre no navegador do sistema)
    │   ├── FirstStepsCard.jsx # Cartão "Primeiros passos" no topo do Registrar
    │   ├── LockOffer.jsx      # App Android: "Abrir com a digital?", logo depois de entrar
    │   ├── lock-toggle.js     # Ligar e desligar o bloqueio do app (Ajustes, primeiros passos e a pergunta do login)
    │   ├── use-log-reminder-toggle.js # Ligar e desligar o lembrete de registro (Ajustes e primeiros passos)
    │   ├── app-shortcuts.js   # App Android: atalhos do ícone (Registrar hoje, Fotos de progresso e Relatório)
    │   ├── AccessBanner.jsx   # Aviso de que o banco recusou o acesso da conta
    │   ├── OwnerGate.jsx      # Outra conta neste aparelho só entra se o banco a aceitar
    │   ├── HeldBanner.jsx     # Aviso de registros que sumiram da nuvem: enviar de novo ou excluir
    │   ├── EntryForm.jsx      # Aba Registrar
    │   ├── StepsCard.jsx      # Passos do dia no Registrar (ou o convite para conectar o Samsung Health)
    │   ├── DayHeader.jsx      # Cabeçalho do dia: data, título, progresso, sequência na dieta e o anel
    │   ├── DayRing.jsx        # Anel do dia: um arco por hábito, que se preenche ao marcar
    │   ├── SaveButton.jsx     # Botão de salvar, com o visto dourado logo depois de salvar
    │   ├── CountUp.jsx        # Número que conta até o valor na primeira vez que aparece
    │   ├── arrive.js          # Entrada animada de uma tela, do lado para onde a pessoa foi
    │   ├── sliding.js         # Posição do item escolhido, para um indicador deslizar até ele
    │   ├── ThemeCards.jsx     # Escolha do tema em três cartões com miniatura (Ajustes → Aparência)
    │   ├── theme-switch.js    # Troca de tema sem piscar (View Transitions, quando há)
    │   ├── BodyNotesCard.jsx  # Peso e anotação do formulário: dois botões que abrem os campos
    │   ├── WeighInCard.jsx    # Peso em destaque no dia de pesagem e o lembrete de pesagem atrasada
    │   ├── WeekSummaryCard.jsx # Resumo da semana no dia da pesagem
    │   ├── WeightField.jsx    # Campo de peso, usado nos dois cartões
    │   ├── NextWeighIn.jsx    # "Próxima pesagem: domingo", no Relatório
    │   ├── use-weigh-in.js    # Onde o campo de peso aparece no dia aberto (useWeighIn)
    │   ├── MeasuresSection.jsx # Medidas corporais no formulário: convite, campos e guia de onde medir
    │   ├── GoalSummary.jsx    # Resumo da meta de peso junto do campo de peso
    │   ├── GoalSheet.jsx      # Folha para definir, editar ou remover a meta de peso
    │   ├── use-weight-goal.js # Meta, pesagens e previsão para os componentes (useWeightGoal)
    │   ├── field-styles.js    # Classes dos campos de texto do formulário
    │   ├── WeekStrip.jsx      # Faixa com os 7 dias até hoje, acima do formulário
    │   ├── HistoryTab.jsx     # Aba Histórico: alterna entre lista, calendário e fotos
    │   ├── HistoryView.jsx    # Histórico em lista
    │   ├── EntryNote.jsx      # Anotação do dia no histórico (expande ao tocar)
    │   ├── CalendarHeatmap.jsx # Histórico em calendário mensal
    │   ├── ReportView.jsx     # Aba Relatório (carregada sob demanda): título, período e as quatro abas
    │   ├── report/            # As abas do relatório
    │   │   ├── ReportTabs.jsx # Barra de abas (tablist) e os painéis
    │   │   ├── report-choice.js # Aba e período escolhidos, guardados enquanto o app está aberto
    │   │   ├── SummaryTab.jsx # Resumo: aderência, destaques, números e refeições livres
    │   │   ├── DaysTab.jsx    # Dia a dia: sono, estudo, exercício e passos
    │   │   ├── BodyTab.jsx    # Corpo: peso, meta de peso e medidas
    │   │   ├── LongTermTab.jsx # Longo prazo: índice de rotina, evolução e registro privado
    │   │   ├── TakeAwayCard.jsx # "Levar daqui": PDF, resumo para o médico e exportação em CSV
    │   │   ├── NutritionPdf.jsx # PDF para nutricionista: período, prévia das páginas e compartilhar
    │   │   ├── PdfPage.jsx    # Uma página do PDF na tela, em SVG
    │   │   ├── EmptyReport.jsx # Relatório sem nenhum registro
    │   │   └── report-ui.jsx  # Peças comuns das abas (legendas, distribuição, linhas que abrem)
    │   ├── InsightsCard.jsx   # Card "Destaques" do relatório
    │   ├── DailyBarChart.jsx  # Gráfico de barras por dia
    │   ├── WeightChart.jsx    # Seção de peso do relatório
    │   ├── WeightGoalCard.jsx # Meta de peso no relatório: progresso, previsão e gráfico em leque
    │   ├── RoutineIndexCard.jsx # Índice de rotina (base 100) no relatório: variações, gráfico e metodologia
    │   ├── LongHistoryCard.jsx # Evolução no relatório: mês a mês, ano contra ano e retrospectiva
    │   ├── DoctorSummaryCard.jsx # Resumo para o médico, em Levar daqui (3, 6 ou 12 meses)
    │   ├── MeasuresCard.jsx   # Medidas corporais no relatório: histórico e variação de cada medida
    │   ├── ShareReport.jsx    # Botão "Compartilhar" do relatório e a folha com a prévia da imagem
    │   ├── UpdatePrompt.jsx   # Registro do service worker e aviso de nova versão (fora do app Android)
    │   ├── AppUpdateCard.jsx  # App Android: cartão "Nova versão disponível" (Registrar e Ajustes)
    │   ├── AppVersionRows.jsx # Ajustes → Sobre: versão instalada e "Procurar atualização"
    │   ├── app-update.js      # Estado do aviso de atualização para os componentes (useAppUpdate)
    │   ├── SettingsView.jsx   # Tela de Ajustes (carregada sob demanda): o menu ou a página aberta
    │   ├── SettingsMenu.jsx   # Menu de Ajustes: uma linha por página, com a situação atual
    │   ├── settings-pages.js  # As páginas de Ajustes (id e título)
    │   ├── use-protection.js  # Conferência da proteção do banco, para o menu e a página Conta
    │   ├── back-stack.js      # "Voltar" do Android fecha a tela do topo (fotos, diálogos, Ajustes)
    │   ├── BackupSection.jsx  # Backup nos Ajustes: backup completo, importação com prévia, lembrete e outras exportações
    │   ├── BackupReminder.jsx # Aviso "Hora de fazer um backup" no alto do Registrar
    │   ├── backup-export.js   # Exporta o backup completo e o zip das fotos (download ou compartilhamento)
    │   ├── export-sink.js     # Escolhe o destino do arquivo exportado: download na web, folha de compartilhamento no app
    │   ├── data-export.js     # Exporta o backup em JSON e o CSV pelo mesmo destino
    │   ├── use-backup.js      # Estado das exportações para os componentes (progresso, erro)
    │   ├── use-backup-reminder.js # Situação do lembrete de backup para os componentes (useBackupReminder)
    │   ├── DriveBackupSection.jsx # Seção "Backup no Google Drive" dos Ajustes: conectar, situação, sincronizar e desconectar
    │   ├── DrivePlace.jsx     # Texto de onde as fotos e o registro privado ficam (só no aparelho ou também no Drive)
    │   ├── use-drive-backup.js # Estado do backup no Drive para os componentes (useDriveBackup, useDriveCovered)
    │   ├── safety/            # Quadro "Seus dados", folha "Trocar de celular" e boas-vindas no aparelho novo
    │   ├── WalkSettings.jsx   # Passos, Samsung Health, notificações e lembrete de caminhada nos Ajustes
    │   ├── WeighInSettings.jsx # Seção "Peso" dos Ajustes (dia da pesagem e meta de peso)
    │   ├── SecuritySettings.jsx # Bloqueio do app nos Ajustes (só no app Android)
    │   ├── settings-ui.jsx    # Seções e linhas da tela de Ajustes
    │   ├── ConfirmDialog.jsx  # Diálogo de confirmação acessível do app
    │   ├── Stepper.jsx        # Seletor numérico −/+
    │   ├── WeekGoals.jsx      # Progresso da meta de exercício na faixa da semana
    │   ├── settings-context.js # Ajustes disponíveis para os componentes (useSettings)
    │   ├── steps-context.js   # Passos e integração com o app Android (useSteps, useStepsSync)
    │   ├── HeartDay.jsx       # Batimentos de um dia: painel do relatório e folha do Registrar
    │   ├── HeartHours.jsx     # Gráfico das 24 horas (dia escolhido e dia típico)
    │   ├── HeartPatternCard.jsx # Dia típico e pico em cada tipo de exercício
    │   ├── WatchLinkDialog.jsx # Conferir a ligação com o relógio
    │   ├── watch-days.js      # Batimentos e sono: leitura no app, nuvem e consulta sob demanda no relatório
    │   ├── use-today.js       # Data de hoje que acompanha a virada do dia (useToday)
    │   ├── ErrorBoundary.jsx  # Tela de erro com "Recarregar" e exportação dos dados do aparelho
    │   ├── Skeleton.jsx       # Silhueta da tela enquanto os dados ou uma aba carregam
    │   ├── photos/            # Fotos de progresso: cartão do Registrar, câmera, visualizador, linha do tempo, antes e depois
    │   ├── habits/            # Hábitos personalizados: chips do Registrar, seção e folha dos Ajustes, cartão do Relatório
    │   ├── meals/             # Diário de refeições: linha do Registrar, câmera, visualizador, linha do tempo e imagem do dia
    │   ├── ui.jsx             # Componentes visuais reutilizáveis (cartões, botões, anéis…)
    │   ├── theme.js           # Cores da marca, dos gráficos e de cada hábito, e ícones
    │   └── theme.test.js      # Contraste e distinção das cores (inclusive para daltonismo)
    └── lib/                   # Lógica sem interface, coberta por testes (*.test.js)
        ├── storage.js         # Firebase + cópia local + fila de envios pendentes
        ├── entries.js         # Normalização, um registro por dia e regra de exercício
        ├── http.js            # Requisições com tempo limite e erros que valem reenvio
        ├── app-update.js      # Aviso de atualização do app Android: consulta ao último release, versão e assinatura
        ├── auth.js            # Login (Firebase Authentication por REST): sessão e renovação do token
        ├── database.js        # Cliente do banco: monta os endereços e põe o token nas requisições
        ├── bank-check.js      # O banco está aberto ou protegido? Guarda a resposta e diz quando conferir de novo
        ├── first-steps.js     # Primeiros passos: quais se aplicam, quais estão feitos e quando mostrar o cartão
        ├── firebase-console.js # Links para o console do Firebase mostrados nos Ajustes
        ├── settings.js        # Ajustes: padrões, validação, Firebase + cópia local + reenvio
        ├── day-store.js       # Medidas diárias do Health Connect: Firebase + cópia local + fila (passos, batimentos e sono)
        ├── steps.js           # Passos: leitura do Health Connect, resumos
        ├── heart.js           # Batimentos: leitura do Health Connect, validação, resumos
        ├── heart-day.js       # Batimentos por hora: o dia, o dia típico e o pico nos exercícios
        ├── sleep.js           # Sono medido pelo relógio: noites, horários, fases e o coração dormindo
        ├── health-link.js     # Ligação com o relógio: onde os dados pararam e o que fazer
        ├── walk.js            # Plano de caminhada: dias da semana e próximo lembrete
        ├── backup.js          # Backup em JSON: exportação, validação e plano de mesclagem
        ├── full-backup.js     # Backup completo em .zip: gravação, conferência do arquivo e restauração
        ├── backup-reminder.js # Lembrete de backup: último backup, intervalo e a regra de quando avisar
        ├── drive-api.js       # Cliente da API do Google Drive (pasta oculta do app): o único módulo que fala com o Drive
        ├── drive-auth.js      # Autorização do Google: Google Identity Services no navegador, Google Play services no app
        ├── drive-merge.js     # Manifesto do backup no Drive, mesclagem por registro e plano de cada sincronização
        ├── drive-sync.js      # Sincronização com o Drive: quando roda, o que baixa, envia e apaga, e o estado para a tela
        ├── drive-status.js    # Textos da situação do backup no Drive
        ├── drive-prefs.js     # O que o aparelho lembra do backup no Drive: ligado e a última sincronização
        ├── data-safety.js     # Onde cada dado está, o roteiro da troca de celular e a regra das boas-vindas
        ├── haptics.js         # Vibração ao tocar (preferência do aparelho): retorno tátil do Android no app, navigator.vibrate no site
        ├── widget-data.js     # Dias recentes da dieta que o app manda ao widget Semana
        ├── day-progress.js    # Progresso do dia: hábitos cumpridos e a frase do cabeçalho
        ├── arrival.js         # De que lado a tela nova entra, pela ordem das abas
        ├── count-up.js        # Conta da animação dos números
        ├── app-lock.js        # Bloqueio do app: preferências do aparelho e regras de quando bloquear
        ├── photos.js          # Fotos de progresso: acervo no IndexedDB do aparelho, índice por dia e pose, comparação
        ├── photo-image.js     # Redução, JPEG e miniatura das fotos (canvas)
        ├── photo-archive.js   # Fotos dentro de um .zip: exportação, manifesto e importação que só acrescenta
        ├── meals.js           # Diário de refeições: acervo no IndexedDB (banco próprio), tipo sugerido pela hora, limite por dia
        ├── meals-image.js     # Redução das fotos de refeição (1280 px, JPEG) e miniatura
        ├── meals-archive.js   # Refeições dentro do backup completo: pasta refeicoes/, manifesto e importação
        ├── meals-drive.js     # Refeições no backup do Google Drive: índice refeicoes.json e o passo da sincronização
        ├── meals-share.js     # Imagem de "Compartilhar o dia": grade com hora, tipo e legenda (canvas)
        ├── zip.js             # Gravador de ZIP sem compressão e leitor com limites, com CRC-32
        ├── file-sink.js       # Destino de um arquivo gerado: download no navegador, compartilhamento no app Android (um por vez)
        ├── stats.js           # Filtros por período, médias, semanas, sequência, dados dos gráficos
        ├── weight.js          # Peso e anotação: validação, formatação, média móvel, tendência, resumo
        ├── photo-schedule.js  # Ritmo das fotos: a cada duas semanas, no dia da pesagem
        ├── nutrition-report.js # Números do PDF: o que foi bem, onde mais escapou, o que veio junto
        ├── note-themes.js     # Temas que se repetem nas anotações, por palavras, no próprio aparelho
        ├── pdf/               # Gerador do PDF: texto, desenho, gráficos, páginas, arquivo e as fontes embutidas
        ├── weighin.js         # Pesagem semanal: dia da pesagem, próxima pesagem e pesagem atrasada
        ├── brand.js           # Nome do app e o desenho da marca (o mesmo de assets/icon.svg)
        ├── long-term.js       # Histórico de longo prazo: números de cada mês e ano contra ano
        ├── history-view.js    # O que a tela de longo prazo mostra de cada mês e de cada ano
        ├── doctor-summary.js  # Resumo para o médico: seções e texto, sem anotações, fotos nem registro privado
        ├── routine-index.js   # Índice de rotina em base 100: nota do mês, encadeamento, variações e contribuições
        ├── retrospective.js   # Retrospectiva do ano: totais, sequências, melhor mês e índice
        ├── week-summary.js    # Resumo da semana: os 7 dias antes do dia da pesagem e a semana anterior
        ├── weight-goal.js     # Meta de peso: tendência, previsão com faixa provável, prazo, textos e dados do gráfico
        ├── measures.js        # Medidas corporais: as cinco medidas, validação, campos do formulário e histórico
        ├── habits.js          # Hábitos personalizados: definições, limites, valores do dia, resumos e colunas do CSV
        ├── habit-draft.js     # Toques nos hábitos de um dia ainda sem registro, guardados no aparelho
        ├── insights.js        # Recorde, dieta por dia da semana e padrões automáticos
        ├── calendar.js        # Grade do mês, navegação e rótulos acessíveis do calendário
        ├── dates.js           # Datas locais (AAAA-MM-DD)
        ├── csv.js             # Geração do CSV
        ├── report-summary.js  # Resumo do período para compartilhar: números, texto e linhas da tabela
        ├── share-card.js      # Imagem do resumo (PNG 1080 × 1350) desenhada no Canvas 2D
        ├── share.js           # Regras de envio: imagem e texto no app Android e no navegador
        ├── share-platform.js  # Plugins Share e Filesystem, Web Share, download e área de transferência
        ├── cx.js              # Junta classes CSS
        └── constants.js       # Opções dos campos e limite padrão de refeições livres
```

## Como executar

**Pré-requisitos:** Node.js 20.19 ou superior (o `.nvmrc` indica o 22) e npm.

```bash
npm install          # instala as dependências
npm run dev          # servidor de desenvolvimento em http://localhost:5173
npm test             # testes unitários
npm run test:e2e     # testes de ponta a ponta (Playwright, contra um Firebase falso)
npm run lint         # ESLint
npm run format       # formata o código com o Prettier (format:check só confere)
npm run build        # build de produção (pasta dist/)
npm run preview      # serve o build localmente
```

Na primeira vez, os testes de ponta a ponta precisam do Chromium do Playwright: `npx playwright install chromium`. Eles compilam o app três vezes: sem chave de API (login desligado) e sem ID de cliente do Google, para quase todos os testes; com chave e um Firebase Authentication falso, para os testes de login (`tests/e2e/auth.spec.js`); e com um ID de cliente de teste e um Google Drive falso, para os testes do backup no Drive (`tests/e2e/drive.spec.js`). Nenhum teste fala com o Google nem com o Firebase de verdade. O mesmo conjunto de verificações roda no GitHub Actions a cada _push_ e _pull request_.

O _service worker_ só é gerado no build: para testar o uso offline, use `npm run build` e `npm run preview`.

Para abrir no celular durante o desenvolvimento, use `npm run dev -- --host` e acesse o IP da máquina pela rede local.

> **Atenção:** `npm run dev` usa o mesmo banco do app publicado. Para testar sem mexer nos dados reais, aponte para outro banco ou outro usuário com as variáveis de ambiente abaixo.

## Configuração do Firebase

Os valores ficam em `src/config.js` e podem ser sobrescritos por variáveis de ambiente, em um arquivo `.env.local` (fora do Git) ou no painel da Vercel:

```bash
VITE_FIREBASE_DATABASE_URL=https://<seu-projeto>-default-rtdb.firebaseio.com
VITE_USER_ID=<seu-id>
```

Quem usar o mesmo `USER_ID` (por exemplo, o(a) nutricionista) verá os mesmos dados. Os registros ficam em `/users/{USER_ID}/entries/{id}` e os ajustes, em `/users/{USER_ID}/settings`.

As variáveis de ambiente facilitam trocar de banco, mas não escondem os valores: eles continuam visíveis no código publicado.

> ⚠️ **Segurança:** enquanto o login não estiver ligado e as regras do banco não forem publicadas, as requisições são feitas **sem autenticação**: qualquer pessoa que descubra a URL e o `USER_ID` pode ler, alterar ou apagar os dados. A seção seguinte mostra como fechar o banco.

## Login e proteção dos dados

O app tem login por **e-mail e senha** (Firebase Authentication, pela API REST, sem SDK). Com ele, as regras do banco passam a aceitar só a sua conta. São seis passos, nesta ordem; os três primeiros e os dois últimos são no [console do Firebase](https://console.firebase.google.com/).

1. **Ative o login por e-mail e senha.** No console, abra o seu projeto e vá em **Authentication** (no menu, dentro de "Criação"). Clique em **Vamos começar**, abra a aba **Método de login** (Sign-in method), escolha **E-mail/senha**, ligue a primeira chave (**Ativar**) e clique em **Salvar**. Deixe "Link do e-mail (login sem senha)" desligado.
2. **Copie a chave de API da Web.** Clique na engrenagem ao lado de "Visão geral do projeto" → **Configurações do projeto** → aba **Geral**. Copie o valor de **Chave de API da Web** (começa com `AIza`). Ela aparece depois que o Authentication é ativado.
3. **Ponha a chave no app.** Há dois jeitos:
   - variável de ambiente `VITE_FIREBASE_API_KEY` (na Vercel: Settings → Environment Variables, e depois um novo deploy; no computador: arquivo `.env.local`); ou
   - valor padrão em `src/config.js`, na linha de `FIREBASE_API_KEY` (troque o `''` depois de `??` pela chave). É o caminho mais simples para o **app Android**, que é compilado pelo GitHub Actions a partir do código.

   A chave identifica o projeto e **não é um segredo**: ela fica visível no código publicado, como a URL do banco. Quem protege os dados são as regras do passo 5.

4. **Crie a sua conta no app.** Com a chave, o app abre na tela de login. Toque em **Criar conta**, informe o e-mail e uma senha de pelo menos 8 caracteres. Você já entra no app. No app Android, ele pergunta uma vez se você quer [abrir com a digital](#bloqueio-do-app) nas próximas.
5. **Feche o banco.** No Registrar, toque em **Começar** no cartão **Primeiros passos** (ou abra **Ajustes → Conta**). O aviso "Seu banco ainda está aberto" tem três botões: **Copiar regras** (já com o seu `USER_ID` e o código (UID) da sua conta); **Abrir o Firebase**, que abre a página das regras do projeto, onde você apaga o que estiver lá, cola e toca em **Publicar**; e **Conferir** (ao voltar para o app, ele também confere sozinho). A seção passa a mostrar "Seus dados estão protegidos". As regras têm este formato:

   ```json
   {
     "rules": {
       ".read": false,
       ".write": false,
       "users": {
         "SEU_USER_ID": {
           ".read": "auth != null && auth.uid === 'UID_DA_SUA_CONTA'",
           ".write": "auth != null && auth.uid === 'UID_DA_SUA_CONTA'"
         }
       }
     }
   }
   ```

6. **Desative novos cadastros (opcional).** Com o banco fechado, a linha **Desligar novos cadastros** de Ajustes → Conta abre a página certa. Pelo console, vá em **Authentication → Configurações → Ações do usuário** (Settings → User actions), desmarque **Ativar criação (inscrição)** e salve. Assim ninguém mais cria conta no seu projeto. Uma conta de outra pessoa não leria os seus dados (as regras só liberam o seu UID), mas não há por que deixar a porta aberta.

> **Publique as regras só depois de entrar com a conta em todos os aparelhos.** Um aparelho com uma versão antiga do app, ou com o login desligado, deixa de ler e de gravar assim que o banco é fechado. Quem acompanha os seus dados (por exemplo, o(a) nutricionista) passa a entrar com a mesma conta.

Como funciona:

- **A senha nunca é guardada.** Ao entrar, o Firebase devolve um _ID token_, que vale cerca de 1 hora e fica só na memória, e um _refresh token_, guardado no `localStorage` (`diet-auth`) junto com o e-mail e o UID. É o refresh token que mantém você conectado ao reabrir o app.
- **Toda requisição ao banco leva o ID token** (`?auth=`). Um único módulo (`src/lib/database.js`) monta os endereços e põe o token; um teste falha se outro módulo falar com o banco por conta própria.
- **O token é renovado sozinho**, cerca de 5 minutos antes de vencer. Se o banco responder 401 ou 403, o app renova o token e tenta mais uma vez.
- **Nada se perde por falta de permissão.** Se o banco continuar recusando (regras publicadas para outra conta, por exemplo), a alteração fica na fila do aparelho, o indicador mostra "Acesso negado pelo banco" e um aviso leva a Ajustes → Conta, que explica como liberar. Quando o acesso volta, a fila é enviada.
- **Sessão encerrada pelo Firebase** (senha trocada, conta desativada ou apagada): o app volta para a tela de login com o motivo. Os dados e a fila continuam no aparelho.
- **Sair** (Ajustes → Conta) apaga só a sessão; os registros guardados no aparelho ficam. Sair em uma aba encerra a sessão nas outras.
- **Esqueci a senha** envia o e-mail de redefinição do próprio Firebase.
- **A conferência do banco** ("está aberto ou protegido?") é um único `GET` sem token ao nó do usuário, com `shallow=true`, feito ao abrir a seção Conta e quando o app volta para ela. Fora dali, o cartão **Primeiros passos** usa a última resposta, guardada no aparelho: só confere na primeira vez e, enquanto o banco estiver aberto, no máximo uma vez por dia. Ela nunca envia dados.
- **No app Android**, a sessão também é entregue ao código nativo (`setCloudAuth`), que a guarda nas preferências privadas do app e renova o token por conta própria (`CloudAuth.kt`) quando precisa falar com o banco com o app fechado.
- Não restrinja a chave de API por "referenciador HTTP" no Google Cloud: o app Android não envia esse cabeçalho e deixaria de entrar. O que vale a pena é a **restrição por API**: em Google Cloud → APIs e serviços → Credenciais, abra a chave e deixe marcadas só **Identity Toolkit API** e **Token Service API**, as duas que o login usa. Assim a chave, que é pública, não serve para mais nada.

**Neste repositório a chave já está em `src/config.js`**, então o login vem ligado: os passos 1 a 3 estão feitos e faltam os passos 4 a 6. **Sem a chave** (valor padrão trocado por `''`, ou a variável `VITE_FIREBASE_API_KEY` definida e vazia), o login fica desligado e o app funciona sem tela de login, com requisições sem autenticação. Em Ajustes, o cartão "Proteção com login" lembra o que falta.

### Outra conta no mesmo aparelho

Sair da conta não apaga o que está guardado no aparelho (registros em cache, fotos e registro privado). Por isso o app lembra qual conta entrou primeiro ([`src/lib/device-owner.js`](src/lib/device-owner.js)). Se outra entrar, nada do app aparece até o banco aceitá-la: recusada pelas regras, ela volta à tela de login com o motivo. Se você trocar de conta e publicar as regras com o UID novo, a conta nova passa a ser a dona. Com o banco ainda aberto, qualquer conta passa: publicar as regras continua sendo o passo que protege os dados.

## Backup no Google Drive

As fotos de progresso e o registro privado não vão para o Firebase. Para que não dependam de um arquivo exportado à mão, o app pode guardar uma cópia deles, sozinho, **no seu próprio Google Drive**. O recurso é opcional e **vem desligado**: ele só existe depois da [configuração no Google Cloud](#configuração-no-google-cloud-uma-vez-só) e só começa quando você toca em **Conectar**, em **Ajustes → Backup e fotos**. Enquanto o ID de cliente não estiver no app, nada é carregado do Google, nenhuma requisição sai e os Ajustes mostram só o cartão "Backup automático desligado", com o que falta.

### O que é guardado e onde

- **O que vai:** as fotos de progresso e as do diário de refeições (o JPEG inteiro de cada uma) e o registro privado (os dias marcados, o nome e o ícone). **Só isso.** Os registros do dia, os passos e as metas continuam no Firebase e não vão para o Drive.
- **Onde fica:** na **pasta oculta do app** no seu Drive (`appDataFolder`). Ela não aparece na lista de arquivos do Drive e só este app a lê. O app pede ao Google um único escopo, `https://www.googleapis.com/auth/drive.appdata`, que dá acesso só a essa pasta: ele **não enxerga os seus outros arquivos**. O espaço usado conta na cota da sua conta; dá para ver e apagar esses dados em drive.google.com → **Configurações → Gerenciar apps**.
- **Formato:** um arquivo por foto (`AAAA-MM-DD_frente.jpg`, `AAAA-MM-DD_lado.jpg`) e um `manifest.json` pequeno, com o índice das fotos (inclusive as excluídas, para a exclusão chegar aos outros aparelhos) e o registro privado, no mesmo formato da seção `privateLog` do backup em JSON. As miniaturas não vão: cada aparelho refaz as suas ao baixar. As refeições têm os seus próprios arquivos (`AAAA-MM-DD_HHMMSS_xxxx.jpg`) e um índice à parte, `refeicoes.json`, que só existe quando há refeições; uma versão do app anterior ao diário não mexe neles.
- **Sem criptografia extra:** os arquivos ficam protegidos pela sua conta do Google, como qualquer arquivo do Drive. Quem entra na sua conta do Google e autoriza este app consegue baixá-los.
- **O token de acesso** (a permissão temporária que o Google entrega) fica só na memória do app: não é gravado no aparelho, não aparece em mensagens de erro nem no manifesto e só é enviado ao endereço da API do Drive. Não há chave secreta de cliente em lugar nenhum do app.

### Quando sincroniza

Só **com o app aberto**, uma rodada por vez:

- ao conectar e ao abrir o app;
- quando o app volta para a tela e quando a conexão volta;
- cerca de 4 segundos depois de uma mudança (foto tirada, refeita ou excluída; dia marcado ou desmarcado; nome ou ícone trocados);
- ao tocar em **Sincronizar agora**;
- de novo depois de uma falha passageira (em 15 segundos, em 1 minuto e depois a cada 5 minutos).

Cada rodada compara o que há no aparelho com o que há no Drive e faz só o que falta: baixa o que é mais novo lá e envia o que é mais novo aqui. Para cada foto (data e pose) e para cada dia do registro privado **vale a mudança mais recente**; no empate, fica a do aparelho. Uma foto só é apagada do aparelho quando o Drive traz a **exclusão** dela, mais nova do que a foto. Não há fila: fechar o app no meio não estraga nada, e a rodada seguinte continua de onde a anterior parou. Dois aparelhos que sincronizam, um depois do outro, terminam iguais.

A linha de situação diz o que está acontecendo em palavras simples: "Tudo salvo no Drive · há 2 min", "Enviando 3 de 12 fotos", "Baixando 5 de 40 fotos", "Sem conexão: tento de novo depois", "Toque para reconectar", "Seu Google Drive está cheio. Libere espaço lá e toque em Sincronizar agora.". Nenhuma falha do Drive apaga ou bloqueia o que está no aparelho. Com o backup ligado e em dia, o [lembrete de backup](#-backup-completo) não aparece, e a seção **Dados** deixa de alertar que as fotos e o registro privado só existem no aparelho.

**No navegador**, o Google só entrega a permissão depois de um toque: a cada abertura do site, a linha mostra "Toque para reconectar" e um toque basta (em geral, sem a tela de consentimento). **No app Android**, o Google Play services renova a permissão em silêncio, e a sincronização acontece sozinha ao abrir o app.

### Celular novo

Instale o app, entre na sua conta e toque em **Conectar** em **Ajustes → Backup e fotos**, com a **mesma conta do Google**. A primeira sincronização baixa tudo ("Baixando 5 de 40 fotos") e junta com o que já houver no aparelho. O [backup completo](#-backup-completo) em .zip continua valendo como cópia a mais.

### Desconectar

**Desconectar** pergunta o que fazer com a cópia: **manter** (ela continua no Drive e volta quando você conectar de novo, aqui ou em outro celular) ou **apagar** (uma segunda confirmação diz quantas fotos e se o registro privado serão apagados do Drive). Nos dois casos, nada é apagado do aparelho.

Desconectar não retira a permissão que o app recebeu na sua conta do Google. Para retirá-la, abra [myaccount.google.com/connections](https://myaccount.google.com/connections), escolha o app e remova o acesso. **Atenção:** se você desconectar o app pelo próprio Drive (**Configurações → Gerenciar apps → Desconectar do Drive**), o Google apaga a pasta oculta, e a cópia se perde. O app nunca faz isso sozinho.

### Configuração no Google Cloud (uma vez só)

O projeto do Google Cloud é o mesmo do Firebase: **`diet-tracker-eduardo`**. Hoje ele não tem tela de consentimento nem cliente OAuth. Faça os passos nesta ordem, no [console do Google Cloud](https://console.cloud.google.com/), com o projeto `diet-tracker-eduardo` escolhido no seletor do alto da página. Os nomes dos menus são os do console em português e podem mudar um pouco com o tempo.

1. **Ative a API do Google Drive.** Menu **APIs e serviços → Biblioteca**, procure **Google Drive API**, abra e clique em **Ativar**. Atalho: <https://console.cloud.google.com/apis/library/drive.googleapis.com?project=diet-tracker-eduardo>.
2. **Crie a tela de consentimento.** Menu **APIs e serviços → Tela de permissão OAuth** (o console também chama essa área de **Google Auth Platform**; atalho: <https://console.cloud.google.com/auth/overview?project=diet-tracker-eduardo>). Clique em **Vamos começar** e preencha:
   - **Informações do app:** o nome que vai aparecer na tela do Google (por exemplo, "Áureo") e o seu e-mail de suporte;
   - **Público-alvo:** **Externo** (a opção "Interno" só existe para contas de empresa, do Google Workspace);
   - **Dados de contato:** o seu e-mail.

   Aceite a política de dados e clique em **Criar**.

3. **Declare o escopo.** Em **Acesso a dados** (Data Access), clique em **Adicionar ou remover escopos** e marque `https://www.googleapis.com/auth/drive.appdata` ("Ver e gerenciar os dados de configuração do app no seu Google Drive"). Se ele não estiver na lista, cole o endereço no campo de escopos manuais. Salve. O Google classifica esse escopo como **não sensível**. Não adicione nenhum outro.
4. **Publique o app, para não repetir a permissão toda semana.** Em **Público-alvo** (Audience), o status começa em **Testando**. Enquanto ele está assim:
   - só as contas listadas em **Usuários de teste** conseguem autorizar o app (no máximo 100); as outras recebem "acesso bloqueado";
   - **cada autorização vale 7 dias.** Passada uma semana, o Google esquece a permissão: o app mostra "Toque para reconectar" e a tela do Google volta a pedir o consentimento. Nada é apagado do Drive nem do aparelho, mas o backup fica parado até você autorizar de novo, **toda semana**.

   Para evitar isso, clique em **Publicar app** e confirme: o status passa para **Em produção**, e a autorização deixa de vencer em 7 dias. Como o app pede só um escopo não sensível, a verificação de escopos sensíveis ou restritos não se aplica; se o console oferecer a verificação da marca (nome e logotipo), ela é opcional para o uso pessoal. Em produção, qualquer conta do Google consegue autorizar o app, mas cada pessoa só alcança a pasta oculta do **próprio** Drive: ninguém vê os seus dados por causa disso. Se você autorizou o app enquanto o status era Testando, autorize de novo depois de publicar (a autorização antiga continua com o prazo de 7 dias). Se preferir ficar em Testando, adicione o seu e-mail em **Usuários de teste** e conte com a reautorização semanal.

5. **Crie o cliente OAuth do app Android.** Em **Clientes** (Clients; no menu antigo, **Credenciais → Criar credenciais → ID do cliente OAuth**), clique em **Criar cliente** e preencha:
   - **Tipo de aplicativo:** **Android**;
   - **Nome:** qualquer um (por exemplo, "Áureo Android");
   - **Nome do pacote:** `com.diettracker.app`;
   - **Impressão digital do certificado SHA-1:** **cole aqui o SHA-1 da chave de assinatura do release** (20 pares de letras e números separados por dois-pontos, como `AB:CD:…`). É o da chave fixa dos _secrets_ `ANDROID_KEYSTORE_*` (veja [Assinatura do APK](#assinatura-do-apk)); com o arquivo da chave em mãos, `keytool -list -v -keystore diet-tracker-release.jks -alias diet-tracker` mostra o mesmo valor. Atenção: é o **SHA-1**, não o SHA-256 que aparece nas notas do release.

   Clique em **Criar**. Esse cliente não gera nada para pôr no código: o Google reconhece o app instalado pelo pacote e pela assinatura. Por isso, um APK assinado com outra chave (o de debug de `npm run android:build`, ou um build do GitHub Actions sem os _secrets_ de assinatura) não é reconhecido, e **Conectar** responde "O Google não reconheceu este app". Para testar um APK de debug, crie outro cliente Android com o SHA-1 da chave de debug (`keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android`).

6. **Crie o cliente OAuth da Web.** De novo em **Clientes → Criar cliente**:
   - **Tipo de aplicativo:** **Aplicativo da Web**;
   - **Nome:** por exemplo, "Áureo Web";
   - **Origens JavaScript autorizadas:** o endereço do site publicado, sem barra no fim (o domínio da Vercel, `https://…`) e, para desenvolver, `http://localhost:5173` e `http://localhost`;
   - **URIs de redirecionamento autorizados:** deixe vazio.

   Clique em **Criar** e copie o **ID do cliente** (termina em `.apps.googleusercontent.com`). **Não copie a chave secreta do cliente** (_client secret_): o app não a usa, e ela não pode ir para o repositório.

7. **Ponha o ID do cliente no app.** Como na chave do login, há dois jeitos:
   - valor padrão em `src/config.js`, na linha de `GOOGLE_CLIENT_ID` (troque o `''` depois de `??` pelo ID). É o caminho para o **app Android**, que é compilado pelo GitHub Actions a partir do código; ou
   - variável de ambiente `VITE_GOOGLE_CLIENT_ID` (na Vercel: Settings → Environment Variables, e depois um novo deploy; no computador: arquivo `.env.local`).

   O ID do cliente da Web é **público**: fica visível no site, como a URL do banco. É ele que **liga o recurso**, no site e no app Android. No app Android ele não é enviado ao Google (quem identifica o app é o cliente do passo 5), mas sem ele o app também mostra só o cartão "Backup automático desligado".

8. **Atualize e conecte.** Com o site publicado de novo e o APK novo instalado, abra **Ajustes → Backup e fotos → Conectar**, escolha a conta e aceite. A tela do Google deve pedir só o acesso aos dados de configuração do próprio app no Drive.

A [restrição por API](#login-e-proteção-dos-dados) da chave de API do login não atrapalha: o Drive é acessado com o token do OAuth, não com a chave.

| Variável                | Padrão                                   | Para quê                                                                                                    |
| ----------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `VITE_GOOGLE_CLIENT_ID` | `''` (recurso desligado)                 | ID do cliente OAuth da Web. Vazio, o backup no Drive não existe no build                                    |
| `VITE_DRIVE_API_URL`    | `https://www.googleapis.com`             | Endereço da API do Drive. Só muda nos testes; o cliente se recusa a enviar o token a qualquer outra origem  |
| `VITE_GOOGLE_GSI_URL`   | `https://accounts.google.com/gsi/client` | Script do Google Identity Services, carregado só no navegador e só com o recurso ligado. Só muda nos testes |

### Como funciona no código

- [`src/lib/drive-api.js`](src/lib/drive-api.js) é o **único módulo que faz requisições ao Drive** (API REST v3, com `fetch`): lista, baixa, envia (em uma parte só ou, acima de 5 MB, em envio retomável) e apaga, sempre na pasta `appDataFolder`. Ele confere o endereço antes de cada requisição e não envia o token a outra origem. Num 401, pede um token novo uma vez e repete.
- [`src/lib/drive-auth.js`](src/lib/drive-auth.js) esconde de onde vem o token atrás de uma interface só (`getAccessToken({ interactive })` e `disconnect()`): no navegador, o Google Identity Services, carregado sob demanda; no app Android, o método `authorizeDrive` do plugin, que usa o `AuthorizationClient` do Google Play services e só abre a tela do Google quando a pessoa tocou em conectar ([`drive/DriveAuth.kt`](android/app/src/main/java/com/diettracker/app/drive/DriveAuth.kt)). O token do app Android chega à interface por um canal de uso único, e não pelo resultado do plugin, que o Capacitor escreve no console em builds de depuração.
- [`src/lib/drive-merge.js`](src/lib/drive-merge.js) tem o formato do manifesto e as regras, em funções puras: mesclar dois manifestos e montar o plano de uma rodada (o que baixar, enviar e apagar).
- [`src/lib/drive-sync.js`](src/lib/drive-sync.js) executa a rodada e mantém o estado que a tela mostra; [`src/drive.js`](src/drive.js) liga tudo aos acervos do aparelho, e [`src/components/DriveBackupSection.jsx`](src/components/DriveBackupSection.jsx) é a seção dos Ajustes.
- **Travas:** [`src/lib/drive-privacy.test.js`](src/lib/drive-privacy.test.js) falha se outro módulo passar a falar com o Drive, se a camada do Drive importar o banco ou o login do app, se aparecer um endereço que não seja do Google, se o token for guardado ou se o ID de cliente padrão deixar de ser vazio sem que alguém mude o teste de propósito. Os testes de ponta a ponta conferem, com o backup ligado, que as fotos e o registro privado só vão para o Drive (falso), nunca para o Firebase (falso), e, com ele desligado, que nenhuma requisição sai para o Google.

### O que só um celular e um projeto de verdade confirmam

Os testes nunca falam com o Google: tudo roda contra um Drive e um Google Identity Services falsos (`tests/e2e/mock-drive.js`). Ficam por confirmar, no primeiro uso real:

- a tela de consentimento do Google, no navegador e no app Android, e o texto que ela mostra;
- que o Google reconhece o APK assinado com a chave do release (cliente Android com o pacote e o SHA-1 certos) e o que ele responde quando não reconhece (o app espera o erro `DEVELOPER_ERROR` e mostra "O Google não reconheceu este app");
- a renovação silenciosa do token pelo Google Play services ao abrir o app, e o prazo de 7 dias enquanto o status é Testando;
- as requisições do WebView do app Android (`https://localhost`) e do site à API do Drive de verdade (CORS), inclusive o cabeçalho `Location` do envio retomável, que só é usado para arquivos acima de 5 MB;
- as respostas de erro reais (Drive cheio, API desligada, limite de requisições), que o app reconhece pelo formato documentado;
- o comportamento do pop-up do Google em cada navegador (bloqueio de pop-ups, navegação anônima);
- o que o Google faz com a pasta oculta quando o acesso do app é removido na conta.

## Sincronização e uso offline

- Ao abrir o app, ele envia o que estiver pendente e baixa os registros da nuvem.
- Cada registro é gravado ou excluído **individualmente** (`PUT`/`DELETE` em `/entries/{id}.json`). Assim, um aparelho com dados antigos não apaga registros criados em outro.
- Toda alteração entra numa **fila no `localStorage`** (`diet-pending`) **antes** do envio e só sai dela quando o servidor confirma; recarregar ou fechar o app no meio do envio não perde nada. Cada requisição tem tempo limite de 10 s.
- Falha de rede, tempo esgotado e erro do servidor (5xx, 408, 429) mantêm a alteração na fila, e o indicador mostra "Pendente". A fila é reenviada quando a internet volta, quando o app é reaberto ou quando você toca no indicador; sem conexão, o reenvio para no primeiro erro.
- Com o login ligado, um **401 ou 403** não é tratado como recusa: o app renova o token, tenta de novo e, se o banco continuar negando, mantém a alteração na fila e avisa (veja [Login e proteção dos dados](#login-e-proteção-dos-dados)).
- Uma gravação **recusada** pelo servidor (outros 4xx) sai da fila, porque repetir daria o mesmo erro: o app avisa (ex.: "Não foi possível salvar o registro de 12/10: o servidor recusou os dados") e volta a mostrar o que está na nuvem. Ela não impede o envio das alterações seguintes.
- Um registro novo usa a **própria data como `id`**, então duas abas ou dois aparelhos gravam no mesmo nó. Se a nuvem tiver mais de um registro no mesmo dia (de versões antigas), o app mostra só o mais recente (`updatedAt`; sem `updatedAt` perde; no empate, vence o maior `id`). Abrir o app não exclui nada; ao salvar o dia, as outras cópias daquela data são excluídas.
- Os dados lidos (nuvem, cópia local e fila) são normalizados: um campo com tipo errado é ignorado na tela, sem mudar o que está na nuvem até o registro ser salvo de novo.
- Sem conexão, o app mostra a última cópia salva no aparelho.
- Os ajustes seguem a mesma ideia: cópia no `localStorage` (`diet-settings`) e envio por `PATCH` só dos campos alterados, para não desfazer uma meta alterada em outro aparelho. Os campos ainda não confirmados ficam pendentes (`diet-settings-pending`, também offline) e são reenviados na próxima sincronização.
- Os [hábitos personalizados](#hábitos-personalizados) ficam nos ajustes, um caminho por hábito (`habits/{id}`, o hábito inteiro em cada `PATCH`): criar ou arquivar um hábito num aparelho não desfaz o que outro criou. Os valores do dia vão dentro do registro, pela fila dos registros.
- O lembrete de pesagem atrasada dispensado fica só no aparelho (`diet-weighin-dismissed`, com a data da pesagem perdida) e não vai para a nuvem.
- O resumo da semana dispensado também fica só no aparelho (`diet-week-summary-dismissed`, com a data do dia da pesagem).
- Os passos ficam em `/users/{id}/steps/{AAAA-MM-DD}`, um nó por dia, com cópia no `localStorage` (`diet-steps`). Quem grava é o app Android: ao abrir e ao voltar para a tela, ele lê os últimos 30 dias do Health Connect (que manda no total) e grava só os dias que mudaram, com uma fila própria para o que não foi enviado (`diet-steps-unsent`). O site só lê da nuvem, ao abrir e ao sincronizar.
- Os batimentos seguem as mesmas regras em `/users/{id}/heart/{AAAA-MM-DD}`, com cópia em `diet-heart` e a fila em `diet-heart-unsent`. Quem nunca deu a permissão e não tem nenhum dia guardado no aparelho não faz nenhuma requisição a mais ao abrir o app: a nuvem só é consultada, uma vez, ao abrir o relatório e ao exportar ou importar um backup. É assim que o site descobre o que o celular gravou; daí em diante ele sincroniza ao abrir, como nos passos. Um aparelho novo que ainda não conseguiu ler a nuvem não grava nada lido do relógio, para não passar por cima dos dias completos que o celular antigo deixou lá.
- O detalhe por hora de um dia é relido enquanto o dia ainda podia mudar na última leitura. Os dias em que essa leitura falhou ficam anotados em `diet-heart-owed` e são pedidos de novo na próxima vez.
- O sono medido segue as regras dos batimentos em `/users/{id}/sleep/{AAAA-MM-DD}`, com cópia em `diet-sleep` e a fila em `diet-sleep-unsent`.
- As **fotos de progresso não vão para o Firebase**: ficam no IndexedDB do aparelho (banco `diet-photos`). O backup delas é o [backup completo](#-backup-completo) de **Ajustes → Backup e fotos** e, para quem ligar, o [backup no Google Drive](#backup-no-google-drive), que sincroniza as fotos e o registro privado com o Drive da própria pessoa. O acervo foi feito para isso: cada foto tem um nome de arquivo estável e um `updatedAt`, uma exclusão deixa uma lápide, `subscribeChanges` avisa cada mudança, `put` e `remove` aceitam mudanças vindas de outro aparelho (`{ origin: 'remote', updatedAt }`, a última gravação vence) e `list()` enumera tudo sem ler as imagens. Veja o comentário no topo de [`src/lib/photos.js`](src/lib/photos.js).
- O próprio app (HTML, JS, CSS, fonte) fica no cache do _service worker_, então ele também abre sem internet. As requisições ao Firebase nunca passam por esse cache.

### Quando os registros somem da nuvem

O que some do banco não some do aparelho sem perguntar. Se a nuvem voltar **vazia**, ou sem **a maior parte** (5 ou mais) dos registros que este aparelho tinha, os que faltam continuam na tela e um aviso no topo pergunta o que fazer: **Enviar de novo** ou **Fui eu que excluí**, que os tira daqui também, depois de confirmar. Poucas exclusões feitas em outro aparelho continuam valendo na hora, sem aviso. Os passos e os batimentos, que o app nunca exclui, voltam sozinhos para a nuvem. A regra fica em [`src/lib/storage.js`](src/lib/storage.js) (`holdMissing`) e o aviso em [`HeldBanner.jsx`](src/components/HeldBanner.jsx).

## Modelo de dados

Exemplo de registro:

```json
{
  "id": "2026-01-10",
  "date": "2026-01-10",
  "diet": true,
  "exercise": "Musculação",
  "exerciseMinutes": 60,
  "sleepCategory": "6-8h",
  "sleepOk": true,
  "cheatMeal": true,
  "cheatMealDesc": "Pizza",
  "studied": true,
  "studyHours": "2-4h",
  "updatedAt": "2026-01-10T22:00:00.000Z"
}
```

| Campo             | Tipo           | Descrição                                                                             |
| ----------------- | -------------- | ------------------------------------------------------------------------------------- |
| `id`              | string         | A data nos registros novos (nos antigos, `{data}-{timestamp}`); é a chave no Firebase |
| `date`            | string         | Data local no formato `AAAA-MM-DD`                                                    |
| `diet`            | boolean        | Seguiu a dieta                                                                        |
| `exercise`        | string \| null | `Caminhada`, `Musculação`, `Pilates`, `Fisioterapia` ou `null`                        |
| `exerciseMinutes` | number         | `0`, `30`, `45` ou `60`; minutos > 0 contam como exercício, mesmo sem tipo            |
| `sleepCategory`   | string         | `<6h`, `6-8h`, `>8h` ou vazio                                                         |
| `sleepOk`         | boolean        | `true` se o sono foi `6-8h` ou `>8h`                                                  |
| `cheatMeal`       | boolean        | Teve refeição livre                                                                   |
| `cheatMealDesc`   | string \| null | Descrição da refeição livre                                                           |
| `studied`         | boolean        | Estudou no dia                                                                        |
| `studyHours`      | string \| null | `<2h`, `2-4h` ou `>4h`                                                                |
| `weight`          | number         | Opcional. Peso em kg, com uma casa decimal, de 30 a 300                               |
| `note`            | string         | Opcional. Anotação do dia, com até 280 caracteres                                     |
| `measures`        | object         | Opcional. Medidas em cm: `{ waist, hip, chest, arm, thigh }`, só as preenchidas       |
| `habits`          | object         | Opcional. Hábitos personalizados do dia: `{ [id]: true }` ou `{ [id]: total }`        |
| `updatedAt`       | string         | Data e hora (ISO 8601) da última gravação                                             |

Passos de um dia, em `/users/{id}/steps/2026-01-10` (gravados pelo app Android):

```json
{ "count": 8240, "source": "health-connect", "updatedAt": "2026-01-10T21:32:00.000Z" }
```

Batimentos de um dia, em `/users/{id}/heart/2026-01-10` (média, mínima e máxima em batimentos por minuto, inteiros de 30 a 230, com `min <= avg <= max`, e `maxAt`, a hora local do pico; um dia sem medida não tem nó). `hours` traz as 24 horas, na forma `média/mínima/máxima` e separadas por vírgula, com a posição vazia na hora sem medida, e `workouts`, os exercícios que o relógio registrou, com os batimentos no horário de cada um. `maxAt`, `hours` e `workouts` faltam quando não se sabe:

```json
{
  "avg": 72,
  "min": 51,
  "max": 138,
  "maxAt": "18:42",
  "hours": "54/51/60,53/51/58,,,,,,70/62/88,…",
  "workouts": [{ "type": "walking", "at": "18:20", "minutes": 40, "avg": 112, "max": 138, "maxAt": "18:42" }],
  "updatedAt": "2026-01-10T21:32:00.000Z"
}
```

Sono medido pelo relógio, em `/users/{id}/sleep/2026-01-10`, na data em que a pessoa acordou: os minutos dormidos, a hora local de dormir e a de acordar e, quando o relógio as registrou, as fases em minutos. É separado do `sleepCategory` do registro, a faixa que a pessoa confirma:

```json
{
  "minutes": 432,
  "from": "23:20",
  "to": "06:50",
  "deep": 80,
  "rem": 95,
  "light": 257,
  "awake": 18,
  "updatedAt": "2026-01-10T10:05:00.000Z"
}
```

Ajustes, em `/users/{id}/settings` (cada campo é opcional; o que falta usa o padrão):

| Campo                 | Tipo   | Descrição                                                                                        |
| --------------------- | ------ | ------------------------------------------------------------------------------------------------ |
| `cheatLimitPerWeek`   | number | Refeições livres por semana, de 0 a 7 (padrão 2)                                                 |
| `exerciseDaysPerWeek` | number | Meta de dias de exercício por semana, de 0 a 7 (padrão 0, sem meta)                              |
| `stepGoal`            | number | Meta diária de passos, de 1.000 a 30.000 (padrão 8.000)                                          |
| `walkPlan`            | object | `{ enabled, days, time, onlyIfBelowGoal }`: dias de 0 (domingo) a 6 (sábado) e horário `HH:MM`   |
| `logReminder`         | object | `{ enabled, time }`: lembrete de registro e horário `HH:MM` (padrão desligado, 21:00)            |
| `weighInDay`          | number | Dia da pesagem semanal, de 0 (domingo) a 6 (sábado) (padrão 0); outro valor vale como domingo    |
| `weightGoal`          | object | `{ target, date, startWeight, startDate }`: meta de peso em kg, data desejada e ponto de partida |
| `habits`              | object | Hábitos personalizados, por id (veja abaixo); até 6 ativos                                       |
| `updatedAt`           | string | Data e hora (ISO 8601) da última alteração                                                       |

Um hábito personalizado, em `/users/{id}/settings/habits/{idDoHábito}` (o id é gerado pelo app: `h` e 8 letras ou números):

```json
{
  "name": "Água",
  "icon": "water",
  "type": "count",
  "goal": 8,
  "step": 1,
  "unit": "copos",
  "order": 1,
  "since": "2026-01-10"
}
```

`type` é `check` (sim ou não) ou `count` (contagem; só ela tem `goal`, de 1 a 10.000, `step`, de 1 a 1.000, e `unit`). `order` é a ordem de criação, `since`, o dia em que foi criado, e `archived: true` marca o hábito arquivado. No registro do dia, o valor é `true` num "sim ou não" e o total do dia (inteiro, de 1 a 100.000) numa contagem; hábito sem valor não tem chave. Um valor ou uma definição fora disso é ignorado na leitura, sem quebrar a tela.

## Regras de cálculo dos relatórios

- **Período:** "últimos N dias" inclui hoje; 7 dias são hoje e os 6 anteriores.
- **Dia com exercício:** `exerciseMinutes > 0`, mesmo sem tipo (aparece como "Exercício"; no formulário, como "Outro"). A média de exercício considera só esses dias. A regra é a mesma em todas as telas (`hasExercise`, em `lib/entries.js`).
- **Sono adequado:** faixa `6-8h` ou `>8h`.
- **Média de estudo:** faixas convertidas em horas aproximadas (`<2h` → 1, `2-4h` → 3, `>4h` → 5), considerando só os dias com estudo.
- **Peso:** a variação no período é a última pesagem do período menos a primeira; a variação desde a pesagem anterior compara a última pesagem com a que veio antes dela (mesmo que seja de antes do período). A **frequência** das pesagens vem da mediana dos intervalos entre pesagens seguidas do período: até 2 dias, o gráfico é o diário, com a média móvel; acima disso (ou com menos de 2 pesagens), é o de pesagens espaçadas, com a tendência. A média móvel de cada dia considera as pesagens dos 7 dias corridos que terminam nele (inclusive as de antes do período); dias sem pesagem não entram na conta. A **tendência** é a reta de mínimos quadrados das pesagens do período, e o **ritmo** é a inclinação dela em kg por semana, com uma casa decimal; os dois só aparecem com pelo menos 3 pesagens que cubram 14 dias ou mais. A **próxima pesagem** é o próximo dia da pesagem a partir de hoje (hoje mesmo, enquanto o peso do dia não foi registrado).
- **Meta de peso (previsão):** uma reta de mínimos quadrados ajustada às pesagens das últimas 8 semanas (12, se nas 8 houver poucas), com pelo menos 4 pesagens que cubram 3 semanas; se a última pesagem tem mais de 21 dias, não há previsão. A **data provável** é onde a reta cruza a meta. A **faixa provável** vem da dispersão das pesagens em torno da reta: é onde as bordas da faixa de 80% da reta cruzam a meta, com no mínimo uma semana para cada lado e um piso de 0,2 kg para o ruído da balança; a faixa de 50% aparece só no gráfico. A previsão vale "se o ritmo recente continuar": não é uma promessa. Ritmo abaixo de 0,05 kg por semana conta como peso estável; ritmo no sentido contrário, como peso se afastando; mais de um ano até a meta, o app diz só isso. O **progresso** vai do ponto de partida (a pesagem mais recente quando a meta foi criada) até a meta. Com data desejada, o **ritmo necessário** é o que falta dividido pelas semanas até a data; o aviso de ritmo forte aparece acima de 1% do peso atual por semana.
- **Medidas:** a variação desde o anterior compara os dois últimos registros daquela medida, e a variação desde o primeiro, o último com o mais antigo; cada medida tem o seu histórico (um dia pode ter só algumas).
- **Semanas:** começam no domingo. Uma semana fica dentro do limite quando tem **no máximo o limite definido em Ajustes** (2 por padrão) de refeições livres. Entram as semanas com algum registro no período, mas cada uma é contada **inteira** (domingo a sábado), inclusive os dias de antes do início do período.
- **Sequência na dieta:** dias seguidos com dieta cumprida até hoje. Se hoje ainda não foi registrado, conta a partir de ontem; um dia sem registro interrompe a sequência.
- **Recorde:** a maior sequência de dias seguidos com dieta cumprida em todo o histórico (um dia sem registro também interrompe). Em caso de empate, vale a mais recente.
- **Passos:** a média por dia considera só os dias com passos no período (hoje incluído, mesmo com o dia em andamento); um dia está "na meta" com passos maiores ou iguais à meta.
- **Hábitos personalizados:** para cada hábito ativo, contam os dias registrados do período a partir do dia em que ele foi criado (e os de antes que tiverem valor). Um "sim ou não" está cumprido no dia marcado; uma contagem, no dia com o total maior ou igual à meta. A média de uma contagem é o total do período dividido por esses dias.
- **Batimentos:** a média do dia é a que o Health Connect calcula sobre as medidas do relógio, então um dia com treino (quando o relógio mede mais vezes) tende a ter média mais alta. A média do período é a das médias diárias, com o mesmo peso para cada dia com medida. A hora do pico é a da primeira medida com o valor mais alto do dia, no fuso do relógio. Na média de cada hora e de cada exercício, cada minuto medido pesa igual.
- **Padrões automáticos (Destaques):** usam só o período escolhido. Comparam o percentual de dieta cumprida nos dias com e sem exercício, com e sem estudo, com e sem a meta de passos batida (só os dias registrados que têm passos) e depois de noites com e sem sono adequado (o sono registrado num dia é o da noite anterior; dias sem sono informado ficam de fora); o melhor e o pior dia da semana; e as últimas 2 semanas contra as 2 anteriores. Um padrão só aparece com pelo menos 5 dias em cada grupo (4 ocorrências de cada dia da semana) e diferença de pelo menos 10 pontos percentuais. Os mais fortes vêm primeiro, no máximo 4.

## Exportação CSV

O botão **Baixar CSV**, em **Relatório → Resumo → Levar daqui → Exportar dados**, baixa os registros do período selecionado no arquivo `dieta_{USER_ID}_{AAAA-MM-DD}.csv` (no app Android, o botão se chama **Exportar CSV** e entrega o arquivo pela folha de compartilhamento), com as colunas:

`Data, Dieta, Exercício, Minutos, Sono, Estudou, Horas Estudo, Cheat Meal, Descrição, Peso (kg), Anotação, Passos[, Batimentos (média), Batimentos (pico), Hora do pico][, uma coluna por hábito personalizado]`

O peso sai com vírgula decimal (`82,4`). `Passos` fica vazio nos dias sem passos sincronizados. As três colunas dos batimentos (em bpm) vêm depois de todas as outras e só existem quando algum dia exportado tem batimentos: quem já usa o arquivo não vê nenhuma coluna mudar de lugar. Os [hábitos personalizados](#hábitos-personalizados) vêm por último, uma coluna para cada hábito que tem algum valor nos dias exportados (primeiro os ativos, depois os arquivados): `Sim` ou `Não` num "sim ou não" e o total do dia numa contagem, com a unidade no título (`Água (copos)`). Todos os campos vão entre aspas, então vírgulas e quebras de linha das anotações não quebram as colunas.

Texto livre (descrição, anotação e os demais campos de texto) que começa com `=`, `+`, `-`, `@`, tab ou quebra de linha ganha um apóstrofo no início (`'=...`), para que o Excel e o Google Planilhas não o executem como fórmula. Números (peso, minutos) não mudam.

O arquivo é gerado em UTF-8 com BOM, para que os acentos apareçam corretamente no Excel.

## Compartilhar o resumo

O botão **Compartilhar** do Relatório resume o período selecionado (7, 14, 30, 60 dias ou tudo), com as mesmas contas da tela:

- **Imagem do resumo** (a opção principal): título com o período ("Resumo · 7 a 20 de dezembro"), anéis e barras da aderência à dieta, ao sono, ao exercício e ao estudo, sequência atual e recorde, refeições livres por semana contra o limite, dias e minutos de exercício, média de passos e dias na meta (com passos no período), variação do peso entre a primeira e a última pesagem do período, com o número de pesagens (com pesagens no período), e até 2 destaques. É desenhada direto no Canvas 2D, com a fonte do app, e a folha mostra a prévia antes de enviar, com uma descrição dos números para leitores de tela.
- **Texto:** resumo curto para colar no WhatsApp, com emojis, quebras de linha e números no formato brasileiro (sem tabelas). Com medidas corporais no período, traz a última de cada uma e a variação desde a primeira do período ("📏 Medidas: cintura 91,5 cm (−1,5) · …"). Com batimentos no período, uma linha diz a média, medida pelo relógio (o PDF traz também o pico; a imagem não os mostra).
- **PDF com gráficos** (navegador e app Android): páginas A4 em fundo branco, com 14, 30, 60, 90 dias ou tudo. A capa traz a aderência, os números do período, **o que foi bem** e **o que mais escapou**, e o peso. Depois vêm as metas que mais ficaram de fora, os dias da semana, **o que veio junto dos dias difíceis** (sono curto, sem exercício, refeição livre; "o que aconteceu no mesmo dia, não a causa"), o calendário, as refeições livres com o que mais apareceu, sono, exercício, medidas, batimentos com o pico (também o de cada tipo de exercício), **os temas que se repetem nas anotações**, as anotações e a tabela dos dias (dos meses, acima de 92 dias). Comparações só aparecem com dias suficientes dos dois lados. Dá para conferir e ampliar cada página antes de mandar, e **Incluir anotações** desligado tira tudo o que veio delas. Ficam de fora fotos, estudo, hábitos personalizados e o registro privado.
  - O arquivo é montado no próprio aparelho (`src/lib/pdf`), sem biblioteca e sem servidor: desenho vetorial, texto que dá para selecionar e as fontes do app embutidas (três pesos da Plus Jakarta Sans, só com as letras do português; `scripts/pdf-fonts.py` as gera de novo). Os temas das anotações também são achados no aparelho, por uma lista de palavras.

Como cada opção envia:

| Onde                   | Imagem                                                                                                          | Texto                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| App Android            | Grava o PNG no cache do app e abre o compartilhamento do Android (`@capacitor/filesystem` e `@capacitor/share`) | Compartilhamento do Android        |
| Celular (navegador)    | Compartilhamento do sistema com o arquivo (Web Share API)                                                       | Copia para a área de transferência |
| Computador (navegador) | Baixa `resumo-diet-tracker-AAAA-MM-DD-a-AAAA-MM-DD.png`                                                         | Copia para a área de transferência |

Nada sai do aparelho sem a pessoa escolher para onde mandar. O resumo leva só números, destaques e anotações: fotos nunca entram.

## Deploy

O app é publicado na Vercel a partir do GitHub. `npm run build` gera um site estático em `dist/`, que também pode ir para qualquer outra hospedagem estática (Firebase Hosting, Netlify, GitHub Pages etc.). Se o app for servido em um subcaminho (por exemplo, `usuario.github.io/diet-tracker/`), configure a opção [`base`](https://vitejs.dev/config/shared-options.html#base) no `vite.config.js` e ajuste `start_url`, `scope` e `id` do manifesto, que fica no `vite.config.js`.

O `vercel.json` define cabeçalhos de segurança para todas as rotas, cache longo para os arquivos de `/assets` (que têm _hash_ no nome) e `no-cache` para `index.html`, `sw.js` e o manifesto, para que as atualizações cheguem logo.

## App Android

O Áureo também é um app Android (APK), feito com [Capacitor 9](https://capacitorjs.com/): é o mesmo site, empacotado dentro do app (abre sem internet), mais uma camada nativa que:

- lê os **passos diários** do Samsung Health por meio do [Health Connect](https://developer.android.com/health-and-fitness/guides/health-connect);
- lê **sono, exercício e peso** do dia, para preencher o Registrar, e a **média diária dos batimentos** e o pico, com a hora, medidos pelo relógio (só se você conectar esses dados);
- lê as **noites medidas** (quanto, a que horas e as fases do sono), para o relatório;
- agenda **lembretes de caminhada** nos dias da semana e no horário escolhidos, que podem tocar só quando a meta de passos do dia ainda não foi batida;
- agenda o **lembrete de registro**, que só toca nos dias ainda sem registro;
- **bloqueia o app** com a digital, o rosto ou o bloqueio de tela do celular (opcional);
- põe dois **widgets** na tela inicial (Hoje e Semana) e **atalhos no ícone** do app (Registrar hoje, Fotos de progresso e Relatório);
- responde aos toques com o **retorno tátil** do Android, sem pedir permissão;
- pede ao **Google Play services** a permissão do [backup no Google Drive](#backup-no-google-drive) (opcional), só para a pasta oculta do app.

O site na Vercel continua igual. Dentro do app, o _service worker_ do PWA não é registrado (os arquivos já vêm no APK) e o aviso de "Pronto para usar offline" não aparece.

### Instalar

1. No celular, abra **<https://github.com/eduardoaffonsoecon/diet-tracker/releases/latest/download/diet-tracker.apk>** e baixe o arquivo. O link aponta sempre para a versão mais nova da `main`.
2. Abra o `diet-tracker.apk` baixado. Na primeira vez, o Android avisa que o app vem de uma fonte desconhecida: toque em **Configurações**, ligue **Permitir desta fonte** para o navegador (ou para o Meus Arquivos), volte e toque em **Instalar**.
3. Para atualizar, o próprio app avisa quando sai uma versão nova e abre o download (veja [Atualizações do app](#atualizações-do-app)); também dá para baixar de novo pelo mesmo link e instalar por cima. Se o APK tiver sido gerado sem os [secrets de assinatura](#assinatura-do-apk), desinstale a versão anterior antes.

Cada execução do workflow **Android** no GitHub Actions também deixa o APK como artefato `diet-tracker.apk` (inclusive nos branches `claude/**`). O release da `main` traz o mesmo passo a passo.

### Atualizações do app

O app instalado avisa quando sai uma versão nova. Não há loja no meio: ele pergunta ao GitHub qual é o último release deste repositório e compara com o que está instalado.

- **Onde aparece:** um cartão **Nova versão disponível** no topo do Registrar, com a versão, o tamanho do download e, quando o release traz, a linha "O que mudou". **Depois** esconde o cartão até sair um build mais novo. Em **Ajustes → Sobre**, a linha **Procurar atualização** consulta na hora e responde "Você já está na versão mais recente", "Nova versão disponível" (com o mesmo cartão logo abaixo) ou o motivo da falha (sem conexão, limite de consultas do GitHub).
- **Atualizar:** abre o download do `diet-tracker.apk` no navegador do celular, e o cartão passa a mostrar os três passos: o download abre no navegador, toque no arquivo baixado, confirme a instalação. O app não instala nada sozinho: quem instala é o Android, depois da sua confirmação.
- **Quando consulta:** ao abrir o app e ao voltar para ele, no máximo uma vez a cada 12 horas (a última resposta fica guardada no aparelho, e o cartão reaparece sem nova consulta). Uma consulta automática que falha não mostra nada e é repetida depois de 1 hora, ou depois do horário que o GitHub indicar quando o limite de consultas estoura. Só o app Android consulta; o site continua com o aviso do PWA.
- **Privacidade:** a consulta é um `GET` em `https://api.github.com/repos/eduardoaffonsoecon/diet-tracker/releases/latest`, só com o cabeçalho `Accept`. Não leva o ID de usuário, o endereço do banco, o login, cookies, o endereço de origem nem a versão instalada; a comparação é feita no aparelho. O GitHub vê o que vê em qualquer acesso: o endereço IP e o navegador.
- **De onde vem o APK:** o app só abre endereços que começam com `https://github.com/eduardoaffonsoecon/diet-tracker/releases/download/` e terminam em `diet-tracker.apk`. Um endereço diferente na resposta (outro site, outro repositório, `http`) faz o release ser ignorado. O repositório é o de `VITE_UPDATE_REPO` (padrão `eduardoaffonsoecon/diet-tracker`), fixado no build.
- **O que protege a instalação:** o Android pede a confirmação antes de instalar e **recusa um APK assinado com uma chave diferente** da do app instalado. Por isso a [chave fixa](#assinatura-do-apk) importa: com ela, só quem tem a chave consegue publicar uma atualização que instala por cima.

O release precisa de três coisas para o aviso funcionar, todas geradas pelo workflow `.github/workflows/android.yml`: a tag `android-v<build>` (o `<build>` é o `versionCode`, comparado como número com o instalado), o arquivo `diet-tracker.apk` e, no fim das notas, a linha de assinatura:

```
<!-- diet-tracker-signing: mode=release cert-sha256=<64 dígitos hexadecimais> -->
```

- `cert-sha256` é a impressão digital (SHA-256) do certificado que assinou o APK, a mesma que `apksigner verify --print-certs diet-tracker.apk` mostra em "Signer #1 certificate SHA-256 digest".
- `mode` diz de onde veio a chave: `release` é a chave fixa dos _secrets_; `temporary` é a chave criada só para aquele build.
- A linha é um comentário HTML: não aparece na página do release, só no texto que o app lê. Rascunhos, pré-releases e releases com outra tag ou sem o APK são ignorados.

O app compara essa impressão digital com a do certificado do app instalado. Se as duas são conhecidas e diferentes, o cartão avisa **antes** do download que é preciso **desinstalar o app atual** (o Android não instala por cima e só diria "App não instalado"), lembra que os registros sincronizados ficam na nuvem e voltam ao abrir o app, e que o que fica só no aparelho (as fotos e o registro privado) precisa ser guardado antes: o backup completo de **Ajustes → Backup e fotos**, em um arquivo fora do aparelho. Se uma das duas não é conhecida (um release antigo, sem a linha), vale o fluxo normal.

A seção `## O que mudou` das notas também é escrita pelo workflow, com o assunto do commit publicado (num merge, o título do pull request); o app mostra esse texto sem formatação e com até 160 caracteres.

O aviso depende de o repositório ser público (a consulta não usa chave) e do limite do GitHub para consultas anônimas, de 60 por hora por endereço IP, que o intervalo de 12 horas respeita com folga.

### Passos do Samsung Health

O Áureo não lê o Samsung Health diretamente: o Samsung Health envia os passos para o Health Connect, e o app lê de lá.

1. No **Samsung Health**: **Ajustes → Health Connect**, e permita que ele envie os **passos** e, se for conectar esses dados, o sono, o exercício, o peso e a frequência cardíaca. No Android 14 ou mais novo, o Health Connect já faz parte do sistema; no Android 13 ou anterior, ele é um app da Play Store, e o Áureo leva até a página de instalação.
2. No **Áureo**, permita a leitura de **passos** quando ele pedir e, se aparecer, a **leitura em segundo plano** (usada pelos lembretes).
3. Para rever ou retirar as permissões: **Health Connect → Permissões de apps → Áureo**.

O total de cada dia é somado pelo próprio Health Connect, sem contar duas vezes os passos registrados ao mesmo tempo pelo celular e pelo relógio. A interface grava o total diário em `/users/{id}/steps/{AAAA-MM-DD}` (`{ count, source: 'health-connect', updatedAt }`).

### Permissões

| Permissão                                          | Para quê                                                                                     |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Passos (Health Connect)                            | Mostrar o total de passos de cada dia                                                        |
| Leitura em segundo plano (Health Connect)          | Conferir os passos na hora do lembrete, com o app fechado (só aparece onde o recurso existe) |
| Sono (Health Connect, opcional)                    | Preencher a faixa de sono do Registrar com a noite registrada pelo relógio                   |
| Exercício (Health Connect, opcional)               | Preencher o tipo e os minutos de exercício do Registrar                                      |
| Peso (Health Connect, opcional)                    | Preencher o peso do Registrar nos dias com pesagem no Samsung Health                         |
| Batimentos (Health Connect, opcional)              | Mostrar a média e o pico de cada dia, do relógio                                             |
| Notificações (Android 13+)                         | Mostrar os lembretes de caminhada e de registro                                              |
| Alarmes e lembretes (opcional, nos ajustes do app) | Tocar no minuto exato; sem ela, o horário é aproximado (alguns minutos depois)               |
| Inicialização do aparelho                          | Reagendar os lembretes depois de reiniciar o celular                                         |
| Câmera                                             | Tirar as fotos de progresso dentro do app; as fotos ficam no aparelho                        |
| Biometria (concedida na instalação, sem pedido)    | Abrir o aviso do Android que confere a digital, o rosto ou o bloqueio de tela                |

Sono, exercício, peso e batimentos são pedidos só quando você toca em **Conectar** (Ajustes → Passos e lembretes), e dá para permitir só alguns: os passos continuam funcionando sozinhos, e quem nega os batimentos só não os vê. O app só pede de novo o que o Galaxy Watch registra (sono, exercício e batimentos); o peso aparece quando o Samsung Health tem uma pesagem no dia (medição de composição corporal ou registro manual), e a falta dele nunca faz o app pedir de novo.

O [backup no Google Drive](#backup-no-google-drive) não pede nenhuma permissão do Android: a autorização é da sua conta do Google, na tela do próprio Google, e vale só para a pasta oculta do app no Drive. Ela depende do Google Play services; sem ele, **Conectar** avisa que não é possível.

A **vibração ao tocar** também não pede permissão: o app usa o retorno tátil do Android (`View.performHapticFeedback`), que segue o ajuste de vibração de toque do celular (nas configurações de som e vibração do Android). Com esse ajuste desligado, nada vibra, mesmo com a opção ligada no app. Por isso o app não declara `VIBRATE`; sem ela, o `navigator.vibrate` usado no site não faz nada dentro do app.

O Health Connect exige uma política de privacidade: ela aparece numa tela do próprio app (aberta a partir das permissões do Health Connect) e no site, em [`/privacidade.html`](public/privacidade.html).

### Lembretes de caminhada

- Um alarme por dia da semana escolhido, no horário escolhido. Cada um, ao tocar, agenda o da semana seguinte; os alarmes também são refeitos ao reiniciar o celular, ao atualizar o app, ao mudar o fuso ou a hora e a cada abertura do app.
- A notificação "**Hora da caminhada 👟**" mostra os passos de hoje e quanto falta para a meta, quando o app consegue ler (por exemplo, "Você está em 3.240 passos. Faltam 4.760 para a meta."). Tocar nela abre o app.
- Com a opção de avisar **só abaixo da meta**, o app lê os passos na hora do lembrete e não avisa se a meta já foi batida. Isso depende da permissão de leitura em segundo plano; sem ela, o lembrete sempre aparece.
- O plano fica salvo no aparelho (o app nativo guarda a última versão enviada pela interface).

### Sono, exercício e peso

Regras para o dia D (no fuso de cada registro), em `health/HealthDay.kt`:

- **Sono:** a noite que termina em D, ou seja, as sessões que terminam depois das 18:00 da véspera e até as 18:00 de D (um cochilo à tarde soma; o sono da noite fica para o dia seguinte). Conta o tempo da sessão menos as fases acordado (acordado, fora da cama, acordado na cama), e sessões sobrepostas (celular e relógio) contam uma vez. A faixa do app vem dos minutos: menos de 6 h, de 6 h a 8 h (inclusive) ou mais de 8 h.
- **Exercício:** as sessões que começam em D, somadas por tipo. Caminhada e trilha viram **Caminhada**; musculação, levantamento de peso e calistenia, **Musculação**; pilates, **Pilates**; os outros (corrida, bicicleta, natação, ioga…) entram como **Outro**, com os minutos. Com vários tipos, vale o que tem mais minutos, com o total do dia.
- **Peso:** a última pesagem de D, com uma casa decimal.

### Lembrete de registro

- Vem desligado; liga em **Ajustes → Lembrete de registro** ou no cartão **Primeiros passos** do Registrar.
- Um alarme por dia, no horário escolhido (padrão 21:00), refeito do mesmo jeito que os de caminhada (reinício, atualização, fuso, hora e cada abertura do app). Canal de notificação próprio: **Lembrete de registro**.
- A notificação "**Como foi seu dia? 📝**" diz "Registre seu dia. Leva menos de um minuto."; no dia da pesagem (`weighInDay`, domingo por padrão), "Hoje é dia de pesagem ⚖️ Registre seu dia e o peso.". A cada duas semanas, a partir do dia das próximas fotos (`photosFrom`), ela fala também das fotos, até elas serem tiradas. Tocar nela abre o Registrar no dia do lembrete.
- **Não toca se o dia já tem registro.** A interface manda ao app os dias registrados das últimas duas semanas depois de cada carga e de cada gravação; na hora do lembrete, o app também consulta a nuvem (`GET` dos registros do dia no Firebase, com limite de 5 s). Se qualquer um disser que o dia tem registro, o aviso não aparece; sem internet, vale só a lista do aparelho.

### Bloqueio do app

Em **Ajustes → Segurança e privacidade**, **Bloquear o app** faz o Áureo pedir a digital, o rosto ou o bloqueio de tela do celular (PIN, padrão ou senha) antes de mostrar qualquer coisa. Quem confere é o Android, no aviso do próprio sistema ([`BiometricPrompt`](https://developer.android.com/reference/androidx/biometric/BiometricPrompt)): o app só recebe "confirmado" ou "não confirmado" e nunca vê nem guarda a digital. Ligar e desligar pedem, cada um, uma confirmação.

Logo depois de criar a conta ou de entrar, o app pergunta "**Abrir com a digital?**", uma vez por aparelho (se o celular tiver bloqueio de tela). **Ativar digital** liga este mesmo bloqueio: a sessão já fica guardada, então a digital passa a abrir o app sem a senha, que **não é guardada em lugar nenhum**.

- **Ao abrir**, o app começa bloqueado e o aviso do sistema aparece sozinho. Enquanto isso, nada do app existe na tela: nem os registros, nem as fotos, nem o registro privado, nem a tela de login. Se a pessoa cancelar, fica a tela de bloqueio com o botão **Desbloquear** e o motivo em uma linha.
- **Ao voltar** para o app, ele bloqueia de novo se ficou fora da tela pelo tempo escolhido: **imediatamente**, **1 minuto** (padrão) ou **5 minutos**. Idas rápidas à câmera, ao seletor de arquivos, à folha de compartilhamento ou ao Health Connect cabem nesse tempo e não pedem nada; com "imediatamente", cada saída pede a confirmação uma vez. O que estava sendo preenchido continua lá depois de desbloquear, e o toque no lembrete de registro ainda abre o dia certo.
- **Ocultar nos apps recentes** (ligado por padrão, e só vale com o bloqueio ligado) esconde o conteúdo na lista de apps recentes e **bloqueia capturas e gravações de tela** (`FLAG_SECURE`). Além disso, com o bloqueio ligado, o conteúdo é coberto assim que o app sai da tela.
- **Sem digital cadastrada**, o mesmo aviso aceita o PIN, o padrão ou a senha: remover a digital não tranca ninguém do lado de fora.
- **Sem bloqueio de tela no celular** não há com o que confirmar: o interruptor fica desligado, com a explicação. Se o bloqueio de tela for removido depois, o app desliga o bloqueio sozinho e avisa uma vez, em vez de ficar trancado.
- As opções ficam **só no aparelho** (não vão para o Firebase) e não dependem de nenhuma chave guardada: depois de trocar de celular, o bloqueio passa a usar a digital ou o PIN do aparelho novo.

O bloqueio protege contra quem pega o celular já desbloqueado; ele não criptografa os dados guardados no aparelho. No site, a seção não aparece. As regras ficam em [`src/lib/app-lock.js`](src/lib/app-lock.js), a tela em [`src/components/AppLock.jsx`](src/components/AppLock.jsx) e a parte nativa em `lock/AppLock.kt`.

### Atalhos do ícone

Toque e segure o ícone do Áureo na tela inicial: aparecem **Registrar hoje**, **Fotos de progresso** (abre o Registrar de hoje com o cartão das fotos à vista) e **Relatório**. Na maioria das telas iniciais, dá para arrastar um atalho para fora do menu e deixá-lo fixo. Funcionam com o app fechado ou aberto, e o [bloqueio do app](#bloqueio-do-app) continua vindo antes de qualquer tela.

São atalhos estáticos (`res/xml/shortcuts.xml`), que existem desde a instalação. O toque passa por uma activity sem tela (`shortcuts/AppShortcuts.kt`), que traz o app de volta sem recarregá-lo; o plugin avisa a interface com o evento `appShortcut`, e [`src/components/app-shortcuts.js`](src/components/app-shortcuts.js) troca de tela.

### Widgets da tela inicial

Segure um ponto vazio da tela inicial, toque em **Widgets** e procure por **Áureo**. São dois, e tocar em qualquer ponto deles abre o **Registrar** de hoje:

- **Hoje** (2×2): os **passos de hoje** em um anel dourado que se completa na meta e se o dia **já tem registro**; esticado para os lados, mostra também a porcentagem da meta e a **sequência na dieta**.
- **Semana** (4×1, estica para os lados): os **sete dias da semana**, de domingo a sábado, cada um com a sua marca (dieta cumprida em dourado, não cumprida em rosa, sem registro vazio, hoje com um anel em volta), a **sequência na dieta** e os **passos de hoje**. Estreito, os textos encurtam; baixo (tela inicial deitada), ficam só os dias, com a sequência e os passos ao lado quando há largura.

Os dois usam os mesmos dados e são redesenhados juntos:

- Os passos são lidos do Health Connect pelo próprio app nativo. Os widgets se atualizam quando o app é aberto ou salva um registro, na virada do dia e, sozinhos, a cada 30 minutos (a leitura com o app fechado depende da [leitura em segundo plano](#limitações); sem ela, fica o último número lido hoje).
- Passos de ontem nunca aparecem como de hoje, e uma sequência que já se quebrou some. Um registro feito em outro aparelho só aparece nos widgets depois de abrir o app neste.
- Os widgets ficam à vista mesmo com o [bloqueio do app](#bloqueio-do-app) ligado. Por isso só recebem a sequência, a meta de passos, os dias com registro e, dos últimos 14 dias, se a dieta foi cumprida: peso, fotos, anotações e o registro privado nunca chegam a eles. Eles não consultam a internet.

As regras e os textos ficam em `widget/TodayWidgetState.kt` e `widget/WeekWidgetState.kt` (testados em `TodayWidgetStateTest` e `WeekWidgetStateTest`), o desenho em `widget/TodayWidget.kt` e `widget/WeekWidget.kt` e o envio dos dados em [`src/components/widget-sync.js`](src/components/widget-sync.js). `WidgetResourcesTest` e `AppShortcutsTest` conferem o que o Android só leria no aparelho: o manifesto, os arquivos de `res/xml` e os layouts dos widgets.

### Backup automático do Android

Os dados do app entram no backup automático do Google, na conta de quem usa o aparelho: o cache dos registros, os ajustes, o que é só do aparelho (o registro privado inclusive) e a sessão do login. O código de sessão guardado pela parte nativa (`cloud_auth`) fica de fora. As **fotos de progresso ficam fora desse backup em nuvem** (`data_extraction_rules.xml` e `backup_rules.xml`), porque o Android limita cada app a 25 MB e, acima disso, não copia nada; para elas valem o [backup completo](#-backup-completo) dos Ajustes, que pode ser salvo direto no Google Drive pela folha de compartilhamento, e o [backup no Google Drive](#backup-no-google-drive), que as envia sozinho. No Android 12 ou superior, a transferência direta de um aparelho para outro, na troca de celular, leva tudo, fotos inclusive.

### Limitações

- **Os passos sincronizam ao abrir o app** (ou quando ele volta para a tela). Não há envio ao banco em segundo plano.
- **O backup no Google Drive também só roda com o app aberto.** Uma foto tirada e o app fechado em seguida, antes do envio, sobe na próxima abertura.
- O Samsung Health envia os passos ao Health Connect de tempos em tempos, não a cada passo: o número pode ficar alguns minutos atrás do que aparece no Samsung Health.
- Sem permissão extra, o Health Connect só entrega dados a partir de 30 dias antes da primeira permissão concedida.
- **O lembrete condicional depende da leitura em segundo plano**, que só existe com um Health Connect recente (em geral, Android 15 ou mais novo); quando o aparelho não tem o recurso, o app nem pede essa permissão. Se a leitura falhar na hora, o lembrete aparece mesmo assim.
- No Android 14 ou mais novo, a permissão de **Alarmes e lembretes** começa desligada para apps novos como este: o lembrete chega em horário aproximado (em geral, alguns minutos depois; com o celular parado e a tela apagada, pode demorar um pouco mais). Abrir o app logo depois do horário não cancela um lembrete que ainda não chegou. Para o minuto exato, ligue em **Ajustes → Apps → Áureo → Alarmes e lembretes**.
- **Sono, exercício e peso são lidos com o app aberto** (ao abrir um dia no Registrar e ao voltar para a tela). O relógio sincroniza com o Samsung Health, e o Samsung Health com o Health Connect, de tempos em tempos: um treino recém-terminado pode levar alguns minutos para aparecer.
- **Os batimentos também só são lidos com o app aberto**: os dos últimos 30 dias ou, depois de uma ausência maior, desde a última leitura (até um ano), para o histórico não ficar com um buraco. Os passos seguem a mesma regra. O Samsung Health não envia a medição contínua ao Health Connect na hora: a média de hoje pode ficar algumas horas atrás da que aparece no relógio, e um dia só tem número depois que alguma medida chega. Para o detalhe por hora e os exercícios, o app lê todas as medidas de hoje e de ontem a cada abertura e, na primeira vez, as do último mês, dez dias por vez. O pico de um exercício só aparece se o relógio o registrou (iniciado nele ou detectado sozinho); apagar o exercício no Samsung Health o tira daqui na leitura seguinte, enquanto o dia ainda é relido. A frequência de repouso não é lida, porque o envio dela não é garantido.
- Um registro salvo antes de o relógio sincronizar fica como está; ao abrir o dia de novo, os campos que ficaram vazios são preenchidos (e o botão vira **Atualizar registro**).
- **O tamanho dos widgets depende da tela inicial** (a grade de cada launcher é diferente): o Semana escolhe o desenho pelo espaço que recebe, e em uma grade apertada pode aparecer na forma estreita ou só com os dias.
- Em celulares Samsung, se o Áureo estiver em **Apps em suspensão profunda** (Ajustes → Bateria → Limites de uso em segundo plano), os lembretes podem não tocar. Coloque o app em **Apps que nunca são suspensos** ou deixe a bateria dele como **Irrestrita** (Ajustes → Apps → Áureo → Bateria). "Forçar parada" também cancela os alarmes até o app ser aberto de novo.

### Conferir a ligação com o relógio

Os dados passam por quatro pontos: relógio → Samsung Health → Health Connect → Áureo. Se algo não chega, **Ajustes → Passos e lembretes → Conferir a ligação** mostra a hora do último dado de cada tipo, diz **em que ponto o caminho parou** e traz o botão que resolve:

- o Áureo sem permissão: pede ali mesmo;
- o Samsung Health sem permissão para gravar no Health Connect: abre as permissões dele;
- dados atrasados: abre o Samsung Health, que recebe o que o relógio guardou quando a tela inicial dele é puxada para baixo.

Na volta, o app confere sozinho, algumas vezes em 40 segundos, e avisa o que chegou. Só a hora do último dado é lida para isso, nenhum valor.

### Desenvolvimento

**Pré-requisitos:** Node.js 24 ou superior (o CLI do Capacitor 9 exige; o site continua funcionando no 22), JDK 21 e o Android SDK (platform 37; o Gradle baixa as build-tools), indicado por `ANDROID_HOME` ou por `sdk.dir` em `android/local.properties`.

```bash
npm run android:sync           # build do site e cópia para o projeto Android (cap sync android)
npm run android:build          # sync + APK de debug em android/app/build/outputs/apk/debug/
npm run android:build:release  # sync + APK de release (assinado só com as variáveis abaixo)
npx cap open android           # abre o projeto no Android Studio
(cd android && ./gradlew :app:testDebugUnitTest)  # testes JVM dos lembretes, das regras de sono/exercício, do bloqueio, da autorização do Drive, dos widgets e dos atalhos
node scripts/generate-icons.js                    # refaz ícones e splash a partir de assets/icon.svg
```

A interface fala com o Android só por [`src/native/index.js`](src/native/index.js), cujo comentário no topo descreve o contrato. No navegador, as mesmas funções respondem com valores seguros (`isNativeApp()` é `false`, status `'unavailable'`, nenhum passo e nenhum lembrete). O lado nativo fica em `android/app/src/main/java/com/diettracker/app/`:

| Arquivo                           | O que faz                                                                 |
| --------------------------------- | ------------------------------------------------------------------------- |
| `DietNativePlugin.kt`             | Plugin Capacitor `DietNative`: métodos chamados por `src/native/index.js` |
| `health/HealthSteps.kt`           | Disponibilidade, permissões e passos agregados por dia no Health Connect  |
| `health/HealthDay.kt`             | Sono, exercício e peso de um dia (regras do dia e leitura)                |
| `health/HealthHeart.kt`           | Batimentos: média, mínima, máxima, 24 horas e pico de cada exercício      |
| `health/HealthLink.kt`            | Último dado que chegou de cada tipo e atalho para o Samsung Health        |
| `health/PrivacyPolicyActivity.kt` | Política de privacidade exigida pelo Health Connect                       |
| `walk/WalkPlan.kt`                | Plano salvo no aparelho, cálculo do próximo alarme e texto da notificação |
| `walk/WalkReminders.kt`           | Alarmes (`AlarmManager`), canal e notificação                             |
| `walk/WalkReceivers.kt`           | Disparo do lembrete e reagendamento (reinício, atualização, fuso, hora)   |
| `log/LogReminder.kt`              | Lembrete de registro: plano, dias registrados, consulta à nuvem e textos  |
| `log/LogReminders.kt`             | Alarme diário, canal e notificação do lembrete de registro                |
| `log/LogReceivers.kt`             | Disparo (confere se o dia já tem registro) e reagendamento                |
| `lock/AppLock.kt`                 | Bloqueio do app: situação do aparelho, aviso do sistema e tela protegida  |
| `update/AppUpdate.kt`             | Aviso de atualização: assinatura do app instalado e links no navegador    |
| `drive/DriveAuth.kt`              | Backup no Drive: autorização pelo Google Play services e entrega do token |
| `widget/TodayWidget.kt`           | Widget Hoje, e a leitura dos dados e a atualização dos dois widgets       |
| `widget/WeekWidget.kt`            | Widget Semana: os sete dias, a sequência e os passos de hoje              |
| `shortcuts/AppShortcuts.kt`       | Atalhos do ícone: destinos e a activity que repassa o toque ao app        |
| `haptics/Haptics.kt`              | Vibração ao tocar: o retorno tátil do Android para cada tipo de toque     |

### Assinatura do APK

O Android só instala uma versão nova por cima da anterior se as duas forem assinadas com a mesma chave. O workflow `.github/workflows/android.yml` assina o release com estes _secrets_ do repositório (**Settings → Secrets and variables → Actions**):

| Secret                      | O que é                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------ |
| `ANDROID_KEYSTORE_BASE64`   | O arquivo do keystore (`.jks` ou `.p12`) codificado em base64                        |
| `ANDROID_KEYSTORE_PASSWORD` | A senha do keystore                                                                  |
| `ANDROID_KEY_ALIAS`         | Opcional: o nome (alias) da chave dentro do keystore. Sem ele, vale `diet-tracker`   |
| `ANDROID_KEY_PASSWORD`      | Opcional: a senha da chave. Sem ele, vale a do keystore (o padrão do formato PKCS12) |

Para criar a chave uma única vez (guarde o `.jks` e as senhas fora do git: sem eles, não dá mais para atualizar por cima):

```bash
keytool -genkeypair -v -keystore diet-tracker-release.jks -alias diet-tracker \
  -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 diet-tracker-release.jks > keystore.b64   # no macOS: base64 -i diet-tracker-release.jks -o keystore.b64
gh secret set ANDROID_KEYSTORE_BASE64 < keystore.b64  # ou cole o conteúdo no GitHub
```

O [backup no Google Drive](#backup-no-google-drive) também depende dessa chave: o Google reconhece o app Android pelo pacote e pelo **SHA-1** do certificado, cadastrados no cliente OAuth do Google Cloud. Um APK assinado com outra chave não consegue conectar ao Drive.

Sem os dois primeiros _secrets_, cada build é assinado com uma chave temporária criada no próprio job: o APK funciona, mas para instalar uma versão nova é preciso desinstalar a anterior (o resumo do job avisa, e o [aviso de atualização](#atualizações-do-app) do app também). A impressão digital do certificado usado em cada build aparece no resumo do job e vai para as notas do release. Para assinar localmente, use as variáveis de ambiente `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` e `ANDROID_KEY_PASSWORD` antes de `npm run android:build:release`.

## Próximos passos

### Feito

- [x] Gravação registro a registro, com fila offline (antes, a coleção inteira era regravada e podia apagar dados).
- [x] Data de hoje calculada no fuso local (antes, depois das 21h já aparecia o dia seguinte).
- [x] Correções: sono vazio aparecia como "> 8h", desmarcar o exercício mantinha a duração, CSV não escapava aspas, períodos contavam um dia a mais, exclusão não avisava falhas, favicon inexistente.
- [x] Edição de dias já registrados e validação do formulário.
- [x] Código dividido em componentes e módulos de lógica com testes.
- [x] Nova interface, acessibilidade (botões reais, `aria-label`, zoom liberado), ícone e manifesto para a tela inicial.
- [x] Relatório carregado sob demanda (pacote inicial de ~540 kB para ~190 kB).
- [x] `.gitignore`, `package-lock.json`, `"type": "module"` e configuração por variáveis de ambiente.
- [x] Dependências atualizadas (React 19, Vite 8, Tailwind CSS 4, Recharts 3), sem vulnerabilidades no `npm audit`.
- [x] PWA com _service worker_: o app abre offline e avisa quando há versão nova.
- [x] Fonte servida pelo próprio app, sem requisições a terceiros.
- [x] ESLint, Prettier, testes de ponta a ponta e CI no GitHub Actions.
- [x] Ajustes com metas configuráveis, backup em JSON (exportar e importar) e desfazer exclusão.
- [x] Tema preto e dourado, com ícones novos e cores dos hábitos verificadas por testes de contraste e de daltonismo.
- [x] Passos diários do Samsung Health (pelo app Android) no Registrar, no Histórico e no Relatório, e plano de caminhada com lembretes.
- [x] Compartilhar o resumo do relatório com o(a) nutricionista: imagem, texto para o WhatsApp e PDF com gráficos.
- [x] Login com e-mail e senha (Firebase Authentication) e regras do banco restritas à conta, com o passo a passo dentro do app.
- [x] Fotos de progresso (frente e lado) com guia de poses, câmera com temporizador, antes e depois e backup em zip, guardadas no aparelho.
- [x] Backup completo em um arquivo .zip (registros, passos, metas, fotos e registro privado), restauração com prévia e lembrete de backup dentro do app.
- [x] Meta de peso com previsão (faixa provável, prazo e ritmo necessário) e medidas corporais com histórico.
- [x] Resumo da semana no dia da pesagem, com a semana anterior ao lado.
- [x] Índice de rotina em base 100, com variação no mês, no ano e em 12 meses.
- [x] Resumo para o médico, sem fotos, anotações nem o registro privado.
- [x] Longo prazo no relatório: mês a mês, ano contra ano e retrospectiva do ano.
- [x] Nome e ícone próprios: Áureo, com o monograma Á.
- [x] Widget na tela inicial do Android: passos de hoje, registro do dia e sequência na dieta.
- [x] Registros que somem da nuvem continuam no aparelho, e outra conta não abre os dados guardados nele.
- [x] Tema claro (branco e dourado) opcional, ou automático conforme o aparelho; o padrão continua preto e dourado.
- [x] Bloqueio do app Android com a digital, o rosto ou o bloqueio de tela do celular, com o conteúdo oculto nos apps recentes.
- [x] Backup automático das fotos de progresso e do registro privado no Google Drive da própria pessoa (opcional; falta só a configuração no Google Cloud para ligar).
- [x] Registrar mais curto, cartão de primeiros passos (fechar o banco, digital e lembrete) e a pergunta "Abrir com a digital?" depois do login.
- [x] Cabeçalho do dia com o anel dos hábitos, movimento curto (troca de tela, números, gráficos e o salvar) que respeita "reduzir movimento", e tema escolhido por cartões com miniatura.
- [x] Aviso de atualização dentro do app Android, com download pelo navegador e alerta quando a assinatura do APK novo é diferente da instalada.
- [x] Média diária, pico e hora do pico dos batimentos medidos pelo relógio, no Registrar, no relatório, no resumo para o médico e nos backups.
- [x] Sono medido pelo relógio: horários, regularidade, fases e a relação com os batimentos, com histórico na nuvem.
- [x] Batimentos hora a hora, com o pico de cada exercício ligado sozinho pelo horário do relógio, dia típico e conferência da ligação com o relógio.
- [x] App Android: atalhos no ícone (Registrar hoje, Fotos de progresso e Relatório), widget Semana e vibração pelo retorno tátil do sistema.
- [x] Hábitos personalizados (sim ou não, ou contagem com meta), marcados com um toque no Registrar.
- [x] Diário de refeições por foto: um toque no Registrar, Histórico → Fotos → Refeições, imagem do dia para compartilhar e as fotos no backup completo e no do Google Drive.

### A fazer

- [ ] Frequência cardíaca de repouso no resumo para o médico, se o Samsung Health a enviar.
- [ ] Exames e consultas.
- [ ] Mais metas configuráveis (sono mínimo etc.).

## Licença

Ainda não definida.
