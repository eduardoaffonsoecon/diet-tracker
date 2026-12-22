// Fotos de progresso (frente e lado), guardadas SÓ neste aparelho.
//
// Regra de privacidade: são fotos do corpo, e o banco do app (Firebase) é aberto. Por isso nada
// daqui vai para a rede: nem a imagem, nem a miniatura, nem um indicador de que o dia tem foto.
// Este módulo não importa lib/storage.js, lib/settings.js, lib/http.js nem lib/backup.js, e não
// chama fetch; o teste photos-privacy.test.js falha se isso mudar.
//
// Armazenamento: IndexedDB (banco "diet-photos"), em três object stores com a mesma chave
// "AAAA-MM-DD|pose":
//   index → { key, date, pose, width, height, bytes, thumbBytes, takenAt, savedAt }
//           (pequeno: é só o que o app lê ao abrir)
//   full  → ArrayBuffer com o JPEG (lado maior de ~1600 px)
//   thumb → ArrayBuffer com a miniatura em JPEG (lado maior de ~320 px)
// As três gravações de uma foto vão na mesma transação.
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

const isMeta = (meta) =>
  meta !== null &&
  typeof meta === 'object' &&
  isISODate(meta.date) &&
  isPose(meta.pose) &&
  meta.key === photoKey(meta.date, meta.pose);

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

const EMPTY = Object.freeze({
  ready: false,
  available: true,
  days: Object.freeze([]),
  byDate: new Map(),
  count: 0,
  bytes: 0,
});

// Acervo de fotos. O índice (dias, poses, tamanhos) fica na memória depois de load(); as imagens
// são lidas sob demanda. subscribe/getSnapshot servem ao useSyncExternalStore do React.
//
//   load()                         lê o índice (uma vez; as chamadas seguintes reaproveitam)
//   getSnapshot()                  { ready, available, days, byDate, count, bytes }
//   put(date, pose, photo)         grava { full, thumb, width, height, takenAt? }; devolve o meta
//   remove(date, pose)             exclui; devolve true se havia foto
//   getBlob(date, pose, kind)      Blob da imagem ('full') ou da miniatura ('thumb'), ou null
//   getURL(date, pose, kind)       object URL (quem chama dá o revokeObjectURL), ou null
//   usage()                        { count, days, bytes }
//   exportAll()                    gerador assíncrono de { meta, bytes } em ordem de data
//   importAll(photos, onProgress)  mescla: só entra o que ainda não existe; nunca exclui
//   persist()                      pede ao navegador para não descartar os dados
export function createPhotoStore({
  backend = createIndexedDBBackend(),
  now = () => new Date(),
  today = todayISO,
  storage = globalThis.navigator?.storage,
  createObjectURL = (blob) => URL.createObjectURL(blob),
} = {}) {
  let index = new Map(); // chave → meta
  let snapshot = EMPTY;
  let loading = null;
  let persistAsked = false;
  const listeners = new Set();

  const publish = (patch = {}) => {
    const metas = [...index.values()];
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

  const check = (date, pose) => {
    if (!isISODate(date)) throw new TypeError(`Data inválida para a foto: ${date}`);
    if (!isPose(pose)) throw new TypeError(`Pose inválida: ${pose}`);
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
      (metas) => {
        index = new Map(metas.filter(isMeta).map((meta) => [meta.key, meta]));
        publish({ ready: true, available: true });
        if (index.size) persist();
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

  async function writePhoto(date, pose, photo) {
    const [full, thumb] = await Promise.all([toArrayBuffer(photo.full), toArrayBuffer(photo.thumb)]);
    if (!full.byteLength || !thumb.byteLength) throw new TypeError('Foto vazia.');
    const key = photoKey(date, pose);
    const stamp = now().toISOString();
    const meta = {
      key,
      date,
      pose,
      width: Math.round(photo.width) || 0,
      height: Math.round(photo.height) || 0,
      bytes: full.byteLength,
      thumbBytes: thumb.byteLength,
      takenAt: typeof photo.takenAt === 'string' ? photo.takenAt : stamp,
      savedAt: stamp,
    };
    await backend.write([
      { store: 'full', key, value: full },
      { store: 'thumb', key, value: thumb },
      { store: 'index', key, value: meta },
    ]);
    index.set(key, meta);
    return meta;
  }

  return {
    load,
    persist,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,

    async put(date, pose, photo) {
      check(date, pose);
      if (date > today()) throw new RangeError('Não dá para guardar fotos de dias futuros.');
      await load();
      const meta = await writePhoto(date, pose, photo);
      publish();
      persist();
      return meta;
    },

    async remove(date, pose) {
      check(date, pose);
      await load();
      const key = photoKey(date, pose);
      const existed = index.has(key);
      await backend.write(STORES.map((store) => ({ store, key, value: undefined })));
      index.delete(key);
      if (existed) publish();
      return existed;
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

    async *exportAll() {
      await load();
      const metas = [...index.values()].sort((a, b) => a.key.localeCompare(b.key));
      for (const meta of metas) {
        const buffer = await backend.get('full', meta.key);
        if (buffer) yield { meta, bytes: new Uint8Array(buffer) };
      }
    },

    // photos: lista (ou iterável assíncrono) de { date, pose, full, thumb, width, height, takenAt? }.
    // Uma foto que já existe naquele dia e pose fica como está. Dias futuros e itens inválidos
    // são ignorados. Devolve { added, skipped, invalid }.
    async importAll(photos, onProgress) {
      await load();
      const result = { added: 0, skipped: 0, invalid: 0 };
      let done = 0;
      try {
        for await (const photo of photos) {
          done += 1;
          if (!photo || !isISODate(photo.date) || !isPose(photo.pose) || photo.date > today()) {
            result.invalid += 1;
          } else if (index.has(photoKey(photo.date, photo.pose))) {
            result.skipped += 1;
          } else {
            try {
              await writePhoto(photo.date, photo.pose, photo);
              result.added += 1;
            } catch (error) {
              if (!(error instanceof TypeError)) throw error;
              result.invalid += 1;
            }
          }
          onProgress?.(done);
        }
      } finally {
        // Mesmo se a gravação parar no meio (ex.: sem espaço), o que já entrou aparece na tela.
        if (result.added) {
          publish();
          persist();
        }
      }
      return result;
    },
  };
}
