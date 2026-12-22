// Destinos de um arquivo gerado no aparelho (o backup completo e o .zip das fotos), atrás de uma
// interface só:
//
//   const sink = createXxxSink(...)(nomeDoArquivo, tipo);
//   await sink.write(bytes);   // quantas vezes for preciso, em ordem
//   await sink.close();        // entrega o arquivo: { via: 'download' | 'share', shared }
//   await sink.abort();        // desiste (apaga o que foi gravado)
//
// No navegador, o arquivo é baixado. No app Android não há download de blob na WebView: o arquivo
// é gravado aos poucos na pasta de cache do app (@capacitor/filesystem) e entregue pela folha de
// compartilhamento do sistema (@capacitor/share), onde a pessoa escolhe "Salvar em Arquivos",
// Drive etc. As dependências chegam por parâmetro, para os testes.

// Download no navegador. As partes viram Blobs (o navegador pode guardá-los fora da memória do JS).
export function createDownloadSink({
  document = globalThis.document,
  URL = globalThis.URL,
  Blob = globalThis.Blob,
  setTimeout = globalThis.setTimeout,
} = {}) {
  return (filename, type = 'application/octet-stream') => {
    let parts = [];
    return {
      async write(bytes) {
        parts.push(new Blob([bytes]));
      },
      async close() {
        const url = URL.createObjectURL(new Blob(parts, { type }));
        parts = [];
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        return { via: 'download', shared: true };
      },
      async abort() {
        parts = [];
      },
    };
  };
}

// Base64 de um bloco de bytes (em fatias, para não estourar a pilha do String.fromCharCode).
export function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// App Android: grava em Directory.Cache/<folder>/<arquivo>, em blocos de base64 (a ponte do
// Capacitor só passa texto), e abre a folha de compartilhamento. A pasta é esvaziada antes de cada
// exportação (clear() também serve para apagar uma exportação antiga); o arquivo não é apagado logo
// depois de compartilhar porque o app escolhido pode ainda estar lendo.
// Fechar a folha sem escolher nada não é erro: close() devolve { shared: false }.
export function createShareSink({
  Filesystem,
  Share,
  directory = 'CACHE',
  folder = 'fotos-exportadas',
  chunkBytes = 384 * 1024,
  title = 'Fotos de progresso',
  dialogTitle = 'Salvar ou compartilhar',
}) {
  const clear = async () => {
    try {
      await Filesystem.rmdir({ path: folder, directory, recursive: true });
    } catch {
      // A pasta ainda não existe.
    }
  };

  const create = (filename) => {
    const path = `${folder}/${filename}`;
    let buffer = new Uint8Array(chunkBytes);
    let filled = 0;
    let started = false;

    const flush = async () => {
      // O primeiro bloco cria o arquivo (mesmo vazio); os seguintes são acrescentados.
      if (!filled && started) return;
      const data = bytesToBase64(buffer.subarray(0, filled));
      filled = 0;
      if (started) await Filesystem.appendFile({ path, directory, data });
      else {
        await clear();
        await Filesystem.writeFile({ path, directory, data, recursive: true });
        started = true;
      }
    };

    return {
      async write(bytes) {
        let at = 0;
        while (at < bytes.length) {
          const take = Math.min(bytes.length - at, chunkBytes - filled);
          buffer.set(bytes.subarray(at, at + take), filled);
          filled += take;
          at += take;
          if (filled === chunkBytes) await flush();
        }
      },
      async close() {
        await flush();
        buffer = null;
        const { uri } = await Filesystem.getUri({ path, directory });
        try {
          await Share.share({ title, dialogTitle, files: [uri] });
          return { via: 'share', shared: true, uri };
        } catch (error) {
          // "Share canceled" ou AbortError: a pessoa fechou a folha. O arquivo continua no cache
          // até a próxima exportação.
          if (error?.name === 'AbortError' || /cancel/i.test(String(error?.message ?? error))) {
            return { via: 'share', shared: false, uri };
          }
          throw error;
        }
      },
      async abort() {
        buffer = null;
        await clear();
      },
    };
  };
  create.clear = clear;
  return create;
}
