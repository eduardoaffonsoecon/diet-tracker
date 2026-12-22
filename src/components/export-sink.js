// Para onde vai um arquivo exportado (o backup completo, o zip só das fotos, o backup em JSON e o
// CSV). No navegador, um download. No app Android (a WebView não baixa blobs), o arquivo é gravado aos poucos no cache do
// app e entregue pela folha de compartilhamento do sistema, onde a pessoa escolhe o destino
// (Salvar no Drive, Arquivos…). Os plugins só são carregados no app.
//
// Todos os arquivos usam a mesma pasta do cache, esvaziada antes de cada exportação: fica no
// máximo um arquivo exportado ocupando espaço no aparelho. Por isso, no app, vale uma exportação
// por vez (createExclusiveSink): uma segunda, no meio da primeira, é recusada com SinkBusyError.
import { createDownloadSink, createExclusiveSink, createShareSink } from '../lib/file-sink.js';
import { isNativeApp } from '../native/index.js';

// A trava da pasta do cache, uma só para o app inteiro.
const cacheFolder = { busy: false };

// options: { title } da folha de compartilhamento (padrão: "Fotos de progresso").
export async function exportSinkFactory(options = {}) {
  if (!isNativeApp()) return createDownloadSink();
  const [{ Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  return createExclusiveSink(createShareSink({ Filesystem, Share, ...options }), cacheFolder);
}

// No app, o arquivo da última exportação fica no cache até a próxima (o app que o recebeu pode
// ainda estar lendo): apaga o que sobrou de uma sessão anterior. Com uma exportação em andamento,
// não apaga nada. Fora do app, não faz nada.
export async function clearExportCache() {
  if (!isNativeApp()) return;
  try {
    const create = await exportSinkFactory();
    await create.clear?.();
  } catch {
    // Sem os plugins ou sem a pasta: não há o que apagar.
  }
}
