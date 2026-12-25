// Backup completo: um único arquivo .zip com tudo o que o app guarda, para trocar de celular sem
// perder nada. Os registros, os passos e as metas também ficam na nuvem; as fotos de progresso e
// o que mais fica só no aparelho só existem aqui, então é este arquivo que as leva.
//
// Dentro do zip (diet-tracker-backup-AAAA-MM-DD.zip):
//   backup.json                     o backup em JSON de sempre (lib/backup.js), sem tirar nem pôr
//   fotos/AAAA-MM-DD_frente.jpg     as fotos, com os mesmos nomes do zip só das fotos
//   fotos/AAAA-MM-DD_lado.jpg
//   fotos/manifest.json             o índice das fotos (lib/photo-archive.js)
//   refeicoes/AAAA-MM-DD_HHMMSS_xxxx.jpg   as fotos do diário de refeições, se houver alguma
//   refeicoes/manifest.json                o índice delas (lib/meals-archive.js)
//   LEIA-ME.txt                     como restaurar
// Sem refeições, a pasta refeicoes/ não é escrita: o arquivo sai igual ao de antes de ela existir
// (lib/meals-archive.js explica a compatibilidade com um app mais antigo).
//
// openBackupFile abre os três arquivos que o app sabe importar: este zip, o zip só das fotos (as
// fotos e o manifesto na raiz) e o backup em JSON antigo. O arquivo vem de fora e pode estar
// quebrado ou ter sido montado de propósito, então a abertura confere tudo antes de qualquer
// mudança no aparelho:
//   - só entram os nomes que o app escreve, exatamente: nada de "..", caminho absoluto, barra
//     invertida, outra pasta, outro tipo de arquivo ou nome repetido (a única tolerância é o item
//     vazio das próprias pastas "fotos/" e "refeicoes/", que um zip refeito no computador costuma
//     trazer);
//   - no máximo MAX_BACKUP_ENTRIES itens, cada um com um limite de tamanho, e um limite para a soma;
//   - cada item é lido uma vez (um por vez, sem carregar o arquivo inteiro), com o tamanho e o CRC
//     conferidos; o backup.json passa pela validação de lib/backup.js, o manifesto pela de
//     lib/photo-archive.js (o das refeições, pela de lib/meals-archive.js), e cada foto precisa ser
//     um JPEG.
// Qualquer problema recusa o arquivo inteiro, com uma mensagem para a pessoa (BackupFileError ou
// ZipError), e nada é alterado.
//
// restoreBackup aplica o que foi conferido, na ordem que mantém a promessa de "tudo ou nada" do que
// fica só no aparelho: primeiro as fotos das refeições e as de progresso (de forma atômica: se uma
// falhar, as já gravadas são desfeitas, nos dois acervos), depois o resto do aparelho e, por último,
// o que vai para a nuvem pela fila de envio.
// As regras de sempre continuam: importar nunca exclui fotos nem registros.
//
// Privacidade: este módulo lê o acervo de fotos e escreve um arquivo local. Não fala com a rede e
// nenhum módulo de rede ou de compartilhamento pode importá-lo (photos-privacy.test.js e
// private-privacy.test.js conferem).
import { MAX_BACKUP_BYTES, parseBackup } from './backup.js';
import {
  MAX_MEALS_MANIFEST_BYTES,
  MEALS_DIR,
  MEALS_MANIFEST,
  archivedMeal,
  importMealArchive,
  parseMealFileName,
  parseMealsManifest,
  sortArchivedMeals,
  writeMealEntries,
} from './meals-archive.js';
import {
  ARCHIVE_README,
  MAX_MANIFEST_BYTES,
  MAX_PHOTO_BYTES,
  PHOTO_MANIFEST,
  archivedPhoto,
  importPhotoArchive,
  parsePhotoFileName,
  parsePhotoManifest,
  sortArchivedPhotos,
  writePhotoEntries,
} from './photo-archive.js';
import { jpegSize } from './photos.js';
import { ZipError, createZipWriter, openZip } from './zip.js';

export const FULL_BACKUP_JSON = 'backup.json';
export const FULL_BACKUP_PHOTOS_DIR = 'fotos/';
export const FULL_BACKUP_MEALS_DIR = MEALS_DIR;
// Duas fotos de progresso e oito de refeição por dia durante mais de 16 anos; também é perto do
// máximo de itens de um zip sem ZIP64 (65.535). Acima disso, não é um backup do app.
export const MAX_BACKUP_ENTRIES = 60_000;
export const MAX_README_BYTES = 64 * 1024;
// O zip do app não usa ZIP64: o conteúdo todo cabe em 4 GB.
export const MAX_BACKUP_TOTAL_BYTES = 4 * 1024 ** 3;

export const fullBackupFilename = (date) => `diet-tracker-backup-${date}.zip`;

// Mensagem para a pessoa: o arquivo escolhido não serve. Nada foi alterado.
export class BackupFileError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BackupFileError';
  }
}

// Erro com mensagem pronta para mostrar (arquivo recusado), e não uma falha inesperada.
export const isBackupFileError = (error) => error instanceof BackupFileError || error instanceof ZipError;

const NOT_A_BACKUP = 'Este arquivo não é um backup do Áureo.';

const README = [
  'Backup completo do Áureo',
  '',
  'backup.json  registros, passos, batimentos, metas e o que mais o app guarda só no aparelho',
  'fotos/       fotos de progresso (AAAA-MM-DD_frente.jpg e AAAA-MM-DD_lado.jpg) e o índice delas',
  'refeicoes/   fotos do diário de refeições (AAAA-MM-DD_HHMMSS_xxxx.jpg) e o índice delas, se houver',
  '',
  'Para restaurar: no app, Ajustes > Backup e fotos > Importar backup, e escolha este arquivo .zip inteiro.',
  'A importação junta com o que já está no aparelho; nada é apagado.',
  '',
  'Guarde este arquivo em um lugar seguro, como o seu Google Drive. Ele tem fotos e dados pessoais.',
  '',
].join('\r\n');

// Escreve o backup completo em sink.write(bytes) (lib/file-sink.js). `backup` é o objeto de
// createBackup (lib/backup.js). As fotos entram uma a uma, sem montar o zip inteiro na memória.
// `mealStore` (opcional) é o acervo do diário de refeições; onProgress(feitas, total) conta as
// fotos dos dois acervos. Devolve { photos, meals, bytes }.
export async function writeFullBackup({ backup, photoStore, mealStore = null, sink, now = new Date(), onProgress }) {
  const writer = createZipWriter();
  for (const part of writer.add(FULL_BACKUP_JSON, JSON.stringify(backup, null, 2), now)) await sink.write(part);
  const mealTotal = mealStore?.usage().count ?? 0;
  const { count } = await writePhotoEntries(writer, photoStore, sink, {
    prefix: FULL_BACKUP_PHOTOS_DIR,
    now,
    onProgress: onProgress && ((done, total) => onProgress(done, total + mealTotal)),
  });
  const { count: meals } = mealStore
    ? await writeMealEntries(writer, mealStore, sink, {
        prefix: FULL_BACKUP_MEALS_DIR,
        now,
        onProgress: onProgress && ((done, total) => onProgress(count + done, count + total)),
      })
    : { count: 0 };
  for (const part of writer.add(ARCHIVE_README, README, now)) await sink.write(part);
  await sink.write(writer.finish());
  return { photos: count, meals, bytes: writer.size };
}

// ---- Abertura e conferência ----

// eslint-disable-next-line no-control-regex
const shown = (name) => `"${name.replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, 60)}${name.length > 60 ? '…' : ''}"`;

// Nome com cara de caminho: sobe de pasta, é absoluto, tem barra invertida, letra de unidade ou
// caractere de controle.
// eslint-disable-next-line no-control-regex
const PATH_TRICK = /(^|[\\/])\.\.([\\/]|$)|^[\\/]|\\|^[a-z]:|[\u0000-\u001f\u007f]/i;

const unexpectedName = (name) =>
  PATH_TRICK.test(name)
    ? `O arquivo tem um item com um caminho que o app não aceita (${shown(name)}).`
    : `O arquivo tem um item que o app não reconhece (${shown(name)}). Use o arquivo .zip como o app exportou.`;

// O papel de um item pelo nome: { type: 'backup' | 'readme' | 'manifest' | 'photo' | 'folder' |
// 'mealManifest' | 'meal', date?, pose?, id? }, ou null se o app não escreve um item com esse nome.
// No backup completo as fotos e o manifesto ficam em fotos/, e as refeições, em refeicoes/; no zip
// só das fotos, as fotos de progresso ficam na raiz (e não há refeições).
function roleOf(name, full) {
  if (name === ARCHIVE_README) return { type: 'readme' };
  let inner = name;
  if (full) {
    if (name === FULL_BACKUP_JSON) return { type: 'backup' };
    if (name === FULL_BACKUP_PHOTOS_DIR || name === FULL_BACKUP_MEALS_DIR) return { type: 'folder' };
    if (name.startsWith(FULL_BACKUP_MEALS_DIR)) {
      const file = name.slice(FULL_BACKUP_MEALS_DIR.length);
      if (file === MEALS_MANIFEST) return { type: 'mealManifest' };
      const meal = parseMealFileName(file);
      return meal && { type: 'meal', ...meal };
    }
    if (!name.startsWith(FULL_BACKUP_PHOTOS_DIR)) return null;
    inner = name.slice(FULL_BACKUP_PHOTOS_DIR.length);
  }
  if (inner === PHOTO_MANIFEST) return { type: 'manifest' };
  const photo = parsePhotoFileName(inner);
  return photo && { type: 'photo', ...photo };
}

const LIMITS = {
  backup: MAX_BACKUP_BYTES,
  manifest: MAX_MANIFEST_BYTES,
  readme: MAX_README_BYTES,
  photo: MAX_PHOTO_BYTES,
  mealManifest: MAX_MEALS_MANIFEST_BYTES,
  meal: MAX_PHOTO_BYTES,
  folder: 0, // o item da pasta não tem conteúdo
};
const isPhotoRole = (role) => role.type === 'photo' || role.type === 'meal';

const isZipFile = (head) =>
  head.length >= 4 &&
  head[0] === 0x50 &&
  head[1] === 0x4b &&
  ((head[2] === 3 && head[3] === 4) || (head[2] === 5 && head[3] === 6));

function parseBackupText(text) {
  const result = parseBackup(text);
  if (!result.ok) throw new BackupFileError(result.error);
  return result.backup;
}

async function openJson(source) {
  // Um JSON deste tamanho não é um backup do app (e um arquivo que nem é zip nem JSON cai aqui).
  if (source.size > MAX_BACKUP_BYTES) throw new BackupFileError(NOT_A_BACKUP);
  const backup = parseBackupText(new TextDecoder().decode(await source.read(0, source.size)));
  return { kind: 'json', backup, photos: null, meals: null, exportedAt: backup.exportedAt };
}

async function openArchive(source, onProgress) {
  const zip = await openZip(source, { maxEntries: MAX_BACKUP_ENTRIES });
  const full = zip.entries.some((entry) => entry.name === FULL_BACKUP_JSON);

  // 1. Nomes e tamanhos declarados, antes de ler qualquer conteúdo.
  const items = [];
  const names = new Set();
  let total = 0;
  for (const entry of zip.entries) {
    const role = roleOf(entry.name, full);
    if (!role) throw new BackupFileError(unexpectedName(entry.name));
    if (names.has(entry.name))
      throw new BackupFileError(`O arquivo tem dois itens com o mesmo nome (${shown(entry.name)}).`);
    names.add(entry.name);
    if (entry.size > LIMITS[role.type]) {
      throw new BackupFileError(`${shown(entry.name)} é grande demais para um backup do app.`);
    }
    if (isPhotoRole(role) && entry.size === 0) throw new BackupFileError(`A foto ${shown(entry.name)} está vazia.`);
    total += entry.size;
    if (total > MAX_BACKUP_TOTAL_BYTES) throw new BackupFileError('O arquivo é grande demais para um backup do app.');
    items.push({ entry, role });
  }
  const photoItems = items.filter((item) => item.role.type === 'photo');
  if (!full && photoItems.length === 0) {
    throw new BackupFileError(
      items.length === 0
        ? NOT_A_BACKUP
        : 'Não há fotos do Áureo neste arquivo (esperado: AAAA-MM-DD_frente.jpg ou _lado.jpg).',
    );
  }

  // 2. Conteúdo: cada item é lido uma vez, um por vez, com o tamanho e o CRC conferidos.
  let backup = null;
  let manifest = null;
  let mealManifest = null;
  let done = 0;
  for (const { entry, role } of items) {
    const bytes = await zip.read(entry, { maxBytes: LIMITS[role.type] });
    if (role.type === 'backup') backup = parseBackupText(new TextDecoder().decode(bytes));
    else if (role.type === 'manifest') manifest = parsePhotoManifest(bytes);
    else if (role.type === 'mealManifest') mealManifest = parseMealsManifest(bytes);
    else if (isPhotoRole(role) && !jpegSize(bytes)) {
      throw new BackupFileError(`${shown(entry.name)} não é uma foto JPEG.`);
    }
    done += 1;
    onProgress?.(done, items.length);
  }

  const photos = sortArchivedPhotos(
    photoItems.map(({ entry, role }) =>
      archivedPhoto(entry, role, manifest?.listed.get(`${role.date}|${role.pose}`), () =>
        zip.read(entry, { maxBytes: MAX_PHOTO_BYTES }),
      ),
    ),
  );
  const photosExportedAt = manifest?.exportedAt ?? null;
  // As refeições só vêm no backup completo.
  const meals = sortArchivedMeals(
    items
      .filter((item) => item.role.type === 'meal')
      .map(({ entry, role }) =>
        archivedMeal(entry, role, mealManifest?.listed.get(role.id), () =>
          zip.read(entry, { maxBytes: MAX_PHOTO_BYTES }),
        ),
      ),
  );
  return {
    kind: full ? 'full' : 'photos',
    backup,
    photos: { photos, exportedAt: photosExportedAt },
    meals: full ? { meals, exportedAt: mealManifest?.exportedAt ?? null } : null,
    exportedAt: backup?.exportedAt ?? photosExportedAt,
  };
}

// Abre e confere um arquivo de backup. `source` é { size, read(início, fim) } (blobSource ou
// bytesSource, de lib/zip.js); onProgress(feitos, total) acompanha a conferência de um zip.
// Devolve:
//   { kind: 'full',   backup, photos: { photos, exportedAt }, meals: { meals, exportedAt }, exportedAt }
//                                                                              backup completo
//   { kind: 'photos', backup: null, photos: { photos, exportedAt }, meals: null, exportedAt }
//                                                                              zip só das fotos
//   { kind: 'json',   backup, photos: null, meals: null, exportedAt }          backup em JSON
// `backup` é o resultado de parseBackup (lib/backup.js) e cada foto tem { date, pose, name, bytes,
// takenAt, updatedAt, read() }; cada refeição, { id, date, name, bytes, kind, caption, takenAt,
// updatedAt, read() }. Um arquivo que não passa na conferência lança BackupFileError ou
// ZipError, com a mensagem para a pessoa; nada é alterado.
export async function openBackupFile(source, { onProgress } = {}) {
  if (!source || !(source.size > 0)) throw new BackupFileError('O arquivo está vazio.');
  const head = await source.read(0, Math.min(4, source.size));
  return isZipFile(head) ? openArchive(source, onProgress) : openJson(source);
}

// ---- Restauração ----

// Aplica um backup já conferido, na ordem que deixa o aparelho como estava se algo falhar:
//   1. as refeições novas do plano (planMealImport) e as fotos novas (planPhotoImport), de forma
//      atômica: se uma não abrir ou a gravação falhar, as já gravadas são desfeitas, nos dois
//      acervos, e o erro é lançado, antes de qualquer outra mudança;
//   2. importDevice(): o resto que fica só no aparelho (síncrono, sem rede);
//   3. importCloud(): registros, passos e metas, pela fila de envio do app.
// onPhotoProgress(feitas, total) conta as fotos dos dois acervos.
// Devolve { photos: { added, skipped, invalid }, meals: { added, skipped, invalid }, device, cloud },
// com o que cada passo devolveu.
export async function restoreBackup({
  photoStore,
  photoPlan,
  prepare,
  onPhotoProgress,
  mealStore,
  mealPlan,
  prepareMeal,
  importDevice,
  importCloud,
}) {
  const none = { added: 0, skipped: 0, invalid: 0 };
  const mealTotal = (mealStore && mealPlan?.fresh.length) || 0;
  const photoTotal = photoPlan?.fresh.length ?? 0;
  const total = mealTotal + photoTotal;

  // As refeições entram primeiro e ficam por confirmar: se as fotos de progresso falharem depois,
  // elas são desfeitas (lib/meals.js, importAll).
  let pendingMeals = null;
  if (mealTotal) {
    pendingMeals = await importMealArchive(mealStore, mealPlan, {
      prepare: prepareMeal,
      onProgress: (done) => onPhotoProgress?.(done, total),
      atomic: true,
    });
  }
  let photos = none;
  if (photoTotal) {
    try {
      photos = await importPhotoArchive(photoStore, photoPlan, {
        prepare,
        onProgress: (done) => onPhotoProgress?.(mealTotal + done, total),
        atomic: true,
      });
    } catch (error) {
      await pendingMeals?.undo();
      throw error;
    }
  }
  pendingMeals?.commit();
  const meals = pendingMeals
    ? { added: pendingMeals.added, skipped: pendingMeals.skipped, invalid: pendingMeals.invalid }
    : none;

  const device = importDevice ? importDevice(photos, meals) : null;
  const cloud = importCloud ? await importCloud(photos, device, meals) : null;
  return { photos, meals, device, cloud };
}
