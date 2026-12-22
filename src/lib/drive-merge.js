// Backup no Google Drive: o manifesto e o plano de cada sincronização, em funções puras.
// Nada aqui fala com a rede nem lê os acervos: recebe dados e devolve o que fazer. Quem executa é
// lib/drive-sync.js.
//
// Na pasta oculta do app no Drive (appDataFolder) ficam:
//   • um arquivo por foto, o JPEG inteiro, com o nome de photoFileName ("2026-12-22_frente.jpg").
//     Cada arquivo leva, nas propriedades do próprio Drive (appProperties), o updatedAt da foto:
//     o arquivo sozinho já diz qual versão ele guarda;
//   • manifest.json, pequeno, com o índice das fotos (inclusive as lápides das excluídas) e o
//     registro privado, no mesmo formato da seção `privateLog` do backup em JSON:
//       {
//         "app": "diet-tracker", "kind": "drive-backup", "version": 1,
//         "writtenAt": "2026-12-22T10:00:00.000Z",
//         "photos": [
//           { "date": "2026-12-22", "pose": "front", "updatedAt": "…", "bytes": 181234,
//             "width": 1200, "height": 1600, "takenAt": "…" },
//           { "date": "2026-12-20", "pose": "side", "deleted": true, "updatedAt": "…" }
//         ],
//         "privateLog": { "days": { … }, "label": { … }, "icon": { … } }
//       }
//
// Regra de mesclagem, por registro (uma foto é data + pose; no registro privado, uma data ou uma
// escolha de nome ou ícone): vale o carimbo mais novo; no empate, fica o deste aparelho. A conta
// é refeita do zero a cada sincronização, a partir do que há aqui e do que há no Drive: não existe
// fila. Interromper no meio não estraga nada, e a próxima rodada continua de onde parou:
//   • o manifesto só lista uma foto depois que o arquivo dela está no Drive;
//   • um arquivo que já subiu, mas ainda não entrou no manifesto, é reconhecido pelo updatedAt
//     das propriedades e não sobe de novo;
//   • uma foto deste aparelho só é apagada quando o manifesto traz uma lápide mais nova que ela.
//
// Os carimbos vêm de quem fez a mudança (os acervos garantem que uma mudança feita aqui é sempre
// mais nova do que o que já estava aqui). O relógio deste aparelho nunca entra na comparação.
import { isISODate } from './dates.js';
import { POSES, POSE_FILE_NAMES, isTimestamp, photoFileName, photoKey } from './photos.js';
import { buildPrivateSection, parsePrivateSection } from './private-backup.js';
import { mergeRecords } from './private-log.js';
import { mergeIdentity } from './private-prefs.js';

export const MANIFEST_NAME = 'manifest.json';
export const MANIFEST_APP = 'diet-tracker';
export const MANIFEST_KIND = 'drive-backup';
export const MANIFEST_VERSION = 1;

const POSE_BY_FILE_NAME = Object.fromEntries(POSES.map((pose) => [POSE_FILE_NAMES[pose], pose]));
const PHOTO_FILE = new RegExp(`^(\\d{4}-\\d{2}-\\d{2})_(${Object.keys(POSE_BY_FILE_NAME).join('|')})\\.jpg$`);

// "2026-12-22_frente.jpg" → { date, pose }; outro nome, null.
export function parsePhotoFileName(name) {
  const match = typeof name === 'string' ? PHOTO_FILE.exec(name) : null;
  return match && isISODate(match[1]) ? { date: match[1], pose: POSE_BY_FILE_NAME[match[2]] } : null;
}

const iso = (stamp) => new Date(stamp).toISOString();
const time = (stamp) => Date.parse(stamp);
// Um carimbo absurdo (arquivo estragado) venceria para sempre qualquer mudança feita depois dele.
const LAST_STAMP = Date.parse('2100-01-01T00:00:00.000Z');
const isSaneStamp = (stamp) => isTimestamp(stamp) && time(stamp) < LAST_STAMP;
const positive = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : undefined);

// Um registro do índice de fotos, validado: a foto ou a lápide. O que não serve vira null.
export function cleanPhotoRecord(value) {
  if (value === null || typeof value !== 'object') return null;
  const { date, pose } = value;
  if (!isISODate(date) || !POSES.includes(pose) || !isSaneStamp(value.updatedAt)) return null;
  const updatedAt = iso(value.updatedAt);
  if (value.deleted === true) return { date, pose, deleted: true, updatedAt };
  const record = { date, pose, updatedAt };
  for (const field of ['bytes', 'width', 'height']) {
    const number = positive(value[field]);
    if (number) record[field] = number;
  }
  if (isTimestamp(value.takenAt)) record.takenAt = iso(value.takenAt);
  return record;
}

const keyOf = (record) => photoKey(record.date, record.pose);
const byKey = (a, b) => keyOf(a).localeCompare(keyOf(b));

// Índice válido, com um registro por foto (o mais novo, se o arquivo trouxer repetidos).
function cleanPhotoIndex(value) {
  const index = new Map();
  for (const item of Array.isArray(value) ? value : []) {
    const record = cleanPhotoRecord(item);
    if (!record) continue;
    const known = index.get(keyOf(record));
    if (!known || time(record.updatedAt) > time(known.updatedAt)) index.set(keyOf(record), record);
  }
  return index;
}

// A seção do registro privado como vai para o arquivo, a partir do que parsePrivateSection leu.
const sectionOf = ({ records, label, icon }) =>
  Object.keys(records).length === 0 && !label && !icon
    ? null
    : { days: { ...records }, ...(label && { label }), ...(icon && { icon }) };

const EMPTY_PRIVATE = () => parsePrivateSection(null);

export const emptyManifest = () => ({ photos: new Map(), privateLog: EMPTY_PRIVATE() });

// Lê o texto de manifest.json.
//   { ok: true, manifest: { photos: Map, privateLog: { records, label, icon } }, damaged }
//   { ok: false, reason: 'newer', version }  um formato mais novo do que este app conhece
// Sem arquivo (null) ou com um arquivo ilegível, o manifesto vale como vazio (`damaged` diz que
// havia um arquivo e ele não serviu): nada deste aparelho é apagado por isso, e a rodada guarda o
// arquivo ilegível com outro nome e grava um manifesto novo no lugar.
export function parseManifest(text) {
  if (text === null || text === undefined) return { ok: true, manifest: emptyManifest(), damaged: false };
  const damaged = { ok: true, manifest: emptyManifest(), damaged: true };
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return damaged;
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return damaged;
  if (data.app !== MANIFEST_APP || data.kind !== MANIFEST_KIND) return damaged;
  if (!Number.isInteger(data.version) || data.version < 1) return damaged;
  if (data.version > MANIFEST_VERSION) return { ok: false, reason: 'newer', version: data.version };
  const privateLog = parsePrivateSection(data.privateLog);
  return {
    ok: true,
    manifest: { photos: cleanPhotoIndex(data.photos), privateLog: privateLog.error ? EMPTY_PRIVATE() : privateLog },
    // Uma seção privada ilegível também vale como vazia.
    damaged: Boolean(privateLog.error),
  };
}

// Junta dois manifestos (o Drive pode ter mais de um, se dois aparelhos criaram o arquivo ao
// mesmo tempo): por registro, vale o mais novo.
export function mergeManifests(a, b) {
  const photos = new Map(a.photos);
  for (const [key, record] of b.photos) {
    const known = photos.get(key);
    if (!known || time(record.updatedAt) > time(known.updatedAt)) photos.set(key, record);
  }
  const records = mergeRecords(a.privateLog.records, b.privateLog.records);
  const identity = mergeIdentity(
    { labelAt: a.privateLog.label?.at ?? null, iconAt: a.privateLog.icon?.at ?? null },
    b.privateLog,
  );
  return {
    photos,
    privateLog: {
      records,
      label: 'label' in identity ? { value: identity.label, at: identity.labelAt } : a.privateLog.label,
      icon: 'icon' in identity ? { value: identity.icon, at: identity.iconAt } : a.privateLog.icon,
    },
  };
}

// O objeto que vai para manifest.json. `photos` é o índice (Map ou lista) e `privateSection`, a
// seção do registro privado já montada (ou null).
export function buildManifest(photos, privateSection, writtenAt = new Date()) {
  const list = [...(photos instanceof Map ? photos.values() : photos)].map(cleanPhotoRecord).filter(Boolean);
  return {
    app: MANIFEST_APP,
    kind: MANIFEST_KIND,
    version: MANIFEST_VERSION,
    writtenAt: writtenAt.toISOString(),
    photos: list.sort(byKey),
    ...(privateSection && { privateLog: privateSection }),
  };
}

// O conteúdo de um manifesto, sem a hora da gravação: dois manifestos com a mesma impressão não
// precisam ser gravados de novo.
export const manifestFingerprint = (photos, privateSection) =>
  JSON.stringify({ ...buildManifest(photos, privateSection, new Date(0)), writtenAt: undefined });

// ---- Arquivos da pasta do app ----

// Separa a listagem do Drive ([{ id, name, size, modifiedTime, appProperties }]):
//   manifests  os arquivos manifest.json (quase sempre um)
//   photos     Map chave → o arquivo que vale para aquela foto: { id, name, bytes, updatedAt,
//              takenAt, width, height }. updatedAt vem das propriedades do arquivo; null se faltar
//   extras     arquivos repetidos da mesma foto (dois aparelhos enviaram ao mesmo tempo): sobram
//   other      arquivos que este app não conhece: ficam como estão
export function indexFiles(files) {
  const manifests = [];
  const other = [];
  const candidates = new Map();
  for (const file of Array.isArray(files) ? files : []) {
    if (!file || typeof file.id !== 'string' || !file.id) continue;
    if (file.name === MANIFEST_NAME) {
      manifests.push(file);
      continue;
    }
    const parsed = parsePhotoFileName(file.name);
    if (!parsed) {
      other.push(file);
      continue;
    }
    const properties = file.appProperties ?? {};
    const entry = {
      ...parsed,
      id: file.id,
      name: file.name,
      bytes: positive(Number(file.size)),
      updatedAt: isSaneStamp(properties.updatedAt) ? iso(properties.updatedAt) : null,
      takenAt: isTimestamp(properties.takenAt) ? iso(properties.takenAt) : undefined,
      width: positive(Number(properties.width)),
      height: positive(Number(properties.height)),
      modifiedTime: isTimestamp(file.modifiedTime) ? iso(file.modifiedTime) : null,
    };
    const key = keyOf(entry);
    candidates.set(key, [...(candidates.get(key) ?? []), entry]);
  }
  // Entre arquivos repetidos, vale o da versão mais nova (sem carimbo, por último) e, no empate, o
  // gravado por último.
  const stampOf = (entry) => (entry.updatedAt ? time(entry.updatedAt) : -1);
  const newerFirst = (a, b) =>
    stampOf(b) - stampOf(a) || (b.modifiedTime ?? '').localeCompare(a.modifiedTime ?? '') || a.id.localeCompare(b.id);
  const photos = new Map();
  const extras = [];
  for (const [key, entries] of candidates) {
    const [best, ...rest] = entries.sort(newerFirst);
    photos.set(key, best);
    extras.push(...rest);
  }
  // O manifesto mais antigo é o que fica; os outros são juntados nele e apagados.
  manifests.sort(
    (a, b) => String(a.createdTime ?? '').localeCompare(String(b.createdTime ?? '')) || a.id.localeCompare(b.id),
  );
  return { manifests, photos, extras, other };
}

// O que o Drive guarda de cada foto, juntando o manifesto com os arquivos que estão lá de fato:
// Map chave → { date, pose, updatedAt, deleted, fileId, … }. Uma foto sem `fileId` está no
// manifesto, mas o arquivo não existe (não dá para baixar; quem a tiver envia de novo).
export function remoteIndex(manifestPhotos, filePhotos) {
  const index = new Map();
  for (const [key, record] of manifestPhotos) index.set(key, { ...record, fileId: null });
  for (const [key, file] of filePhotos) {
    const listed = index.get(key);
    // Arquivo sem carimbo (não foi este app que enviou assim): vale o do manifesto, se houver.
    const stamp = file.updatedAt ?? (listed && !listed.deleted ? listed.updatedAt : file.modifiedTime);
    if (!stamp) continue;
    // Uma lápide do manifesto mais nova que o arquivo: o arquivo é um resto e será apagado.
    if (listed?.deleted && time(listed.updatedAt) >= time(stamp)) {
      index.set(key, { ...listed, staleFileId: file.id });
      continue;
    }
    const same = listed && !listed.deleted && listed.updatedAt === stamp;
    index.set(
      key,
      cleanRemote({
        date: file.date,
        pose: file.pose,
        updatedAt: stamp,
        bytes: file.bytes ?? (same ? listed.bytes : undefined),
        width: file.width ?? (same ? listed.width : undefined),
        height: file.height ?? (same ? listed.height : undefined),
        takenAt: file.takenAt ?? (same ? listed.takenAt : undefined),
        fileId: file.id,
      }),
    );
  }
  return index;
}

const cleanRemote = ({ fileId, ...record }) => ({ ...cleanPhotoRecord(record), fileId });

// Como a foto aparece no manifesto (sem os campos de apoio do plano).
const manifestRecord = (record) => cleanPhotoRecord(record);

// O registro de uma foto deste aparelho (um item de store.list()) no formato do manifesto.
export const localRecord = (item) =>
  cleanPhotoRecord(item.deleted ? { ...item, updatedAt: item.updatedAt ?? item.deletedAt } : item);

// ---- Plano ----

// Compara o acervo deste aparelho com o que há no Drive e diz o que fazer.
//   localPhotos    store.list(): fotos e lápides daqui
//   manifestPhotos Map do manifesto (parseManifest, mergeManifests)
//   files          indexFiles(listagem do Drive)
// Devolve:
//   downloads     fotos mais novas no Drive: [{ date, pose, updatedAt, fileId, takenAt, bytes }]
//   localDeletes  lápides do manifesto mais novas que a foto daqui: [{ date, pose, updatedAt }]
//   uploads       fotos mais novas aqui (ou que faltam lá): [{ date, pose, updatedAt, fileId, record }],
//                 com o `fileId` do arquivo a substituir, se houver
//   remoteDeletes arquivos que sobram no Drive (foto excluída, arquivo repetido): [{ fileId, name }]
//   photos        Map do índice como ele já vale no Drive agora (lápides juntadas, fotos que
//                 estão lá): é o que pode ir para o manifesto antes de qualquer envio. A cada envio
//                 concluído, o registro da foto entra nele (uploaded()).
//   missing       fotos que o manifesto lista, mas cujo arquivo não está no Drive nem aqui
export function planSync({ localPhotos = [], manifestPhotos = new Map(), files = indexFiles([]) }) {
  const remote = remoteIndex(manifestPhotos, files.photos);
  const local = new Map();
  for (const item of localPhotos) {
    const record = localRecord(item);
    if (record) local.set(keyOf(record), record);
  }

  const plan = { downloads: [], localDeletes: [], uploads: [], remoteDeletes: [], photos: new Map(), missing: 0 };
  const dropFile = (fileId, date, pose) => plan.remoteDeletes.push({ fileId, name: photoFileName(date, pose) });

  for (const key of new Set([...local.keys(), ...remote.keys()])) {
    const mine = local.get(key);
    const theirs = remote.get(key);
    // Ganha o carimbo mais novo; no empate (e sem nada do outro lado), o deste aparelho.
    const localWins = mine && (!theirs || time(mine.updatedAt) >= time(theirs.updatedAt));
    // O arquivo que está no Drive para esta foto, mesmo que seja o resto de uma foto excluída.
    const fileId = theirs?.fileId ?? theirs?.staleFileId ?? null;

    if (localWins && !mine.deleted) {
      const upToDate = theirs && !theirs.deleted && theirs.fileId && theirs.updatedAt === mine.updatedAt;
      if (upToDate) {
        plan.photos.set(key, manifestRecord(mine));
        continue;
      }
      // Falta enviar (por cima do arquivo que estiver lá). Até o envio terminar, o manifesto
      // continua dizendo o que o Drive tem de verdade.
      if (theirs) plan.photos.set(key, manifestRecord(theirs));
      plan.uploads.push({ date: mine.date, pose: mine.pose, updatedAt: mine.updatedAt, fileId, record: mine });
      continue;
    }

    if (localWins) {
      // A exclusão daqui vale: a lápide vai para o manifesto e o arquivo, se ainda existir, sai.
      plan.photos.set(key, manifestRecord(mine));
      if (fileId) dropFile(fileId, mine.date, mine.pose);
      continue;
    }

    plan.photos.set(key, manifestRecord(theirs));
    if (theirs.deleted) {
      if (theirs.staleFileId) dropFile(theirs.staleFileId, theirs.date, theirs.pose);
      // Só apaga aqui o que existe aqui: sem foto, a lápide fica só no manifesto.
      if (mine && !mine.deleted) {
        plan.localDeletes.push({ date: theirs.date, pose: theirs.pose, updatedAt: theirs.updatedAt });
      }
    } else if (theirs.fileId) {
      plan.downloads.push({
        date: theirs.date,
        pose: theirs.pose,
        updatedAt: theirs.updatedAt,
        fileId: theirs.fileId,
        takenAt: theirs.takenAt,
        bytes: theirs.bytes,
      });
    } else {
      plan.missing += 1;
    }
  }

  for (const extra of files.extras) plan.remoteDeletes.push({ fileId: extra.id, name: extra.name });

  const order = (a, b) => keyOf(a).localeCompare(keyOf(b));
  plan.uploads.sort(order);
  plan.localDeletes.sort(order);
  // Num aparelho novo, as fotos mais recentes chegam primeiro.
  plan.downloads.sort((a, b) => order(b, a));
  return plan;
}

// Depois de um envio concluído: a foto passa a constar do índice que vai para o manifesto.
export function uploaded(photos, record) {
  photos.set(keyOf(record), manifestRecord(record));
  return photos;
}

// Quantas fotos (sem as lápides) um índice guarda.
export const countPhotos = (photos) => [...photos.values()].filter((record) => !record.deleted).length;

// ---- Registro privado ----

// Junta o registro privado deste aparelho com o do manifesto.
//   records, prefs  privateLog.records() e privatePrefs.get() daqui
//   remote          a seção lida do manifesto: { records, label, icon }
// Devolve:
//   section   a seção juntada, como vai para o manifesto (null se não há nada)
//   incoming  o Drive tem algo mais novo para este aparelho (dias, nome ou ícone)
//   outgoing  o manifesto precisa ser regravado (a seção juntada difere da que está lá)
export function mergePrivate(records, prefs, remote = EMPTY_PRIVATE()) {
  const merged = mergeRecords(records, remote.records);
  const identity = mergeIdentity(prefs, remote);
  const section = buildPrivateSection(merged, { ...prefs, ...identity });
  return {
    section,
    incoming: merged !== records || Object.keys(identity).length > 0,
    outgoing: JSON.stringify(section) !== JSON.stringify(sectionOf(remote)),
  };
}

// A seção do manifesto no formato de privateLog.importData e privatePrefs.applyIdentity.
export const privateIncoming = (remote) => ({
  days: { ...remote.records },
  label: remote.label,
  icon: remote.icon,
});

export { sectionOf as privateSectionOf };
