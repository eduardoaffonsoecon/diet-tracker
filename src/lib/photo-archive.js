// Backup das fotos de progresso em um arquivo .zip (lib/zip.js), para guardar fora do aparelho.
//
// Dentro do zip:
//   2026-12-22_frente.jpg, 2026-12-22_lado.jpg, …  as fotos, com nomes que qualquer gerenciador
//                                                  de arquivos mostra em ordem de data
//   manifest.json                                  { app, kind, version, exportedAt, photos: [...] }
//   LEIA-ME.txt                                    como restaurar
//
// A importação se guia pelos nomes dos arquivos, então também aceita um zip refeito à mão ou sem
// manifesto. O manifesto só acrescenta, para cada foto, a hora em que foi tirada (takenAt) e a da
// última mudança (updatedAt, que uma sincronização usa para decidir qual versão vale). Ela mescla:
// só entram as fotos de dias e poses que ainda não existem no aparelho; nada é substituído nem
// excluído.
//
// Privacidade: este arquivo só sai do aparelho por uma ação da pessoa (baixar ou compartilhar).
// Nada daqui é enviado ao Firebase.
import { isISODate } from './dates.js';
import { isPose, isTimestamp, photoFileName, photoKey } from './photos.js';
import { ZipError, createZipWriter, openZip } from './zip.js';

export const ARCHIVE_APP = 'diet-tracker';
export const ARCHIVE_KIND = 'progress-photos';
export const ARCHIVE_VERSION = 1;
// Um JPEG de celular na resolução máxima fica bem abaixo disso; acima, não é uma foto do app.
export const MAX_PHOTO_BYTES = 40 * 1024 * 1024;

export const archiveFilename = (date) => `diet-tracker-fotos-${date}.zip`;

const POSE_BY_NAME = { frente: 'front', front: 'front', lado: 'side', side: 'side', perfil: 'side' };

// "2026-12-22_frente.jpg" (em qualquer pasta, com - ou _ e .jpg/.jpeg) → { date, pose }, ou null.
export function parsePhotoFileName(name) {
  if (typeof name !== 'string') return null;
  const base = name.split('/').pop();
  const match = /^(\d{4}-\d{2}-\d{2})[ _-]([a-z]+)\.jpe?g$/i.exec(base);
  if (!match) return null;
  const pose = POSE_BY_NAME[match[2].toLowerCase()];
  return pose && isISODate(match[1]) ? { date: match[1], pose } : null;
}

const README = [
  'Fotos de progresso do Diet Tracker',
  '',
  'Cada arquivo é uma foto: AAAA-MM-DD_frente.jpg ou AAAA-MM-DD_lado.jpg.',
  '',
  'Para restaurar no app: Ajustes > Fotos de progresso > Importar fotos (.zip).',
  'A importação só acrescenta as fotos que ainda não estão no aparelho; nada é apagado.',
  '',
  'Guarde este arquivo em um lugar seguro, como o seu Google Drive: o app guarda as fotos só no aparelho.',
  '',
].join('\r\n');

// Escreve o zip foto a foto em sink.write(bytes) (assíncrono), sem montar tudo na memória.
// Devolve { count, bytes }.
export async function writePhotoArchive(store, sink, { now = new Date(), onProgress } = {}) {
  const writer = createZipWriter();
  const photos = [];
  const total = store.usage().count;
  for await (const { meta, bytes } of store.exportAll()) {
    const file = photoFileName(meta.date, meta.pose);
    const taken = new Date(meta.takenAt);
    for (const part of writer.add(file, bytes, Number.isNaN(taken.getTime()) ? now : taken)) await sink.write(part);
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
  for (const part of writer.add('manifest.json', JSON.stringify(manifest, null, 2), now)) await sink.write(part);
  for (const part of writer.add('LEIA-ME.txt', README, now)) await sink.write(part);
  await sink.write(writer.finish());
  return { count: photos.length, bytes: writer.size };
}

async function readManifest(zip) {
  const entry = zip.entries.find((e) => e.name === 'manifest.json');
  if (!entry || entry.size > 5 * 1024 * 1024) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(await zip.read(entry)));
    return data && typeof data === 'object' && data.app === ARCHIVE_APP && data.kind === ARCHIVE_KIND ? data : null;
  } catch {
    return null;
  }
}

// Abre um zip de fotos. Devolve { photos: [{ date, pose, name, bytes, takenAt, updatedAt, read() }],
// ignored, exportedAt } ou lança ZipError com uma mensagem para a pessoa. updatedAt é null quando o
// zip não traz o manifesto, ou quando o arquivo da foto foi trocado depois da exportação (o tamanho
// não bate): aí a foto entra como uma mudança de agora.
// Com duas fotos para o mesmo dia e pose (pastas diferentes), vale a primeira.
export async function openPhotoArchive(source) {
  const zip = await openZip(source);
  const manifest = await readManifest(zip);
  if (manifest && Number.isInteger(manifest.version) && manifest.version > ARCHIVE_VERSION) {
    throw new ZipError('O arquivo é de uma versão mais nova do app. Atualize o app e tente de novo.');
  }
  const listed = new Map();
  for (const item of Array.isArray(manifest?.photos) ? manifest.photos : []) {
    if (item && isISODate(item.date) && isPose(item.pose)) listed.set(photoKey(item.date, item.pose), item);
  }

  const photos = [];
  const seen = new Set();
  let ignored = 0;
  for (const entry of zip.entries) {
    if (entry.directory || entry.name === 'manifest.json' || /(^|\/)LEIA-ME\.txt$/i.test(entry.name)) continue;
    // Arquivos ocultos que o macOS põe nos zips.
    if (/(^|\/)(__MACOSX\/|\.DS_Store$|\._)/.test(entry.name)) continue;
    const parsed = parsePhotoFileName(entry.name);
    const key = parsed && photoKey(parsed.date, parsed.pose);
    if (!parsed || seen.has(key) || entry.size === 0 || entry.size > MAX_PHOTO_BYTES) {
      ignored += 1;
      continue;
    }
    seen.add(key);
    const item = listed.get(key);
    photos.push({
      ...parsed,
      name: entry.name,
      bytes: entry.size,
      takenAt:
        typeof item?.takenAt === 'string'
          ? item.takenAt
          : Number.isNaN(entry.modified.getTime())
            ? null
            : entry.modified.toISOString(),
      updatedAt: isTimestamp(item?.updatedAt) && item.bytes === entry.size ? item.updatedAt : null,
      read: () => zip.read(entry),
    });
  }
  if (!photos.length) {
    throw new ZipError('Não há fotos do Diet Tracker neste arquivo (esperado: AAAA-MM-DD_frente.jpg ou _lado.jpg).');
  }
  photos.sort((a, b) => photoKey(a.date, a.pose).localeCompare(photoKey(b.date, b.pose)));
  return {
    photos,
    ignored,
    exportedAt: typeof manifest?.exportedAt === 'string' ? manifest.exportedAt : null,
  };
}

// O que a importação faria: fotos novas, as que já existem (ficam como estão) e as de dias
// futuros (não entram).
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
// gera a miniatura (no navegador, lib/photo-image.js); se ela falhar, a foto conta como inválida.
// Devolve { added, skipped, invalid }.
export async function importPhotoArchive(store, plan, { prepare, onProgress } = {}) {
  async function* photos() {
    for (const photo of plan.fresh) {
      // Arquivo corrompido ou que não é uma imagem: conta como inválido e a importação segue.
      const prepared = await Promise.resolve()
        .then(async () => prepare(await photo.read(), photo))
        .catch(() => null);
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
  return store.importAll(photos(), (done) => onProgress?.(done, plan.fresh.length));
}
