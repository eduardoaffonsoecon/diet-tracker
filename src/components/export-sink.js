// Para onde vai um arquivo exportado (o backup completo e o zip só das fotos). No navegador, um
// download. No app Android (a WebView não baixa blobs), o arquivo é gravado aos poucos no cache do
// app e entregue pela folha de compartilhamento do sistema, onde a pessoa escolhe o destino
// (Salvar no Drive, Arquivos…). Os plugins só são carregados no app.
//
// Os dois arquivos usam a mesma pasta do cache, esvaziada antes de cada exportação: fica no
// máximo um arquivo exportado ocupando espaço no aparelho.
import { createDownloadSink, createShareSink } from '../lib/file-sink.js';
import { isNativeApp } from '../native/index.js';

// options: { title } da folha de compartilhamento (padrão: "Fotos de progresso").
export async function exportSinkFactory(options = {}) {
  if (!isNativeApp()) return createDownloadSink();
  const [{ Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  return createShareSink({ Filesystem, Share, ...options });
}

// No app, o arquivo da última exportação fica no cache até a próxima (o app que o recebeu pode
// ainda estar lendo): apaga o que sobrou de uma sessão anterior. Fora do app, não faz nada.
export async function clearExportCache() {
  if (!isNativeApp()) return;
  try {
    const create = await exportSinkFactory();
    await create.clear?.();
  } catch {
    // Sem os plugins ou sem a pasta: não há o que apagar.
  }
}
