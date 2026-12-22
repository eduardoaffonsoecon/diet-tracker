// As fotos de progresso dentro de um arquivo .zip (lib/zip.js), para guardar fora do aparelho.
//
// No zip só das fotos:
//   2026-12-22_frente.jpg, 2026-12-22_lado.jpg, …  as fotos, com nomes que qualquer gerenciador
//                                                  de arquivos mostra em ordem de data
//   manifest.json                                  { app, kind, version, exportedAt, photos: [...] }
//   LEIA-ME.txt                                    como restaurar
// No backup completo (lib/full-backup.js), as mesmas fotos e o mesmo manifesto ficam na pasta
// fotos/. Quem abre e confere os dois arquivos é lib/full-backup.js; aqui ficam a escrita, os nomes,
// o manifesto e a importação.
//
// O manifesto só acrescenta, para cada foto, a hora em que foi tirada (takenAt) e a da última
// mudança (updatedAt, que uma sincronização usa para decidir qual versão vale). A importação
// mescla: só entram as fotos de dias e poses que ainda não existem no aparelho; nada é substituído
// nem excluído.
//
// Memória: a exportação lê uma foto por vez (para o CRC) e entrega cada parte ao destino
// (lib/file-sink.js), que monta um Blob de partes ou grava aos poucos; a importação também lê uma
// foto por vez. Um ano de fotos passa de 200 MB e nunca fica inteiro na memória.
//
// Privacidade: este arquivo só sai do aparelho por uma ação da pessoa (baixar ou compartilhar).
// Nada daqui é enviado ao Firebase.
import { isISODate } from './dates.js';
import { isPose, isTimestamp, photoFileName, photoKey } from './photos.js';
import { ZipError, createZipWriter } from './zip.js';

export const ARCHIVE_APP = 'diet-tracker';
export const ARCHIVE_KIND = 'progress-photos';
export const ARCHIVE_VERSION = 1;
export const PHOTO_MANIFEST = 'manifest.json';
export const ARCHIVE_README = 'LEIA-ME.txt';
// Um JPEG de celular na resolução máxima fica bem abaixo disso; acima, não é uma foto do app.
export const MAX_PHOTO_BYTES = 40 * 1024 * 1024;
export const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;

export const archiveFilename = (date) => `diet-tracker-fotos-${date}.zip`;

const POSE_BY_NAME = { frente: 'front', lado: 'side' };

// "2026-12-22_frente.jpg" → { date, pose }. Só o nome exato que o app escreve (photoFileName):
// qualquer outro (com pasta, com outra extensão, com outra pose) dá null.
export function parsePhotoFileName(name) {
  if (typeof name !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2})_(frente|lado)\.jpg$/.exec(name);
  return match && isISODate(match[1]) ? { date: match[1], pose: POSE_BY_NAME[match[2]] } : null;
}

const README = [
  'Fotos de progresso do Diet Tracker',
  '',
  'Cada arquivo é uma foto: AAAA-MM-DD_frente.jpg ou AAAA-MM-DD_lado.jpg.',
  '',
  'Para restaurar no app: Ajustes > Dados > Importar backup, e escolha este arquivo .zip.',
  'A importação só acrescenta as fotos que ainda não estão no aparelho; nada é apagado.',
  '',
  'Guarde este arquivo em um lugar seguro, como o seu Google Drive: o app guarda as fotos no aparelho.',
  '',
].join('\r\n');

// Acrescenta a um zip em andamento as fotos e o manifesto delas, dentro de `prefix` ('' no zip das
// fotos, 'fotos/' no backup completo). Uma foto por vez: lê, calcula o CRC e entrega o cabeçalho e
// os bytes a sink.write (assíncrono), sem juntar as fotos num bloco só. Devolve { count }.
export async function writePhotoEntries(writer, store, sink, { prefix = '', now = new Date(), onProgress } = {}) {
  const photos = [];
  const total = store.usage().count;
  for await (const { meta, bytes } of store.exportAll()) {
    const file = photoFileName(meta.date, meta.pose);
    const taken = new Date(meta.takenAt);
    const parts = writer.add(prefix + file, bytes, Number.isNaN(taken.getTime()) ? now : taken);
    for (const part of parts) await sink.write(part);
    photos.push({
      file,
      date: meta.date,
      pose: meta.pose,
      takenAt: meta.takenAt,
      updatedAt: meta.updatedAt,
      width: meta.width,
      height: meta.height,
      bytes: bytes.length,
    });
    onProgress?.(photos.length, total);
  }
  const manifest = {
    app: ARCHIVE_APP,
    kind: ARCHIVE_KIND,
    version: ARCHIVE_VERSION,
    exportedAt: now.toISOString(),
    photos,
  };
  for (const part of writer.add(prefix + PHOTO_MANIFEST, JSON.stringify(manifest, null, 2), now)) {
    await sink.write(part);
  }
  return { count: photos.length };
}

// Escreve o zip só das fotos em sink.write(bytes). Devolve { count, bytes }.
export async function writePhotoArchive(store, sink, { now = new Date(), onProgress } = {}) {
  const writer = createZipWriter();
  const { count } = await writePhotoEntries(writer, store, sink, { now, onProgress });
  for (const part of writer.add(ARCHIVE_README, README, now)) await sink.write(part);
  await sink.write(writer.finish());
  return { count, bytes: writer.size };
}

// Lê o manifesto das fotos (os bytes de manifest.json). Devolve { exportedAt, listed }, com
// `listed` = Map de "data|pose" → item do manifesto, ou lança ZipError: um manifesto que não é o
// do app, ou de uma versão mais nova, recusa o arquivo.
export function parsePhotoManifest(bytes) {
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    data = null;
  }
  const valid =
    data !== null &&
    typeof data === 'object' &&
    data.app === ARCHIVE_APP &&
    data.kind === ARCHIVE_KIND &&
    Number.isInteger(data.version) &&
    data.version >= 1 &&
    (data.photos === undefined || Array.isArray(data.photos));
  if (!valid) throw new ZipError('O índice das fotos (manifest.json) não é o do Diet Tracker ou está corrompido.');
  if (data.version > ARCHIVE_VERSION) {
    throw new ZipError('O arquivo é de uma versão mais nova do app. Atualize o app e tente de novo.');
  }
  const listed = new Map();
  for (const item of data.photos ?? []) {
    if (item && isISODate(item.date) && isPose(item.pose)) listed.set(photoKey(item.date, item.pose), item);
  }
  return { exportedAt: isTimestamp(data.exportedAt) ? data.exportedAt : null, listed };
}

// Uma foto do zip, pronta para a importação: { date, pose, name, bytes, takenAt, updatedAt, read() }.
// `entry` é o item do zip, `item` o que o manifesto diz dela (ou nada) e `read` lê os bytes.
// updatedAt é null quando o zip não traz o manifesto, ou quando o arquivo da foto foi trocado
// depois da exportação (o tamanho não bate): aí a foto entra como uma mudança de agora.
export function archivedPhoto(entry, { date, pose }, item, read) {
  return {
    date,
    pose,
    name: entry.name,
    bytes: entry.size,
    takenAt: isTimestamp(item?.takenAt)
      ? item.takenAt
      : Number.isNaN(entry.modified.getTime())
        ? null
        : entry.modified.toISOString(),
    updatedAt: isTimestamp(item?.updatedAt) && item.bytes === entry.size ? item.updatedAt : null,
    read,
  };
}

export const sortArchivedPhotos = (photos) =>
  photos.sort((a, b) => photoKey(a.date, a.pose).localeCompare(photoKey(b.date, b.pose)));

// O que a importação faria: fotos novas, as que já existem (ficam como estão) e as de dias
// futuros (não entram). `archive` é { photos } (de openBackupFile, em lib/full-backup.js).
export function planPhotoImport(archive, snapshot, today) {
  const fresh = [];
  const existing = [];
  const future = [];
  for (const photo of archive.photos) {
    if (photo.date > today) future.push(photo);
    else if (snapshot.byDate.get(photo.date)?.[photo.pose]) existing.push(photo);
    else fresh.push(photo);
  }
  return { total: archive.photos.length, fresh, existing, future };
}

// Grava as fotos novas do plano. prepare(bytes) → { full, thumb, width, height } valida a imagem e
// gera a miniatura (no navegador, lib/photo-image.js). Devolve { added, skipped, invalid }.
//
// Com `atomic`, é tudo ou nada: uma foto que não abre (ou uma gravação que falha, por falta de
// espaço) desfaz as fotos já gravadas por esta importação e lança o erro; o aparelho fica como
// estava. Sem `atomic`, a foto que não abre conta como inválida e a importação segue.
export async function importPhotoArchive(store, plan, { prepare, onProgress, atomic = false } = {}) {
  async function* photos() {
    for (const photo of plan.fresh) {
      let prepared = null;
      try {
        prepared = await prepare(await photo.read(), photo);
      } catch (error) {
        if (atomic) {
          if (error instanceof ZipError) throw error;
          throw new ZipError(`A foto "${photo.name}" não abre: o arquivo pode estar corrompido.`);
        }
      }
      yield (
        prepared && {
          ...prepared,
          date: photo.date,
          pose: photo.pose,
          takenAt: photo.takenAt ?? undefined,
          updatedAt: photo.updatedAt ?? undefined,
        }
      );
    }
  }
  return store.importAll(photos(), (done) => onProgress?.(done, plan.fresh.length), { atomic });
}
