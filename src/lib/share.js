// Envio do que sai do relatório: um arquivo (a imagem do resumo, o PDF) e o texto. As funções de cada plataforma são
// injetadas (as reais ficam em share-platform.js), para que as regras possam ser testadas:
//
//   isNative(): boolean                         app Android (Capacitor)
//   writeCacheFile(name, base64): Promise<uri>  grava no cache do app (Filesystem) e devolve o file://
//   nativeShare(options): Promise               compartilhamento do Android (@capacitor/share)
//   toBase64(blob): Promise<string>             conteúdo do arquivo em base64, sem o prefixo data:
//   toFile(blob, name): File
//   canShareFiles(files): boolean               navigator.canShare({ files })
//   webShare(data): Promise                     navigator.share(data)
//   download(blob, name): void                  baixa o arquivo pelo navegador
//   copyText(text): Promise                     área de transferência
//
// Cada função devolve o que aconteceu: 'shared', 'downloaded', 'copied' ou 'cancelled' (a pessoa
// fechou o compartilhamento do sistema). Outros erros são lançados.

export const SHARE_TITLE = 'Resumo do Áureo';
export const SHARE_DIALOG_TITLE = 'Compartilhar resumo';

// Fechar o compartilhamento sem escolher um app: AbortError no navegador e "Share canceled" no
// plugin do Android.
export function isShareCancel(error) {
  if (!error) return false;
  if (error.name === 'AbortError') return true;
  return /cancel/i.test(String(error.message ?? error));
}

// Arquivo: no app Android, grava no cache e abre o compartilhamento do sistema (o WebView não
// tem navigator.share). No navegador, usa o compartilhamento com arquivos quando existe (celulares)
// e, sem ele ou se ele falhar, baixa o arquivo.
export async function shareFile({ blob, filename, title = SHARE_TITLE, dialogTitle = SHARE_DIALOG_TITLE }, platform) {
  if (platform.isNative()) {
    try {
      const uri = await platform.writeCacheFile(filename, await platform.toBase64(blob));
      await platform.nativeShare({ title, files: [uri], dialogTitle });
      return 'shared';
    } catch (error) {
      if (isShareCancel(error)) return 'cancelled';
      throw error;
    }
  }
  const file = platform.toFile(blob, filename);
  let canShare;
  try {
    canShare = platform.canShareFiles([file]);
  } catch {
    canShare = false;
  }
  if (canShare) {
    try {
      await platform.webShare({ files: [file], title });
      return 'shared';
    } catch (error) {
      if (isShareCancel(error)) return 'cancelled';
      // Ex.: NotAllowedError quando o navegador recusa: o download ainda resolve.
    }
  }
  platform.download(blob, filename);
  return 'downloaded';
}

// Texto: no app Android, abre o compartilhamento do sistema (WhatsApp, e-mail…); no navegador,
// copia para a área de transferência, pronto para colar na conversa.
export async function shareText({ text, title = SHARE_TITLE }, platform) {
  if (platform.isNative()) {
    try {
      await platform.nativeShare({ title, text, dialogTitle: SHARE_DIALOG_TITLE });
      return 'shared';
    } catch (error) {
      if (isShareCancel(error)) return 'cancelled';
      throw error;
    }
  }
  await platform.copyText(text);
  return 'copied';
}
