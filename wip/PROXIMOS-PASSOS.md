# Próximos passos (rodada 3)

Pasta temporária. Guarda o trabalho interrompido em 22/12/2026, 01:35 UTC, quando o uso do limite de 5 horas chegou a 72% com oito agentes em paralelo. Esta pasta sai do repositório antes do pull request.

## Estado em 22/12/2026, 11:45 UTC: projeto pausado pelo dono

O dono pediu para parar o projeto por enquanto e só resolver a lista dele. Não há retomada agendada: retomar apenas quando ele mandar.

O que ele resolveu nesta data:

- Nome do app escolhido: **Áureo**. Falta desenhar o ícone e trocar o nome exibido (o `appId` `com.diettracker.app` não muda).
- Login: a chave de API da Web chegou pela conversa (não está gravada aqui; dá para reler em Google Cloud → APIs e serviços → Credenciais → "Browser key (auto created by Firebase)"). Testada contra o Identity Toolkit com uma conta inexistente: a resposta foi `INVALID_LOGIN_CREDENTIALS`, a de quando o Authentication está iniciado e o provedor e-mail/senha está ligado.
- Secrets da assinatura: ele informa que colou os dois. Daqui não dá para conferir (a API de secrets devolve 403); a confirmação vem na primeira build, pela linha de assinatura nas notas do release.
- Os ramos `claude/wip-android-app` e `claude/wip-gold-theme` continuam existindo (só limpeza).

## Retomada em 22/12/2026, 12:00 UTC

O dono mandou seguir até estourar o semanal do Fable. Continuam valendo as outras duas travas: 70% da janela de 5 horas e 95% do semanal "all models" (`seven_day`). Se o Fable estourar, o trabalho é cortado sem aviso; há uma retomada agendada para 14:12 UTC (depois do reset das 14:00).

- **Login ligado** no ramo (`b8ceeba`): a chave é o padrão em `src/config.js`. Com ela: lint, formato, 589 testes unitários, build e e2e 187 de 187. Avisar o dono na entrega: criar a conta na versão nova, publicar as regras, desligar novos cadastros e restringir a chave às APIs Identity Toolkit e Token Service.
- **Agentes em andamento** (worktrees em `.claude/worktrees/agent-<id>`):
  - `aeec526b7fcdf301c`: backup completo **pronto e junto ao ramo** (no ramo do agente: 643 unitários e e2e 192 de 192). Agora faz um ajuste: exportar JSON e CSV pela folha de compartilhamento dentro do app Android, onde o download do navegador não funciona.
  - `a70738d960faaf9a7`: backup no Drive; juntou o ramo e está escrevendo testes; faltam tela, parte nativa, guardas e README.
  - `a3c57f5bc8970dea0`: meta de peso com previsão e medidas corporais; base `9d7106e`, portas 9651/4401/4403, capturas em `round3-goal`.
- **Ícone do Áureo**: quatro opções enviadas ao dono (espiral áurea, monograma Á, phi, barras áureas), cada uma em fundo preto e branco; aguardando a escolha. O gerador dos SVG e da página de comparação está em `wip/marca/gen.py` (`python3 gen.py` cria `aureo.html` e os SVG; a captura é feita com o Playwright).
- **Troca do nome para Áureo**: 94 ocorrências de "Diet Tracker" em 41 arquivos. Fazer depois de juntar os agentes, em um commit só. Não mudar identificadores: `appId`, `BACKUP_APP`, nomes de arquivo de backup já exportados, o nome `diet-tracker.apk` e o formato do título do release que `src/lib/app-update.js` lê (ou deixar o leitor tolerante aos dois nomes).

## Corte e retomada em 22/12/2026

- 12:22 UTC: o semanal do Fable chegou a 100% e os três agentes foram cortados. Nada se perdeu (todos tinham commits recentes).
- 14:12 UTC: limites renovados (5 horas, semanal e Fable em 0%). Os três agentes foram retomados com SendMessage: Drive (`a70738d960faaf9a7`), meta de peso e medidas (`a3c57f5bc8970dea0`) e o ajuste das exportações JSON/CSV no Android (`aeec526b7fcdf301c`).
- O e2e do conjunto com o backup completo junto passou: 192 de 192 (ramo em `879e17a`).
- Semana nova: valem 70% da janela de 5 horas e 95% do semanal "all models". O dono ainda não disse se quer um teto semanal menor para esta semana.

## Estado em 22/12/2026, 14:40 UTC

- Junto ao ramo (`da042bf`): o ajuste das exportações no app Android (backup em JSON, CSV de Ajustes e do Relatório e a exportação da tela de erro saem pela folha de compartilhamento; uma exportação por vez). No ramo do agente, sobre o mesmo código: 650 unitários e e2e 194 de 194. No conjunto eu rodei lint, formato, 650 unitários e build.
- Agentes em andamento: Drive (`a70738d960faaf9a7`), meta de peso e medidas (`a3c57f5bc8970dea0`) e, novo, histórico de longo prazo com índice base 100 e resumo para o médico (`acb46740db29f26da`, portas 9661/4411/4413, capturas em `round3-history`).
- O resumo para o médico deixa um ponto marcado para as medidas corporais; ligar depois de juntar o ramo da meta.

## PAUSA em 22/12/2026, 14:50 UTC, a pedido do dono

O dono pediu para pausar o projeto: quer usar o Fable para outras coisas até o Natal. **Não há retomada agendada e nenhum agente rodando. Só retomar quando ele mandar.**

Estado do ramo `claude/optimistic-maxwell-awul4t` (tudo no GitHub): login ligado com a chave do projeto, backup completo em um arquivo com restauração e lembrete, exportações pela folha de compartilhamento no app Android. No conjunto: lint, formato, 650 testes unitários e build; e2e 194 de 194 no ramo do agente sobre o mesmo código.

Trabalho parado, salvo em `wip/rodada3.bundle` (e nos worktrees, enquanto o contêiner viver):

| Ramo            | Ponta     | Onde parou                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wip/drive`     | `e280841` | Backup no Google Drive quase pronto: módulos, testes unitários e e2e (Drive e Google Identity falsos), tela em Ajustes, ponte e autorização no Android, README. Já contém o ramo de desenvolvimento até `da042bf`. Lint e 729 testes unitários passam. O agente estava conferindo as capturas de tela; **falta confirmar** build, e2e completo, checks do Android (Gradle) e ler o relatório final, que não chegou. |
| `wip/meta`      | `8856b28` | Meta de peso com previsão e medidas corporais quase prontas: folha da meta, formulário, relatório, resumo para compartilhar. Já contém o ramo até `da042bf`. Lint e 694 testes unitários passam. **Falta confirmar** build, e2e completo, capturas e o relatório final (formato dos dados, arquivos compartilhados, decisões para o dono).                                                                          |
| `wip/historico` | `9f20b9f` | Histórico de longo prazo, índice base 100 e resumo para o médico: só o começo (4 arquivos). O briefing completo está na conversa; em resumo: mês a mês, ano contra ano, retrospectiva, índice de rotina em base 100 com metodologia aberta, e resumo médico de 3, 6 ou 12 meses que não importa os módulos do registro privado nem das fotos (com guarda de teste).                                                 |
| `wip/widget`    | `d0876e4` | Só o começo (1 arquivo Kotlin).                                                                                                                                                                                                                                                                                                                                                                                     |

Ao retomar, nesta ordem: (1) terminar e juntar `wip/meta`; (2) terminar e juntar `wip/drive` (os dois mexem em Ajustes e no backup, então juntar um de cada vez e rodar tudo); (3) retomar o histórico e ligar as medidas ao resumo médico; (4) seguir a fila abaixo. Os agentes podem ser retomados com SendMessage se os worktrees ainda existirem (`a3c57f5bc8970dea0` meta, `a70738d960faaf9a7` Drive, `acb46740db29f26da` histórico); senão, restaurar o pacote e abrir agentes novos.

Pendências com o dono: escolher o ícone do Áureo (quatro opções enviadas; a sugestão foi o monograma Á); dizer o site dos exames; dizer se quer um teto semanal de uso menor.

## Sessão de 30 minutos em 22/12/2026, 15:19 a 15:49 UTC

O dono liberou 30 minutos de trabalho com o Opus 5.6. Depois disso o projeto **volta a ficar pausado**, sem retomada agendada: só retomar quando ele mandar.

Entrou no ramo `claude/optimistic-maxwell-awul4t`:

- **Meta de peso com previsão e medidas corporais** (`wip/meta`), conferidas; o texto do prazo passou a dizer quando o cenário mais lento passa da data.
- **Backup no Google Drive** (`wip/drive`), revisado e **desligado** até existir o ID de cliente OAuth. Corrigido na revisão: uma foto ilegível no aparelho fazia a sincronização recomeçar sem parar; agora avisa e segue com as outras.
- **Resumo da semana** no dia da pesagem (`week-summary.js`, `WeekSummaryCard.jsx`), recolhido por padrão.
- **Índice de rotina em base 100** no Relatório (`routine-index.js`, `RoutineIndexCard.jsx`).
- **Resumo para o médico** de 3, 6 ou 12 meses (`doctor-summary.js`, `DoctorSummaryCard.jsx`), já com as medidas; as travas de privacidade conferem os módulos novos.
- O resumo para o médico fica longe do registro privado no Relatório (o índice de rotina entre os dois), para poder ser mostrado na consulta.
- **Correção no bloqueio do app:** ao desbloquear, o foco ia para o título da página em vez de voltar para onde estava (controles com `transition-all` continuavam escondidos no primeiro instante).

Falta do histórico de longo prazo: as **telas** de mês a mês, ano contra ano e retrospectiva. A lógica está pronta e testada em `long-term.js` e `retrospective.js`, ainda sem nenhum componente.

Dicas para os testes: a suíte e2e divide bem em quatro partes (`--shard=i/4`), cada uma em um worktree próprio (o Vite recusa dois builds na mesma pasta) e com as quatro portas próprias (`E2E_MOCK_PORT`, `E2E_APP_PORT`, `E2E_AUTH_PORT`, `E2E_DRIVE_PORT`): cerca de 3 minutos em vez de 6.

Checks no conjunto (`0cbf119`): lint, formato e build limpos; 813 unitários; e2e completo 225 de 225. Android (`cap sync`, 67 testes JVM, lint e APK de depuração) passou em `7d7c9a8`; `android/` não mudou depois. Nada foi testado em um celular de verdade.

Ao retomar: (1) telas do histórico; (2) widget; (3) acabamento visual; (4) nome e ícone; (5) revisão de segurança, revisão de código e pull request.

## Regras de uso combinadas

- Parar perto de 70% do limite de 5 horas.
- Parar se o semanal "all models" chegar a 95%. O dono confirmou em 22/12: o número que ele vê como "all models" é o `seven_day` (86% às 11:41 UTC). O número mais alto (`seven_day_overage_included`, 94%) é o semanal do Fable, que ele liberou até estourar.
- O semanal renova às 14:00 UTC de 22/12.
- Ao parar: salvar o trabalho, atualizar estas anotações e avisar o dono.
- Dois ou três agentes em paralelo, não oito. Retomar um agente parado custa caro (o histórico dele é relido).

## O que já está no ramo `claude/optimistic-maxwell-awul4t`

Tudo com lint, formatação, build e testes unitários passando (234 de 234).

| Item                                                                       | Estado                                                  |
| -------------------------------------------------------------------------- | ------------------------------------------------------- |
| Assinatura do APK com dois secrets                                         | pronto; faltam os secrets no GitHub                     |
| Resumo para compartilhar (imagem, texto, impressão)                        | pronto; e2e 78 de 78 no ramo do agente                  |
| Samsung Health preenche sono, exercício e peso sozinho                     | pronto; e2e 82 de 82 no ramo do agente                  |
| Lembrete de registro à noite                                               | pronto                                                  |
| Pilates e Fisioterapia nas atividades                                      | pronto; e2e dos arquivos afetados passando              |
| Pesagem semanal no dia escolhido                                           | pronto; junto ao ramo                                   |
| Regras do backup automático do Android (sem as fotos)                      | pronto                                                  |
| Login com e-mail e senha (desligado até a chave de API chegar)             | pronto; junto ao ramo; lembrete nativo já manda o token |
| Fotos de progresso (frente e lado), acervo pronto para sincronizar         | pronto; junto ao ramo                                   |
| Registro privado (nome e ícone escolhidos no aparelho), histórico completo | pronto; junto ao ramo como um commit único              |
| Aviso de atualização dentro do app (consulta os releases do GitHub)        | pronto; junto ao ramo                                   |
| Bloqueio do app por digital, rosto ou bloqueio de tela                     | pronto; junto ao ramo                                   |

Com tudo isso junto (ponta `4a2055e`): 589 testes unitários passam; a suíte e2e completa (187) e os checks do Android (55 testes JVM, lint, APK de depuração) passaram no ramo do agente do bloqueio, cujo conteúdo é idêntico ao do ramo.

## Trabalho interrompido (em `wip/rodada3.bundle`)

Para restaurar: `git fetch wip/rodada3.bundle 'refs/heads/wip/*:refs/heads/wip/*'`. O pacote de 22/12, 12:20 UTC, tem `wip/drive`, `wip/meta` (meta de peso e medidas) e `wip/widget`.

| Ramo                                            | Base      | Onde parou                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wip/backup` (já junto ao ramo; fora do pacote) | `1eefbe9` | Backup completo em um .zip, restauração única com prévia e lembrete de backup: escritos, com lint, formatação e 586 testes unitários passando e o e2e novo (5 de 5). Faltam: juntar o ramo de desenvolvimento, rodada final de checks (a suíte e2e completa foi interrompida com 146 passando e 0 falhando), README, `public/privacidade.html` (linhas ~106-110) e três capturas de tela. |
| `wip/drive`                                     | `7e11d67` | Backup no Google Drive: API, autorização, fusão, sincronização e mock escritos (1.700 linhas, sem testes). Faltam: testes unitários e e2e, tela em Ajustes, método nativo no Android, guardas de privacidade, README com os passos do console.                                                                                                                                            |
| `wip/widget`                                    | `db16de7` | Só o começo (1 arquivo Kotlin).                                                                                                                                                                                                                                                                                                                                                           |

Notas do backup completo, para quem terminar:

- A importação de fotos ficou estrita: só nomes `AAAA-MM-DD_(frente|lado).jpg`; um zip montado à mão é recusado inteiro. Conferir com o dono.
- A linha "Importar fotos (.zip)" saiu; "Exportar fotos (.zip)" foi para Dados → Outras exportações.
- O backup conta como feito quando a folha de compartilhamento devolve `shared: true`; o app não sabe se o envio ao Drive terminou.
- `clock.fastForward` do Playwright falha em saltos acima de uns 24 dias.
- Arquivos compartilhados tocados: `src/App.jsx`, `SettingsView.jsx`, `photos/PhotosSettings.jsx`, `src/lib/zip.js`, `photos.js`, `photo-archive.js`, testes e2e de fotos e do aviso de atualização.

Como retomar um agente: os worktrees ficam em `.claude/worktrees/agent-<id>` enquanto o contêiner viver; se ele tiver sido reciclado, restaurar do pacote e abrir um agente novo com o resumo acima.

## Especificação resumida de cada frente

Os pedidos completos estão no histórico da conversa (chamadas da ferramenta de agentes).

- **Pesagem semanal:** ajuste `weighInDay` (0 a 6, padrão 0 = domingo), sincronizado. Campo de peso em destaque nesse dia e atrás de um link nos outros; sempre visível se o dia já tem peso. Aviso de pesagem esquecida por dois dias. Gráfico e resumo adaptados a dados semanais (sem média móvel de 7 dias).
- **Fotos de progresso:** frente e lado por dia, silhuetas de pose, câmera no app com temporizador e fantasma da foto anterior, alternativa por arquivo. **As fotos ficam só no aparelho** (IndexedDB) e nunca vão para a rede. Aba Fotos no Histórico com linha do tempo e antes/depois. Backup em .zip. Plugins: `@capacitor/share` 9.0.2 e `@capacitor/filesystem` 9.0.0.
- **Login:** Firebase Authentication por e-mail e senha via REST. Chave vazia em `VITE_FIREBASE_API_KEY` mantém o app como hoje. O caminho dos dados não muda; as regras fixam o UID. Um 401 ou 403 nunca descarta alteração pendente. Ajustes → Conta mostra as regras prontas para colar. No Android, `CloudAuth.authorizedUrl(context, url)` deve envolver o GET do lembrete de registro.
- **Bloqueio por digital:** BiometricPrompt com PIN de reserva; bloqueio ao abrir e ao voltar depois de um tempo; sem laço de bloqueio com câmera e telas do sistema; opção de ocultar nos apps recentes.
- **Aviso de atualização:** consulta o release mais recente no GitHub, compara com o build instalado, avisa no Registrar e em Ajustes. O workflow grava o SHA-256 do certificado nas notas do release; se for diferente do instalado, o app avisa que é preciso desinstalar antes.
- **Widget:** passos do dia com anel, estado do registro, sequência na dieta e atalho para o Registrar. `RemoteViews`, sem Glance.

## Mudanças de rumo depois da primeira parada

- **Tudo com cópia na nuvem.** O dono pode trocar de celular e prefere o Google Drive. O backup automático no Drive (fotos e registro privado) passou para a primeira entrega, logo depois de juntar fotos, login e registro privado. Ideia: um único "Entrar com Google" que protege o banco (Firebase Auth com o provedor Google) e libera o Drive. No Android, autorização nativa com a impressão digital da chave fixa; no site, Google Identity Services. Testar com um Drive simulado.
- **Lojas prontas para sincronizar.** As lojas de fotos e do registro privado ganham data de alteração, marca de exclusão, aviso de mudanças e gravação com origem remota.
- **Registro privado genérico.** O repositório é público: o código não diz o que o registro guarda. O nome e o ícone são escolhidos no aparelho. Ao juntar esse ramo, usar `git merge --squash`, porque o histórico dele tem o texto antigo.
- **Backup do Google.** Os dados do app entram no backup automático, menos as fotos (limite de 25 MB do Android).

## Decisões do backup no Drive (conferir com o dono)

- Pasta oculta do app no Drive (`appDataFolder`, escopo `drive.appdata`): privada, sem link de compartilhamento, fora da busca. Um arquivo por foto e um `manifest.json` com o índice das fotos e o registro privado.
- Sem criptografia por cima: a proteção é a da conta Google.
- Sincroniza só com o app aberto (ao abrir, ao voltar, depois de mudanças e pelo botão).
- Android: `AuthorizationClient` do Google Play services; site: Google Identity Services com `VITE_GOOGLE_CLIENT_ID`.
- "Entrar com Google" único para o banco (Firebase `signInWithIdp`) fica como passo seguinte, fora do primeiro corte.
- O briefing completo do agente está no histórico da sessão; ao retomar, mandar o agente `wip/drive` juntar o ramo de desenvolvimento e seguir.

## Pontos de integração já conhecidos

- Passar `settings.weighInDay` ao lembrete de registro e cobrir com um teste e2e.
- Preenchimento automático do peso em dia que não é de pesagem: manter (o campo aparece quando há valor).
- Guardar `sleepMinutes` no registro quando o sono vem do Samsung Health (para a média de sono no histórico).
- O canal de notificação "Lembrete de registro" bloqueado sozinho não é percebido pelo app.
- Dois agentes fizeram a mesma correção em `tests/e2e/app.spec.js` (`exact: true` nos botões de duração); já está no ramo.

## Fila da primeira entrega, na ordem

1. Terminar e juntar o backup completo (`wip/backup`).
2. Terminar e juntar o backup no Google Drive (`wip/drive`); depois, "Entrar com Google" único para o banco.
3. Meta de peso com previsão e medidas corporais no dia da pesagem.
4. Resumo da semana no dia da pesagem.
5. Histórico de longo prazo (mês a mês, ano contra ano, retrospectiva, índice base 100) e resumo para o médico, sem o registro privado e sem as fotos.
6. Widget na tela inicial (`wip/widget`).
7. Acabamento visual de todas as telas (avaliar tema claro branco e dourado).
8. Nome e ícone próprios: recomeçar os conceitos e deixar o dono escolher.
9. Revisão de segurança do diff completo, revisão de código, capturas de tela, README, remover a pasta `wip/`, abrir o pull request, mostrar as telas e pedir o ok antes de juntar na main.

## Segunda entrega

Hábitos personalizados (a água vira um deles), diário de refeições por foto, frequência cardíaca de repouso no resumo médico, fotos e registro privado na nuvem com criptografia, exames e consultas com importação do site que o dono usa.

## Ideias recusadas (não propor de novo)

Composição corporal pelo relógio, conquistas, lembrete inteligente de passos, acesso de leitura para a nutricionista, app no relógio, IA no diário de refeições, compromissos com recompensa e penalidade.

## Decisões pendentes do dono

- Secrets da assinatura: o dono informa que colou; confirmar na primeira build.
- Login: chave recebida e provedor ligado (ver o estado de 22/12). Falta, com a versão nova instalada: criar a conta, desligar novos cadastros e publicar as regras.
- Google Drive: passos no console do Google Cloud (API do Drive, tela de consentimento, clientes OAuth), junto com o dono quando o recurso estiver pronto.
- Nome escolhido: Áureo. Falta aprovar o ícone.
- Dizer qual site usa para os exames.
- Visibilidade do registro privado: o repositório é público, então o código desse recurso ficaria visível. Decidir entre publicar assim mesmo ou tornar o repositório privado antes (o aviso de atualização e o link do APK dependem de o repositório ser público).
