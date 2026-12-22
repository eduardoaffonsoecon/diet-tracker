# Próximos passos (rodada 3)

Pasta temporária, com o estado do trabalho entre uma sessão e outra. **Sai do repositório antes do pull request.** O histórico das sessões anteriores está no git (`git log -p -- wip/PROXIMOS-PASSOS.md`).

## Estado em 22/12/2026, fim da sessão de 30 minutos (20:46 a 21:16 UTC)

**Projeto parado de novo ao fim do tempo que o dono deu, sem retomada agendada. Só retomar quando ele mandar.** Nada foi para a `main`: a versão que ele usa continua a mesma (`android-v3`).

A primeira entrega está completa no ramo `claude/optimistic-maxwell-awul4t`. Entrou nesta sessão:

- **Tema claro (branco e dourado), opcional**, em Ajustes → Preferências → Aparência: Escuro (padrão), Claro ou Automático. As cores ficam em `src/light.css`; um trecho dentro de `<div data-dark>` continua escuro (telas de foto, legendas sobre foto, impressão). Leitura medida nas telas principais, nos dois temas: nenhum texto comum abaixo de 4,5:1. O fundo com degradê ou foto escapa dessa medição; é preciso olhar.
- **Widget visto desenhado pela primeira vez** (Robolectric, com o Maven do Google): o anel saía marrom e textos eram cortados. Corrigido. Falta ver num celular.
- **Câmera liberada no site** (`vercel.json` bloqueava; no app Android já funcionava).
- **Revisão de código do diff completo**, por dois revisores, com as correções abaixo.

Checks no conjunto: lint, formato e build limpos; 848 testes unitários; e2e completo 239 de 239 em `6a36d7e`, e de novo os de fotos, tema e bloqueio depois do último ajuste (`152b938`). Android: 78 testes JVM, lint sem erros e APK de depuração.

### Revisão de código: o que mudou

- Ajustes apagados na nuvem voltam do aparelho, em vez de tudo virar o padrão.
- Importar um backup antigo não desfaz registros nem passos alterados depois dele.
- Celular novo: a leitura parcial de passos não diminui o total gravado pelo antigo.
- Um campo que a pessoa apagou não volta a ser preenchido pelo Samsung Health depois de reabrir o app (`lib/health-edited.js`).
- Prazo da meta de peso: mostra o ano, e não "já passou" no próprio dia.
- Sono partido antes da meia-noite conta inteiro na mesma noite.
- Lembrete que chega depois da meia-noite vale para o dia dele.
- Toque antigo no widget ou no lembrete não reabre outro dia.
- Canal de notificação do lembrete de registro bloqueado aparece como bloqueado.

### Revisão de código: o que ficou em aberto

- O widget pode mostrar passos de horas atrás quando o app não tem a leitura em segundo plano. Ideia: mostrar "às HH:MM".
- No Android 14 ou mais novo, o Health Connect pode contar também os passos do próprio celular. Se o total não bater com o do Samsung Health, pôr o Samsung Health em primeiro na lista de prioridades. Só dá para ver no aparelho.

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
- Content-Security-Policy no `vercel.json`. O `index.html` agora tem um script embutido (o tema, antes da primeira pintura): a política vai precisar do hash dele.
- Builds de depuração do Capacitor podem escrever os argumentos das chamadas no logcat (o APK publicado é o de release).

## O que falta para publicar

1. Remover `wip/`, abrir o pull request, mostrar as telas ao dono e **pedir o ok antes de juntar na `main`**.

Melhorias pequenas: guardar `sleepMinutes` no registro quando o sono vem do Samsung Health; botão que abre os ajustes de bloqueio de tela do Android; "Entrar com Google" único para o banco e o Drive.

## O que é do dono (junto com ele, na entrega)

- **Instalar a versão nova.** Só desta vez é preciso desinstalar a antiga, que aparece como "Diet Tracker": a chave mudou. A primeira atualização para uma versão com o aviso também é manual.
- **Login:** criar a conta na versão nova, publicar as regras do banco, desligar novos cadastros e restringir a chave de API às APIs Identity Toolkit e Token Service.
- **Google Drive** (desligado até lá): ligar a API do Drive, tela de consentimento, cliente OAuth web e cliente Android (`com.diettracker.app` e o SHA-1 da chave fixa).
- Dizer qual site usa para os exames.
- Apagar os ramos `claude/wip-android-app` e `claude/wip-gold-theme` (só limpeza).
- Manter o repositório público: o aviso de atualização e o link do APK dependem disso.
- Testar em um celular de verdade: passos, lembretes, widget, câmera, digital, exportações. Nada disso foi testado fora de simulações.

## Segunda entrega

Hábitos personalizados (a água vira um deles), diário de refeições por foto, **média diária dos batimentos** (pedida pelo dono em 22/12/2026, lida do relógio como os passos) junto com a frequência cardíaca de repouso no resumo médico, exames e consultas integrados ao site que o dono usa.

Batimentos: a Samsung documenta que o Samsung Health envia a frequência cardíaca ao Health Connect (`HeartRateRecord`; https://developer.samsung.com/health/blog/accessing-samsung-health-data-through-health-connect), mas a medição contínua do relógio não chega ao celular na hora. A de repouso não aparece nessa lista, e há relato no fórum de que não é enviada: conferir no celular do dono e, se faltar, estimar pelas medições durante o sono ou deixar de fora. Leitura: agregado `BPM_AVG` por dia local; permissão `READ_HEART_RATE`, opcional como as de sono e exercício.

## Ideias recusadas (não propor de novo)

Composição corporal pelo relógio, conquistas, lembrete inteligente de passos, acesso de leitura para a nutricionista, app no relógio, IA no diário de refeições, compromissos com recompensa e penalidade.

## Regras combinadas

- Parar perto de 70% do limite de 5 horas e em 95% do semanal "all models" (`seven_day`). Não gastar o Fable. Um teto semanal menor é uma pergunta em aberto.
- O registro privado é genérico no código, nos testes, no README e nas mensagens de commit: nada diz o que ele guarda.
- Nunca gravar no repositório o keystore, senhas ou tokens.

## Dicas para os testes

- A suíte e2e divide em quatro partes (`--shard=i/4`), cada uma em um worktree próprio (o Vite recusa dois builds na mesma pasta) e com as quatro portas próprias (`E2E_MOCK_PORT`, `E2E_APP_PORT`, `E2E_AUTH_PORT`, `E2E_DRIVE_PORT`): uns 3 minutos e meio.
- Android: `npm run build`, `npx cap sync android` e, em `android/`, `./gradlew --no-daemon testDebugUnitTest lintDebug assembleDebug` com o Node 24 no `PATH`.
- Maven Central responde 429 aqui; o espelho oficial do Google (`https://maven-central.storage-download.googleapis.com/maven2`) funciona.
- `clock.fastForward` do Playwright falha em saltos acima de uns 24 dias.
