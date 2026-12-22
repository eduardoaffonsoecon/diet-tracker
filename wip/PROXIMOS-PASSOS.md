# Próximos passos (rodada 3)

Pasta temporária, com o estado do trabalho entre uma sessão e outra. **Sai do repositório antes do pull request.** O histórico das sessões anteriores está no git (`git log -p -- wip/PROXIMOS-PASSOS.md`).

## Estado em 22/12/2026, fim da sessão de 50 minutos (20:07 a 20:57 UTC)

**Projeto pausado a pedido do dono, sem retomada agendada. Só retomar quando ele mandar.** Nada foi para a `main`: a versão que ele usa continua a mesma (`android-v3`).

A primeira entrega está completa no ramo `claude/optimistic-maxwell-awul4t`. Entrou nesta sessão:

- **Nome Áureo e ícone** (monograma Á em fundo preto, escolhido pelo dono), no site, no app Android, no relatório impresso e na imagem de compartilhar. Identificadores não mudaram (`appId`, `BACKUP_APP`, nomes de arquivo, `diet-tracker.apk`).
- **Longo prazo no Relatório:** mês a mês, ano contra ano e retrospectiva.
- **Widget da tela inicial** (`widget/TodayWidget.kt`, `widget/TodayWidgetState.kt`).
- **Registro privado em tom pérola** no lugar do rosa, que lembrava o alerta de dieta não cumprida.
- **Capturas do README** refeitas com o nome e o ícone novos.
- **Revisão de segurança** do diff completo, com as correções abaixo.
- **Assinatura confirmada:** a build do ramo no GitHub saiu com a chave fixa (`SIGNING: release`, certificado `cae619c1…88889c`). Os secrets estão certos.

Checks no conjunto: lint, formato e build limpos; 833 testes unitários; e2e completo 235 de 235. Android: 77 testes JVM, lint sem erros e APK de depuração; no GitHub, o APK de release também sai.

### Revisão de segurança: o que mudou

- Banco apagado (ou sem a maior parte dos registros): os registros ficam no aparelho e o app pergunta antes de excluir. Os passos voltam sozinhos.
- Outra conta não abre os dados guardados no aparelho, a menos que as regras do banco a aceitem.
- O código de sessão da parte nativa saiu do backup automático do Google.
- O build do APK não roda mais scripts de instalação de pacotes no job que recebe a chave, nem guarda a credencial do git.
- Drive: arquivo ilegível fica guardado com outro nome; datas absurdas são ignoradas; o aviso de apagar a cópia fala dos outros aparelhos.
- Textos: onde fica o registro privado, o backup automático do Android, o widget e a consulta ao GitHub.

### Revisão de segurança: o que ficou em aberto

- **O banco pode ainda estar aberto.** Só fecha quando o dono publicar as regras (Ajustes → Conta mostra o texto pronto). É o passo mais importante da entrega.
- **Decisão do dono:** o registro privado e a sessão do login entram no backup automático do Android, na conta Google dele (o texto do app já diz isso). Mantido porque ele prefere ter tudo na nuvem. Tirar: excluir `app_webview/Default/Local Storage` nas duas regras de backup.
- Separar a publicação do release em outro job, para que só ele tenha `contents: write`.
- Content-Security-Policy no `vercel.json`.
- Builds de depuração do Capacitor podem escrever os argumentos das chamadas no logcat (o APK publicado é o de release).
- Não revisados: leitura do Health Connect, junção dos ajustes (`settings.js`), auditoria das dependências.

## O que falta para publicar

1. Acabamento visual: avaliar um tema claro branco e dourado.
2. Ver o widget desenhado: ele compila e passa nos testes de regras e textos, mas ninguém viu ainda como fica na tela (a tentativa de desenhá-lo com o Robolectric parou no limite de downloads do Maven Central, erro 429).
3. Revisão de código do diff completo.
4. Remover `wip/`, abrir o pull request, mostrar as telas ao dono e **pedir o ok antes de juntar na `main`**.

Melhorias pequenas: guardar `sleepMinutes` no registro quando o sono vem do Samsung Health; botão que abre os ajustes de bloqueio de tela do Android; legenda da marca do registro privado no calendário; "Entrar com Google" único para o banco e o Drive; o canal de notificação bloqueado sozinho não é percebido pelo app.

## O que é do dono (junto com ele, na entrega)

- **Instalar a versão nova.** Só desta vez é preciso desinstalar a antiga, que aparece como "Diet Tracker": a chave mudou. A primeira atualização para uma versão com o aviso também é manual.
- **Login:** criar a conta na versão nova, publicar as regras do banco, desligar novos cadastros e restringir a chave de API às APIs Identity Toolkit e Token Service.
- **Google Drive** (desligado até lá): ligar a API do Drive, tela de consentimento, cliente OAuth web e cliente Android (`com.diettracker.app` e o SHA-1 da chave fixa).
- Dizer qual site usa para os exames.
- Apagar os ramos `claude/wip-android-app` e `claude/wip-gold-theme` (só limpeza).
- Manter o repositório público: o aviso de atualização e o link do APK dependem disso.
- Testar em um celular de verdade: passos, lembretes, widget, câmera, digital, exportações. Nada disso foi testado fora de simulações.

## Segunda entrega

Hábitos personalizados (a água vira um deles), diário de refeições por foto, frequência cardíaca de repouso no resumo médico, exames e consultas integrados ao site que o dono usa.

## Ideias recusadas (não propor de novo)

Composição corporal pelo relógio, conquistas, lembrete inteligente de passos, acesso de leitura para a nutricionista, app no relógio, IA no diário de refeições, compromissos com recompensa e penalidade.

## Regras combinadas

- Parar perto de 70% do limite de 5 horas e em 95% do semanal "all models" (`seven_day`). Não gastar o Fable. Um teto semanal menor é uma pergunta em aberto.
- O registro privado é genérico no código, nos testes, no README e nas mensagens de commit: nada diz o que ele guarda.
- Nunca gravar no repositório o keystore, senhas ou tokens.

## Dicas para os testes

- A suíte e2e divide em quatro partes (`--shard=i/4`), cada uma em um worktree próprio (o Vite recusa dois builds na mesma pasta) e com as quatro portas próprias (`E2E_MOCK_PORT`, `E2E_APP_PORT`, `E2E_AUTH_PORT`, `E2E_DRIVE_PORT`): uns 3 minutos e meio.
- Android: `npm run build`, `npx cap sync android` e, em `android/`, `./gradlew --no-daemon testDebugUnitTest lintDebug assembleDebug` com o Node 24 no `PATH`.
- `clock.fastForward` do Playwright falha em saltos acima de uns 24 dias.
