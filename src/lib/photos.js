// Fotos de progresso (frente e lado), guardadas neste aparelho.
//
// Privacidade: são fotos do corpo, e o banco do app (Firebase) é aberto. Por isso nada daqui vai
// para o Firebase: nem a imagem, nem a miniatura, nem um indicador de que o dia tem foto. Este
// módulo não fala com a rede: não importa lib/storage.js, lib/settings.js, lib/http.js nem
// lib/backup.js, e não chama fetch (o teste photos-privacy.test.js falha se isso mudar).
//
// Pronto para sincronizar: uma camada opcional (por exemplo, o Google Drive da própria pessoa, com
// consentimento explícito) pode ser construída por cima deste acervo sem mudá-lo. Para isso:
//   • cada foto tem identidade estável (data + pose; photoFileName dá o nome do arquivo) e um
//     updatedAt (ISO) que decide quem vence: a última gravação ganha;
//   • excluir deixa uma lápide { date, pose, deletedAt } no índice, para outro aparelho saber da
//     exclusão; tirar a foto de novo apaga a lápide;
//   • subscribeChanges avisa cada gravação e exclusão; put e remove aceitam
//     { origin: 'remote', updatedAt } para aplicar o que veio de fora sem devolver o eco;
//   • list() enumera fotos e lápides sem ler as imagens; getBlob lê uma imagem.
//
// Armazenamento: IndexedDB (banco "diet-photos"), em três object stores com a mesma chave
// "AAAA-MM-DD|pose":
//   index → foto:   { key, date, pose, width, height, bytes, thumbBytes, takenAt, savedAt, updatedAt }
//           lápide: { key, date, pose, deleted: true, deletedAt }
//           (pequeno: é só o que o app lê ao abrir)
//   full  → ArrayBuffer com o JPEG (lado maior de ~1600 px)
//   thumb → ArrayBuffer com a miniatura em JPEG (lado maior de ~320 px)
// As gravações de uma foto (ou de uma exclusão) vão na mesma transação.
import { formatDayMonthLong, formatMonth, isISODate, parseISODate, todayISO } from './dates.js';

export const POSES = ['front', 'side'];
export const POSE_LABELS = { front: 'Frente', side: 'Lado' };
// "Foto de frente", "foto de lado".
export const POSE_PHRASES = { front: 'de frente', side: 'de lado' };
// Nome do arquivo no backup: 2026-12-22_frente.jpg.
export const POSE_FILE_NAMES = { front: 'frente', side: 'lado' };

export const PHOTO_MIME = 'image/jpeg';
export const DB_NAME = 'diet-photos';
const STORES = ['index', 'full', 'thumb'];

export const isPose = (pose) => POSES.includes(pose);
// Nome estável do arquivo de uma foto (no backup em zip e em uma futura sincronização):
// "2026-12-22_frente.jpg".
export const photoFileName = (date, pose) => `${date}_${POSE_FILE_NAMES[pose]}.jpg`;
export const otherPose = (pose) => (pose === 'front' ? 'side' : 'front');
export const photoKey = (date, pose) => `${date}|${pose}`;

export function parsePhotoKey(key) {
  if (typeof key !== 'string') return null;
  const [date, pose, ...rest] = key.split('|');
  return rest.length === 0 && isISODate(date) && isPose(pose) ? { date, pose } : null;
}

// "Foto de frente de 22 de dezembro" (com o ano quando não é o ano corrente).
export const photoAlt = (pose, date, today = todayISO()) =>
  `Foto ${POSE_PHRASES[pose]} de ${formatDayMonthLong(date, today)}`;

// "7,4 MB", "512 kB", "0 kB".
export function formatBytes(bytes) {
  const value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  const units = [
    ['GB', 1024 ** 3],
    ['MB', 1024 ** 2],
  ];
  for (const [unit, size] of units) {
    if (value >= size) {
      return `${(value / size).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${unit}`;
    }
  }
  return `${Math.round(value / 1024).toLocaleString('pt-BR')} kB`;
}

// ---- Índice: dias e poses ----

const isRecord = (meta) =>
  meta !== null &&
  typeof meta === 'object' &&
  isISODate(meta.date) &&
  isPose(meta.pose) &&
  meta.key === photoKey(meta.date, meta.pose);
// Uma foto excluída deixa uma lápide (deleted: true) no índice, no lugar do registro da foto.
const isMeta = (meta) => isRecord(meta) && meta.deleted !== true;

// Instante (ISO) válido? É o que ordena as gravações entre aparelhos.
export const isTimestamp = (value) => typeof value === 'string' && !Number.isNaN(Date.parse(value));
// Quando o registro mudou pela última vez: a foto pelo updatedAt, a lápide pelo deletedAt.
// Registros antigos, de antes do updatedAt, valem pela hora em que foram gravados.
const stampOf = (entry) => {
  const stamp = entry?.deleted ? entry.deletedAt : (entry?.updatedAt ?? entry?.savedAt ?? entry?.takenAt);
  return isTimestamp(stamp) ? stamp : null;
};
const stampTime = (stamp) => (stamp ? Date.parse(stamp) : -Infinity);

// Dias com alguma foto, do mais antigo para o mais recente: [{ date, front, side }] (meta ou null).
export function buildDays(metas) {
  const byDate = new Map();
  for (const meta of metas) {
    if (!isMeta(meta)) continue;
    const day = byDate.get(meta.date) ?? { date: meta.date, front: null, side: null };
    day[meta.pose] = meta;
    byDate.set(meta.date, day);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// Linha do tempo: meses do mais recente para o mais antigo, cada um com os dias também do mais
// recente para o mais antigo. [{ key: '2026-12', label: 'Dezembro de 2026', days }]
export function groupByMonth(days) {
  const months = [];
  for (const day of [...days].reverse()) {
    const key = day.date.slice(0, 7);
    let month = months[months.length - 1];
    if (month?.key !== key) {
      month = { key, label: formatMonth(day.date), days: [] };
      months.push(month);
    }
    month.days.push(day);
  }
  return months;
}

// Datas que têm foto daquela pose, da mais antiga para a mais recente.
export const datesWithPose = (days, pose) => days.filter((day) => day[pose]).map((day) => day.date);

// Comparação "antes e depois": por padrão, a primeira foto e a mais recente daquela pose.
// Com menos de duas, não há o que comparar: { before: null, after: null }.
export function compareDefaults(days, pose) {
  const dates = datesWithPose(days, pose);
  if (dates.length < 2) return { before: null, after: null };
  return { before: dates[0], after: dates[dates.length - 1] };
}

// Mantém a escolha da pessoa enquanto ela fizer sentido (as duas datas ainda têm foto daquela
// pose e "antes" vem antes de "depois"); o que deixou de valer volta ao padrão.
export function resolveCompare(days, pose, chosen = {}) {
  const dates = datesWithPose(days, pose);
  if (dates.length < 2) return { before: null, after: null };
  const first = dates[0];
  const last = dates[dates.length - 1];
  const keptBefore = dates.includes(chosen.before);
  const keptAfter = dates.includes(chosen.after);
  let before = keptBefore ? chosen.before : first;
  let after = keptAfter ? chosen.after : last;
  if (before >= after) {
    if (keptAfter && after > first) before = first;
    else if (keptBefore && before < last) after = last;
    else [before, after] = [first, last];
  }
  return { before, after };
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const daysBetween = (from, to) => Math.round((parseISODate(to) - parseISODate(from)) / DAY_MS);

// "1 dia", "40 dias".
export const formatDaySpan = (days) => `${Math.abs(days)} ${Math.abs(days) === 1 ? 'dia' : 'dias'}`;

// A partir de duas semanas, o mesmo intervalo em semanas: "5 semanas e 5 dias", "12 semanas".
export function formatWeekSpan(days) {
  const n = Math.abs(days);
  if (n < 14) return null;
  const weeks = Math.floor(n / 7);
  const rest = n % 7;
  return rest ? `${weeks} semanas e ${formatDaySpan(rest)}` : `${weeks} semanas`;
}

// Foto usada como "fantasma" para alinhar a nova: a mais recente daquela pose antes do dia; sem
// nenhuma antes, a mais próxima depois; por último, a do próprio dia (ao refazer a primeira foto).
export function ghostDate(days, date, pose) {
  const dates = datesWithPose(days, pose);
  const earlier = dates.filter((d) => d < date);
  if (earlier.length) return earlier[earlier.length - 1];
  const later = dates.find((d) => d > date);
  return later ?? (dates.includes(date) ? date : null);
}

// Dia vizinho no visualizador: -1 = o anterior, +1 = o seguinte. Com `pose`, só contam os dias
// que têm foto daquela pose (passar pelas fotos de frente, uma a uma); sem ela, qualquer foto.
// O dia de partida não precisa ter foto.
export function neighborDay(days, date, step, pose = null) {
  const dates = pose ? datesWithPose(days, pose) : days.map((day) => day.date);
  if (step < 0) return dates.findLast((d) => d < date) ?? null;
  return dates.find((d) => d > date) ?? null;
}

// ---- Dimensões ----

// Reduz (nunca amplia) para caber em max × max, mantendo a proporção.
export function fitWithin(width, height, max) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// Recorte central com a proporção pedida (largura ÷ altura), como object-fit: cover.
export function coverCrop(width, height, aspect) {
  let cropWidth = width;
  let cropHeight = Math.round(width / aspect);
  if (cropHeight > height) {
    cropHeight = height;
    cropWidth = Math.round(height * aspect);
  }
  return {
    x: Math.round((width - cropWidth) / 2),
    y: Math.round((height - cropHeight) / 2),
    width: cropWidth,
    height: cropHeight,
  };
}

// Largura e altura de um JPEG, lidas do cabeçalho (marcador SOF), ou null se não for um JPEG.
export function jpegSize(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at += 1; // preenchimento
      continue;
    }
    // SOF0–SOF15, menos DHT (C4), JPG (C8) e DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = (bytes[at + 5] << 8) | bytes[at + 6];
      const width = (bytes[at + 7] << 8) | bytes[at + 8];
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2; // marcadores sem tamanho
      continue;
    }
    at += 2 + ((bytes[at + 2] << 8) | bytes[at + 3]);
  }
  return null;
}

// ---- Armazenamento ----

const toArrayBuffer = async (data) => {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  if (typeof Blob !== 'undefined' && data instanceof Blob) return data.arrayBuffer();
  throw new TypeError('A foto precisa ser um Blob ou bytes.');
};

// Backend em memória, para os testes (e como último recurso onde não há IndexedDB: as fotos
// valem só até fechar o app). Mesmo contrato do backend do IndexedDB:
//   getAll(store) → valores; get(store, key) → valor ou undefined;
//   write([{ store, key, value }]) → grava tudo ou nada (value undefined exclui).
export function createMemoryBackend() {
  const stores = Object.fromEntries(STORES.map((name) => [name, new Map()]));
  const copy = (value) => (value instanceof ArrayBuffer ? value.slice(0) : structuredClone(value));
  return {
    stores,
    async getAll(store) {
      return [...stores[store].values()].map(copy);
    },
    async get(store, key) {
      const value = stores[store].get(key);
      return value === undefined ? undefined : copy(value);
    },
    async write(ops) {
      for (const { store } of ops) if (!stores[store]) throw new Error(`store desconhecido: ${store}`);
      for (const { store, key, value } of ops) {
        if (value === undefined) stores[store].delete(key);
        else stores[store].set(key, copy(value));
      }
    },
  };
}

const requestDone = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

export function createIndexedDBBackend({ indexedDB = globalThis.indexedDB, name = DB_NAME } = {}) {
  let opening = null;

  const open = () => {
    opening ??= new Promise((resolve, reject) => {
      if (!indexedDB) {
        reject(new Error('IndexedDB indisponível'));
        return;
      }
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        for (const store of STORES) {
          if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        // Outra aba pediu uma versão nova (ou apagou o banco): solta a conexão.
        db.onversionchange = () => {
          db.close();
          opening = null;
        };
        db.onclose = () => {
          opening = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error ?? new Error('Não foi possível abrir o IndexedDB'));
      request.onblocked = () => reject(new Error('IndexedDB bloqueado por outra aba'));
    }).catch((error) => {
      opening = null;
      throw error;
    });
    return opening;
  };

  return {
    async getAll(store) {
      const db = await open();
      return requestDone(db.transaction(store, 'readonly').objectStore(store).getAll());
    },
    async get(store, key) {
      const db = await open();
      return requestDone(db.transaction(store, 'readonly').objectStore(store).get(key));
    },
    async write(ops) {
      const db = await open();
      const transaction = db.transaction([...new Set(ops.map((op) => op.store))], 'readwrite');
      const done = new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new Error('Gravação cancelada'));
      });
      for (const { store, key, value } of ops) {
        const objectStore = transaction.objectStore(store);
        if (value === undefined) objectStore.delete(key);
        else objectStore.put(value, key);
      }
      return done;
    },
  };
}

// Uma importação atômica falhou e não foi possível desfazer o que ela já tinha gravado: parte das
// fotos ficou no aparelho. `cause` é o erro que parou a importação.
export class PhotoRollbackError extends Error {
  constructor(cause) {
    super('A importação das fotos parou no meio e não foi possível desfazer.', { cause });
    this.name = 'PhotoRollbackError';
  }
}

const EMPTY = Object.freeze({
  ready: false,
  available: true,
  days: Object.freeze([]),
  byDate: new Map(),
  count: 0,
  bytes: 0,
});

// O que list() mostra de cada registro do índice: o bastante para comparar dois acervos.
const describe = (entry) =>
  entry.deleted
    ? {
        date: entry.date,
        pose: entry.pose,
        fileName: photoFileName(entry.date, entry.pose),
        deleted: true,
        updatedAt: entry.deletedAt,
        deletedAt: entry.deletedAt,
      }
    : {
        date: entry.date,
        pose: entry.pose,
        fileName: photoFileName(entry.date, entry.pose),
        deleted: false,
        updatedAt: entry.updatedAt,
        bytes: entry.bytes,
        thumbBytes: entry.thumbBytes,
        width: entry.width,
        height: entry.height,
        takenAt: entry.takenAt,
      };

// Acervo de fotos. O índice (dias, poses, tamanhos, lápides) fica na memória depois de load(); as
// imagens são lidas sob demanda. subscribe/getSnapshot servem ao useSyncExternalStore do React.
//
//   load()                            lê o índice (uma vez; as chamadas seguintes reaproveitam)
//   getSnapshot()                     { ready, available, days, byDate, count, bytes } (só fotos)
//   put(date, pose, photo, options)   grava { full, thumb, width, height, takenAt? }; devolve o meta
//   remove(date, pose, options)       exclui e deixa a lápide; devolve true se havia foto
//   getBlob(date, pose, kind)         Blob da imagem ('full') ou da miniatura ('thumb'), ou null
//   getURL(date, pose, kind)          object URL (quem chama dá o revokeObjectURL), ou null
//   usage()                           { count, days, bytes }
//   list()                            fotos e lápides, com data, pose, fileName, updatedAt e
//                                     tamanho, sem ler as imagens
//   subscribeChanges(listener)        avisa cada gravação e exclusão:
//                                     { type: 'put' | 'delete', date, pose, updatedAt, origin }
//   exportAll()                       gerador assíncrono de { meta, bytes } em ordem de data
//   importAll(photos, onProgress, { atomic })
//                                     mescla: só entra o que ainda não existe; nunca exclui. Com
//                                     atomic, é tudo ou nada: se uma foto falhar, as já gravadas
//                                     por esta importação são desfeitas
//   persist()                         pede ao navegador para não descartar os dados
//
// options de put e remove: { origin: 'remote', updatedAt } aplica uma mudança vinda de outro
// aparelho, com o carimbo dela. Ela só entra se for mais nova do que o que há aqui (a última
// gravação vence) e sai no aviso com origin 'remote', para quem sincroniza não devolver o eco.
// Sem options, a mudança é deste aparelho (origin 'local') e leva a hora atual.
export function createPhotoStore({
  backend = createIndexedDBBackend(),
  now = () => new Date(),
  today = todayISO,
  storage = globalThis.navigator?.storage,
  createObjectURL = (blob) => URL.createObjectURL(blob),
} = {}) {
  let index = new Map(); // chave → registro da foto ou lápide
  let snapshot = EMPTY;
  let loading = null;
  let persistAsked = false;
  let queue = Promise.resolve();
  const listeners = new Set();
  const changeListeners = new Set();

  const publish = (patch = {}) => {
    const metas = [...index.values()].filter(isMeta);
    const days = buildDays(metas);
    snapshot = Object.freeze({
      ready: snapshot.ready,
      available: snapshot.available,
      ...patch,
      days: Object.freeze(days),
      byDate: new Map(days.map((day) => [day.date, day])),
      count: metas.length,
      bytes: metas.reduce((sum, meta) => sum + (meta.bytes || 0) + (meta.thumbBytes || 0), 0),
    });
    for (const listener of [...listeners]) listener();
  };

  const emit = (type, date, pose, updatedAt, origin) => {
    for (const listener of [...changeListeners]) {
      try {
        listener({ type, date, pose, updatedAt, origin });
      } catch {
        // Um ouvinte com erro não desfaz a gravação nem cala os outros.
      }
    }
  };

  // Uma gravação por vez: comparar os carimbos e gravar não se mistura com outra mudança.
  const serial = (task) => {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  };

  const check = (date, pose) => {
    if (!isISODate(date)) throw new TypeError(`Data inválida para a foto: ${date}`);
    if (!isPose(pose)) throw new TypeError(`Pose inválida: ${pose}`);
  };

  // Carimbo de uma mudança feita neste aparelho: a hora pedida (numa importação) ou a atual, mas
  // sempre depois do que já existe para aquele dia e pose. Assim a ação da pessoa vence o que
  // estava guardado, mesmo com o relógio atrasado.
  const localStamp = (current, at, preferred) => {
    const floor = stampTime(stampOf(current));
    for (const candidate of [preferred, at]) {
      if (isTimestamp(candidate) && Date.parse(candidate) > floor) return new Date(candidate).toISOString();
    }
    return new Date(floor + 1).toISOString();
  };

  // Carimbo de uma mudança vinda de outro aparelho, ou null se ela for mais antiga do que o que há
  // aqui. No empate fica como está: é a mesma mudança chegando de novo.
  const remoteStamp = (current, updatedAt) => {
    if (!isTimestamp(updatedAt)) throw new TypeError('Uma mudança remota precisa do updatedAt (ISO).');
    return Date.parse(updatedAt) > stampTime(stampOf(current)) ? new Date(updatedAt).toISOString() : null;
  };

  async function persist() {
    if (persistAsked) return null;
    persistAsked = true;
    try {
      if (typeof storage?.persist !== 'function') return null;
      if (typeof storage.persisted === 'function' && (await storage.persisted())) return true;
      return await storage.persist();
    } catch {
      return null;
    }
  }

  function load({ force = false } = {}) {
    if (force) loading = null;
    loading ??= backend.getAll('index').then(
      (entries) => {
        // Fotos gravadas antes do updatedAt valem pela hora em que foram guardadas.
        index = new Map(
          entries
            .filter(isRecord)
            .map((entry) => [
              entry.key,
              entry.deleted || entry.updatedAt ? entry : { ...entry, updatedAt: stampOf(entry) },
            ]),
        );
        publish({ ready: true, available: true });
        if (snapshot.count) persist();
        return snapshot;
      },
      () => {
        // Sem IndexedDB (navegação privada em alguns navegadores): o app segue sem as fotos.
        index = new Map();
        publish({ ready: true, available: false });
        return snapshot;
      },
    );
    return loading;
  }

  // saved: a hora deste aparelho na gravação; updatedAt: o carimbo da mudança.
  async function writePhoto(date, pose, photo, saved, updatedAt) {
    const [full, thumb] = await Promise.all([toArrayBuffer(photo.full), toArrayBuffer(photo.thumb)]);
    if (!full.byteLength || !thumb.byteLength) throw new TypeError('Foto vazia.');
    const key = photoKey(date, pose);
    const meta = {
      key,
      date,
      pose,
      width: Math.round(photo.width) || 0,
      height: Math.round(photo.height) || 0,
      bytes: full.byteLength,
      thumbBytes: thumb.byteLength,
      takenAt: typeof photo.takenAt === 'string' ? photo.takenAt : saved,
      // savedAt: quando entrou neste aparelho (renova a miniatura na tela).
      // updatedAt: quando a foto mudou, em qualquer aparelho (decide quem vence numa sincronização).
      savedAt: saved,
      updatedAt,
    };
    // A gravação no índice substitui a lápide, se a foto tinha sido excluída.
    await backend.write([
      { store: 'full', key, value: full },
      { store: 'thumb', key, value: thumb },
      { store: 'index', key, value: meta },
    ]);
    index.set(key, meta);
    return meta;
  }

  // Desfaz o que uma importação atômica gravou: tira a imagem e a miniatura e devolve ao índice o
  // que havia antes (nada, ou a lápide de uma exclusão). Só mexe no que continua sendo o registro
  // gravado pela importação: uma foto refeita pela pessoa nesse meio-tempo fica.
  const rollback = (written) =>
    serial(async () => {
      const mine = written.filter(({ key, meta }) => index.get(key) === meta);
      if (!mine.length) return;
      await backend.write(
        mine.flatMap(({ key, previous }) => [
          { store: 'full', key, value: undefined },
          { store: 'thumb', key, value: undefined },
          { store: 'index', key, value: previous },
        ]),
      );
      for (const { key, previous } of mine) {
        if (previous) index.set(key, previous);
        else index.delete(key);
      }
    });

  return {
    load,
    persist,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,

    subscribeChanges(listener) {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },

    // Devolve o meta gravado, ou null quando uma mudança remota é mais antiga do que o que há aqui.
    async put(date, pose, photo, { origin = 'local', updatedAt } = {}) {
      check(date, pose);
      const remote = origin === 'remote';
      // O dia futuro só é barrado para o que nasce aqui: o outro aparelho conferiu no relógio dele.
      if (!remote && date > today()) throw new RangeError('Não dá para guardar fotos de dias futuros.');
      await load();
      return serial(async () => {
        const current = index.get(photoKey(date, pose));
        const at = now().toISOString();
        const stamp = remote ? remoteStamp(current, updatedAt) : localStamp(current, at);
        if (!stamp) return null;
        const meta = await writePhoto(date, pose, photo, at, stamp);
        publish();
        persist();
        emit('put', date, pose, stamp, remote ? 'remote' : 'local');
        return meta;
      });
    },

    // A foto sai e fica uma lápide no índice, para outro aparelho saber da exclusão.
    async remove(date, pose, { origin = 'local', updatedAt } = {}) {
      check(date, pose);
      const remote = origin === 'remote';
      await load();
      return serial(async () => {
        const key = photoKey(date, pose);
        const current = index.get(key);
        const existed = isMeta(current);
        // Aqui não havia foto: nada foi excluído, então não há o que contar a outro aparelho.
        // Já a exclusão remota fica anotada mesmo assim, para barrar uma foto mais antiga que chegue depois.
        if (!remote && !existed) return false;
        const stamp = remote ? remoteStamp(current, updatedAt) : localStamp(current, now().toISOString());
        if (!stamp) return false;
        const tombstone = { key, date, pose, deleted: true, deletedAt: stamp };
        await backend.write([
          { store: 'full', key, value: undefined },
          { store: 'thumb', key, value: undefined },
          { store: 'index', key, value: tombstone },
        ]);
        index.set(key, tombstone);
        if (existed) publish();
        emit('delete', date, pose, stamp, remote ? 'remote' : 'local');
        return existed;
      });
    },

    async getBlob(date, pose, kind = 'full') {
      check(date, pose);
      const buffer = await backend.get(kind === 'thumb' ? 'thumb' : 'full', photoKey(date, pose));
      return buffer ? new Blob([buffer], { type: PHOTO_MIME }) : null;
    },

    async getURL(date, pose, kind = 'full') {
      const blob = await this.getBlob(date, pose, kind);
      return blob ? createObjectURL(blob) : null;
    },

    usage() {
      return { count: snapshot.count, days: snapshot.days.length, bytes: snapshot.bytes };
    },

    // Fotos e lápides em ordem de data e pose, sem ler as imagens (getBlob lê uma).
    async list() {
      await load();
      return [...index.values()].sort((a, b) => a.key.localeCompare(b.key)).map(describe);
    },

    async *exportAll() {
      await load();
      const metas = [...index.values()].filter(isMeta).sort((a, b) => a.key.localeCompare(b.key));
      for (const meta of metas) {
        const buffer = await backend.get('full', meta.key);
        if (buffer) yield { meta, bytes: new Uint8Array(buffer) };
      }
    },

    // photos: lista (ou iterável assíncrono) de { date, pose, full, thumb, width, height, takenAt?,
    // updatedAt? }. Uma foto que já existe naquele dia e pose fica como está. Dias futuros e itens
    // inválidos são ignorados. O updatedAt do backup é mantido (o mesmo acervo em dois aparelhos
    // fica igual); uma foto que volta depois de excluída aqui ganha um carimbo novo, para a volta
    // valer mais do que a exclusão. Devolve { added, skipped, invalid }.
    //
    // Com { atomic: true } (a restauração de um backup), é tudo ou nada: um item inválido ou uma
    // gravação que falha (sem espaço, por exemplo) desfaz o que esta importação já gravou, sem
    // deixar lápides, e o erro é lançado; o acervo fica como estava. Os avisos de mudança só saem
    // depois que tudo entrou. Se nem desfazer for possível, o erro é um PhotoRollbackError.
    async importAll(photos, onProgress, { atomic = false } = {}) {
      await load();
      const result = { added: 0, skipped: 0, invalid: 0 };
      const written = []; // só com atomic: { key, meta, previous } do que esta importação gravou
      let done = 0;
      try {
        for await (const photo of photos) {
          done += 1;
          if (!photo || !isISODate(photo.date) || !isPose(photo.pose) || photo.date > today()) {
            if (atomic) throw new TypeError('Foto inválida na importação.');
            result.invalid += 1;
          } else {
            const outcome = await serial(async () => {
              const key = photoKey(photo.date, photo.pose);
              const current = index.get(key);
              if (isMeta(current)) return 'skipped';
              try {
                const at = now().toISOString();
                const stamp = localStamp(current, at, photo.updatedAt);
                const meta = await writePhoto(photo.date, photo.pose, photo, at, stamp);
                if (atomic) written.push({ key, meta, previous: current });
                else emit('put', photo.date, photo.pose, stamp, 'local');
                return 'added';
              } catch (error) {
                if (atomic || !(error instanceof TypeError)) throw error;
                return 'invalid';
              }
            });
            result[outcome] += 1;
          }
          onProgress?.(done);
        }
      } catch (error) {
        if (!atomic) throw error;
        const undone = await rollback(written).then(
          () => true,
          () => false,
        );
        if (undone) {
          result.added = 0;
          publish();
          throw error;
        }
        // Nem desfazer deu: o que entrou fica, e é avisado como qualquer outra gravação.
        for (const { meta } of written) emit('put', meta.date, meta.pose, meta.updatedAt, 'local');
        throw new PhotoRollbackError(error);
      } finally {
        // Mesmo se a gravação parar no meio (ex.: sem espaço), o que já entrou aparece na tela.
        if (result.added) {
          publish();
          persist();
        }
      }
      for (const { meta } of written) emit('put', meta.date, meta.pose, meta.updatedAt, 'local');
      return result;
    },
  };
}
