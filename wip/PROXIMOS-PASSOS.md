# Próximos passos (rodada 3)

Pasta temporária. Guarda o trabalho interrompido em 22/12/2026, 01:35 UTC, quando o uso do limite de 5 horas chegou a 72% com oito agentes em paralelo. Esta pasta sai do repositório antes do pull request.

## Regras de uso combinadas

- Até 03:50 UTC de 22/12 (00:50 de Brasília): seguir sem freio.
- A partir daí: parar perto de 70% do limite de 5 horas.
- Parar se o limite semanal "all models" chegar a 95%. Há duas medidas (seven_day e seven_day_overage_included); usar a mais alta. Renova às 14:00 UTC de 22/12.
- Ao parar: salvar o trabalho, atualizar estas anotações e avisar o dono.
- Usar dois ou três agentes em paralelo, não oito.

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

Com login, fotos e registro privado juntos: 479 testes unitários e a suíte e2e completa (156) passam; os testes JVM, o lint e o build de depuração do Android passaram até as fotos.

## Trabalho interrompido (em `wip/rodada3.bundle`)

Para recuperar os ramos:

```bash
git fetch wip/rodada3.bundle 'refs/heads/wip/*:refs/heads/wip/*'
```

| Ramo              | Base      | Ponta        | Onde parou                                                                                                                  |
| ----------------- | --------- | ------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `wip/atualizacao` | `db16de7` | `c204293`    | Meio do caminho (17 arquivos)                                                                                               |
| `wip/drive`       | `7e11d67` | ver o pacote | Backup no Google Drive: API, autorização, fusão, sincronização e mock escritos; faltam testes, tela, plugin nativo e README |
| `wip/digital`     | `db16de7` | `9bd3837`    | Início para o meio (8 arquivos)                                                                                             |
| `wip/widget`      | `db16de7` | `d0876e4`    | Só o começo (1 arquivo)                                                                                                     |

Nenhum desses ramos foi revisado nem passou pelos checks. Um sétimo ramo, o registro privado, não está no pacote: ficou fora do repositório público até o dono decidir sobre a visibilidade (ver "Decisões pendentes").

Os conceitos de nome e ícone não chegaram a gerar arquivos finais; recomeçar do zero.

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

1. Terminar e juntar: pesagem, fotos, login, registro privado, digital, atualização, widget.
2. Meta de peso com previsão e medidas corporais no dia da pesagem.
3. Backup completo em um arquivo e lembrete de backup.
4. Resumo da semana no dia da pesagem.
5. Histórico de longo prazo (mês a mês, acumulado no ano, ano contra ano), retrospectiva do ano, índice pessoal com base 100 e resumo para o médico com períodos longos.
6. Passada de design em todas as telas; avaliar tema claro (branco e dourado) e uma aba "Corpo".
7. Nome e ícone (depois da escolha do dono; o `appId` não muda).
8. Suíte completa, revisão de código, capturas, README, pull request. Só publicar com o ok do dono.

## Segunda entrega

Hábitos personalizados (a água vira um deles), diário de refeições por foto, frequência cardíaca de repouso no resumo médico, fotos e registro privado na nuvem com criptografia, exames e consultas com importação do site que o dono usa.

## Ideias recusadas (não propor de novo)

Composição corporal pelo relógio, conquistas, lembrete inteligente de passos, acesso de leitura para a nutricionista, app no relógio, IA no diário de refeições, compromissos com recompensa e penalidade.

## Decisões pendentes do dono

- Colar `ANDROID_KEYSTORE_BASE64` e `ANDROID_KEYSTORE_PASSWORD` nos secrets do GitHub (arquivos enviados na conversa).
- Ativar o login por e-mail e senha no Firebase e informar a chave de API da Web.
- Escolher o nome e o ícone.
- Dizer qual site usa para os exames.
- Visibilidade do registro privado: o repositório é público, então o código desse recurso ficaria visível. Decidir entre publicar assim mesmo ou tornar o repositório privado antes (o aviso de atualização e o link do APK dependem de o repositório ser público).
