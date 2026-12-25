// Diário de refeições por foto: a pessoa fotografa o que comeu, sem digitar nada, para ela e a
// nutricionista verem depois. Não há leitura automática das fotos nem contagem de calorias.
//
// Onde ficam: neste aparelho, num banco próprio do IndexedDB ("diet-meals"), vizinho do das fotos de
// progresso ("diet-photos", lib/photos.js). São acervos separados de propósito: o banco das fotos do
// corpo não muda de versão nem de formato (um app antigo continua abrindo o dele), e o caminho que
// compartilha as refeições de um dia nunca alcança as fotos do corpo. Nada daqui vai para o
// Firebase: este módulo não fala com a rede (meals-privacy.test.js falha se isso mudar). As
// refeições saem do aparelho pelo backup completo (lib/meals-archive.js), pelo backup no Google
// Drive da própria pessoa (lib/meals-drive.js) e por "Compartilhar o dia", um toque dela.
//
// Cada refeição tem uma identidade estável, que também é o nome do arquivo no backup:
//   "2026-12-25_123045_k3f9"  =  dia + hora do relógio (HHMMSS) + 4 caracteres ao acaso
// A ordem alfabética dos nomes é a ordem do dia. A imagem de uma refeição não muda depois de
// guardada; o tipo (café, almoço, lanche, jantar) e a legenda, sim.
//
// Três object stores com a mesma chave (o id), como no acervo das fotos:
//   index → refeição: { key, id, date, kind, caption, width, height, bytes, thumbBytes, takenAt,
//                       savedAt, updatedAt }
//           lápide:   { key, id, date, deleted: true, deletedAt }
//   full  → ArrayBuffer com o JPEG (lado maior de ~1280 px)
//   thumb → ArrayBuffer com a miniatura em JPEG (lado maior de ~320 px)
//
// Pronto para sincronizar, pelas mesmas regras das fotos: updatedAt decide quem vence (a última
// mudança ganha), excluir deixa uma lápide, e put, update e remove aceitam { origin: 'remote',
// updatedAt } para aplicar o que veio de outro aparelho sem devolver o eco.
import { isISODate, todayISO } from './dates.js';
import { PHOTO_MIME, createIndexedDBBackend, isTimestamp } from './photos.js';

export const MEALS_DB_NAME = 'diet-meals';
export const MEAL_MIME = PHOTO_MIME;
// Mais do que isso num dia não é um diário de refeições; o limite também segura o espaço usado.
export const MEALS_PER_DAY = 8;
export const MEAL_CAPTION_MAX = 80;

export const MEAL_KINDS = ['breakfast', 'lunch', 'snack', 'dinner'];
export const MEAL_KIND_LABELS = { breakfast: 'Café', lunch: 'Almoço', snack: 'Lanche', dinner: 'Jantar' };
export const isMealKind = (kind) => MEAL_KINDS.includes(kind);

const pad = (n) => String(n).padStart(2, '0');

// Tipo sugerido pela hora do relógio ("HH:MM"): a pessoa só troca se a sugestão errar.
//   05:00 a 10:29 café · 10:30 a 14:59 almoço · 15:00 a 18:29 lanche · 18:30 a 22:59 jantar · madrugada: lanche
export function suggestMealKind(time) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(time ?? ''));
  if (!match) return 'snack';
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  if (minutes >= 5 * 60 && minutes < 10 * 60 + 30) return 'breakfast';
  if (minutes >= 10 * 60 + 30 && minutes < 15 * 60) return 'lunch';
  if (minutes >= 15 * 60 && minutes < 18 * 60 + 30) return 'snack';
  if (minutes >= 18 * 60 + 30 && minutes < 23 * 60) return 'dinner';
  return 'snack';
}

// ---- Identidade e nomes ----

const ID = /^(\d{4}-\d{2}-\d{2})_([01]\d|2[0-3])([0-5]\d)([0-5]\d)_([a-z0-9]{4})$/;

// "2026-12-25_123045_k3f9" → { id, date, time: "12:30" }; outro texto, null.
export function parseMealId(id) {
  const match = typeof id === 'string' ? ID.exec(id) : null;
  return match && isISODate(match[1]) ? { id, date: match[1], time: `${match[2]}:${match[3]}` } : null;
}
export const isMealId = (id) => parseMealId(id) !== null;
// Hora do relógio em que a refeição foi fotografada: "12:30". Vem do id, então não muda com o fuso.
export const mealTime = (id) => parseMealId(id)?.time ?? null;

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const randomSuffix = (random) =>
  Array.from({ length: 4 }, () => ALPHABET[Math.floor(random() * ALPHABET.length) % ALPHABET.length]).join('');

// Id de uma refeição nova: o dia escolhido e a hora do relógio de `at`.
export function createMealId(date, at = new Date(), random = Math.random) {
  return `${date}_${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}_${randomSuffix(random)}`;
}

// Nome estável do arquivo de uma refeição (no backup em zip e no Drive): "<id>.jpg".
export const mealFileName = (id) => `${id}.jpg`;
// "2026-12-25_123045_k3f9.jpg" → { id, date, time }. Só o nome exato que o app escreve.
export function parseMealFileName(name) {
  return typeof name === 'string' && name.endsWith('.jpg') ? parseMealId(name.slice(0, -4)) : null;
}

// A hora que vale para uma refeição guardada no dia `date`. Uma foto escolhida da galeria traz a
// hora em que foi tirada (`fileTime`, em milissegundos): ela vale se for daquele mesmo dia; senão,
// vale a hora de agora.
export function mealMoment(date, { now = new Date(), fileTime = null } = {}) {
  const sameDay = (moment) => `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}` === date;
  const fromFile = Number.isFinite(fileTime) ? new Date(fileTime) : null;
  return fromFile && !Number.isNaN(fromFile.getTime()) && sameDay(fromFile) ? fromFile : now;
}

// Legenda como é guardada: uma linha, sem espaços nas pontas, até MEAL_CAPTION_MAX caracteres.
export function cleanCaption(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, MEAL_CAPTION_MAX).trim();
}

// "Almoço às 12:30" e, com legenda, "Almoço às 12:30: arroz e feijão".
export function mealLabel(meal) {
  const time = mealTime(meal.id);
  const kind = MEAL_KIND_LABELS[meal.kind] ?? 'Refeição';
  return `${kind}${time ? ` às ${time}` : ''}${meal.caption ? `: ${meal.caption}` : ''}`;
}

// "1 refeição", "3 refeições".
export const formatMealCount = (count) => `${count} ${count === 1 ? 'refeição' : 'refeições'}`;

// ---- Índice ----

const isRecord = (meta) =>
  meta !== null &&
  typeof meta === 'object' &&
  isMealId(meta.id) &&
  meta.key === meta.id &&
  meta.date === parseMealId(meta.id).date;
const isMeta = (meta) => isRecord(meta) && meta.deleted !== true;

const stampOf = (entry) => {
  const stamp = entry?.deleted ? entry.deletedAt : (entry?.updatedAt ?? entry?.savedAt ?? entry?.takenAt);
  return isTimestamp(stamp) ? stamp : null;
};
const stampTime = (stamp) => (stamp ? Date.parse(stamp) : -Infinity);

// Dias com alguma refeição, do mais antigo para o mais recente, cada um com as refeições na ordem
// do dia: [{ date, meals }].
// Ordem das refeições de um dia: pela hora (que está no id). Duas fotos do mesmo segundo ficam na
// ordem em que foram tiradas (takenAt tem os milissegundos); o resto do id só desempata.
const ID_TIME_LENGTH = 'AAAA-MM-DD_HHMMSS'.length;
export function compareMeals(a, b) {
  return (
    a.id.slice(0, ID_TIME_LENGTH).localeCompare(b.id.slice(0, ID_TIME_LENGTH)) ||
    String(a.takenAt ?? '').localeCompare(String(b.takenAt ?? '')) ||
    a.id.localeCompare(b.id)
  );
}

export function buildMealDays(metas) {
  const byDate = new Map();
  for (const meta of metas) {
    if (!isMeta(meta)) continue;
    const day = byDate.get(meta.date) ?? { date: meta.date, meals: [] };
    day.meals.push(meta);
    byDate.set(meta.date, day);
  }
  const days = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  for (const day of days) day.meals.sort(compareMeals);
  return days;
}

// Todas as refeições em ordem (dia e hora), para o visualizador passar de uma à outra.
export const flattenMeals = (days) => days.flatMap((day) => day.meals);

// Vizinha no visualizador: -1 = a anterior, +1 = a seguinte; null no fim da fila.
export function neighborMeal(days, id, step) {
  const all = flattenMeals(days);
  const at = all.findIndex((meal) => meal.id === id);
  if (at < 0) return null;
  return all[at + step] ?? null;
}

// O dia chegou ao limite de fotos?
export const dayIsFull = (meals) => (meals?.length ?? 0) >= MEALS_PER_DAY;

// ---- Armazenamento ----

const toArrayBuffer = async (data) => {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  if (typeof Blob !== 'undefined' && data instanceof Blob) return data.arrayBuffer();
  throw new TypeError('A foto precisa ser um Blob ou bytes.');
};

// O dia já tem MEALS_PER_DAY fotos: a tela avisa em vez de guardar mais uma.
export class MealLimitError extends Error {
  constructor() {
    super(`O dia já tem ${MEALS_PER_DAY} fotos de refeição.`);
    this.name = 'MealLimitError';
  }
}

// Uma importação atômica falhou e não foi possível desfazer o que ela já tinha gravado.
export class MealRollbackError extends Error {
  constructor(cause) {
    super('A importação das refeições parou no meio e não foi possível desfazer.', { cause });
    this.name = 'MealRollbackError';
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
    ? { id: entry.id, date: entry.date, fileName: mealFileName(entry.id), deleted: true, updatedAt: entry.deletedAt }
    : {
        id: entry.id,
        date: entry.date,
        fileName: mealFileName(entry.id),
        deleted: false,
        updatedAt: entry.updatedAt,
        kind: entry.kind,
        caption: entry.caption,
        bytes: entry.bytes,
        width: entry.width,
        height: entry.height,
        takenAt: entry.takenAt,
      };

// Acervo das refeições. O índice fica na memória depois de load(); as imagens são lidas sob
// demanda. subscribe/getSnapshot servem ao useSyncExternalStore do React.
//
//   load()                          lê o índice (uma vez)
//   getSnapshot()                   { ready, available, days, byDate, count, bytes } (só refeições)
//   add(date, photo, options)       guarda uma refeição nova: { full, thumb, width, height } mais
//                                   { at, kind, caption } opcionais; devolve o meta. Recusa dias
//                                   futuros e o dia cheio (MealLimitError)
//   update(id, { kind, caption })   troca o tipo ou a legenda; devolve o meta (ou null)
//   remove(id)                      exclui e deixa a lápide; devolve o que saiu, { meta, full, thumb },
//                                   para o "Desfazer", ou null se não havia
//   restore(removed)                desfaz uma exclusão: a mesma refeição volta, com carimbo novo
//   clear()                         exclui todas (com lápides); devolve quantas eram
//   getBlob(id, kind) / getURL      a imagem ('full') ou a miniatura ('thumb'), ou null
//   usage()                         { count, days, bytes }
//   list()                          refeições e lápides, sem ler as imagens
//   subscribeChanges(listener)      avisa cada mudança: { type: 'put' | 'update' | 'delete', id,
//                                   date, updatedAt, origin }
//   put(meal, photo, options)       grava uma refeição com o id dado (importação e sincronização)
//   exportAll()                     gerador assíncrono de { meta, bytes } em ordem
//   importAll(meals, onProgress, { atomic })
//                                   mescla: só entra o que ainda não existe; nunca exclui. Devolve
//                                   { added, skipped, invalid, commit, undo }; com atomic é tudo ou
//                                   nada, e quem chama confirma (commit) ou desfaz (undo) no fim
//   persist()                       pede ao navegador para não descartar os dados
export function createMealStore({
  backend = createIndexedDBBackend({ name: MEALS_DB_NAME }),
  now = () => new Date(),
  today = todayISO,
  random = Math.random,
  storage = globalThis.navigator?.storage,
  createObjectURL = (blob) => URL.createObjectURL(blob),
} = {}) {
  let index = new Map(); // id → refeição ou lápide
  let snapshot = EMPTY;
  let loading = null;
  let persistAsked = false;
  let queue = Promise.resolve();
  const listeners = new Set();
  const changeListeners = new Set();

  const publish = (patch = {}) => {
    const metas = [...index.values()].filter(isMeta);
    const days = buildMealDays(metas);
    snapshot = Object.freeze({
      ready: snapshot.ready,
      available: snapshot.available,
      ...patch,
      days: Object.freeze(days),
      byDate: new Map(days.map((day) => [day.date, day.meals])),
      count: metas.length,
      bytes: metas.reduce((sum, meta) => sum + (meta.bytes || 0) + (meta.thumbBytes || 0), 0),
    });
    for (const listener of [...listeners]) listener();
  };

  const emit = (type, meta, updatedAt, origin) => {
    for (const listener of [...changeListeners]) {
      try {
        listener({ type, id: meta.id, date: meta.date, updatedAt, origin });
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

  // Carimbo de uma mudança feita aqui: sempre depois do que já existe para aquela refeição.
  const localStamp = (current, at, preferred) => {
    const floor = stampTime(stampOf(current));
    for (const candidate of [preferred, at]) {
      if (isTimestamp(candidate) && Date.parse(candidate) > floor) return new Date(candidate).toISOString();
    }
    return new Date(floor + 1).toISOString();
  };

  // Carimbo de uma mudança vinda de outro aparelho, ou null se ela for mais antiga do que o que há aqui.
  const remoteStamp = (current, updatedAt) => {
    if (!isTimestamp(updatedAt)) throw new TypeError('Uma mudança remota precisa do updatedAt (ISO).');
    return Date.parse(updatedAt) > stampTime(stampOf(current)) ? new Date(updatedAt).toISOString() : null;
  };

  const stampFor = (current, { origin, updatedAt }, preferred) =>
    origin === 'remote' ? remoteStamp(current, updatedAt) : localStamp(current, now().toISOString(), preferred);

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
        index = new Map(entries.filter(isRecord).map((entry) => [entry.key, entry]));
        publish({ ready: true, available: true });
        if (snapshot.count) persist();
        return snapshot;
      },
      () => {
        // Sem IndexedDB (navegação privada em alguns navegadores): o app segue sem o diário.
        index = new Map();
        publish({ ready: true, available: false });
        return snapshot;
      },
    );
    return loading;
  }

  const checkId = (id) => {
    const parsed = parseMealId(id);
    if (!parsed) throw new TypeError(`Refeição inválida: ${id}`);
    return parsed;
  };

  // Grava a imagem, a miniatura e o registro na mesma transação. `fields`: { kind, caption, takenAt }.
  async function writeMeal(id, photo, fields, updatedAt) {
    const { date, time } = checkId(id);
    const [full, thumb] = await Promise.all([toArrayBuffer(photo.full), toArrayBuffer(photo.thumb)]);
    if (!full.byteLength || !thumb.byteLength) throw new TypeError('Foto vazia.');
    const saved = now().toISOString();
    const meta = {
      key: id,
      id,
      date,
      kind: isMealKind(fields.kind) ? fields.kind : suggestMealKind(time),
      caption: cleanCaption(fields.caption),
      width: Math.round(photo.width) || 0,
      height: Math.round(photo.height) || 0,
      bytes: full.byteLength,
      thumbBytes: thumb.byteLength,
      takenAt: isTimestamp(fields.takenAt) ? new Date(fields.takenAt).toISOString() : saved,
      savedAt: saved,
      updatedAt,
    };
    await backend.write([
      { store: 'full', key: id, value: full },
      { store: 'thumb', key: id, value: thumb },
      { store: 'index', key: id, value: meta },
    ]);
    index.set(id, meta);
    return meta;
  }

  // Desfaz o que uma importação gravou: tira as imagens e devolve ao índice o que havia antes (nada,
  // ou a lápide). Só mexe no que continua sendo o registro gravado por ela.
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

  // A exclusão de uma refeição, dentro da fila. Devolve o meta que saiu (ou null).
  async function removeNow(id, options) {
    const { date } = checkId(id);
    const remote = options.origin === 'remote';
    const current = index.get(id);
    const existed = isMeta(current);
    // Aqui não havia: nada foi excluído. Já a exclusão remota fica anotada mesmo assim, para barrar
    // uma cópia mais antiga que chegue depois.
    if (!remote && !existed) return null;
    const stamp = stampFor(current, options);
    if (!stamp) return null;
    const tombstone = { key: id, id, date, deleted: true, deletedAt: stamp };
    await backend.write([
      { store: 'full', key: id, value: undefined },
      { store: 'thumb', key: id, value: undefined },
      { store: 'index', key: id, value: tombstone },
    ]);
    index.set(id, tombstone);
    emit('delete', tombstone, stamp, remote ? 'remote' : 'local');
    return existed ? current : null;
  }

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

    async add(date, photo, { at, kind, caption } = {}) {
      if (!isISODate(date)) throw new TypeError(`Data inválida para a refeição: ${date}`);
      if (date > today()) throw new RangeError('Não dá para guardar refeições de dias futuros.');
      await load();
      return serial(async () => {
        if (dayIsFull(snapshot.byDate.get(date))) throw new MealLimitError();
        const moment = at instanceof Date && !Number.isNaN(at.getTime()) ? at : now();
        let id = createMealId(date, moment, random);
        while (index.has(id)) id = createMealId(date, moment, random);
        const stamp = localStamp(null, now().toISOString());
        const meta = await writeMeal(id, photo, { kind, caption, takenAt: moment.toISOString() }, stamp);
        publish();
        persist();
        emit('put', meta, stamp, 'local');
        return meta;
      });
    },

    // Grava uma refeição com o id dado: { id, kind, caption, takenAt }. Devolve o meta, ou null
    // quando uma mudança remota é mais antiga do que o que há aqui.
    async put(meal, photo, { origin = 'local', updatedAt } = {}) {
      checkId(meal?.id);
      await load();
      return serial(async () => {
        const stamp = stampFor(index.get(meal.id), { origin, updatedAt });
        if (!stamp) return null;
        const meta = await writeMeal(meal.id, photo, meal, stamp);
        publish();
        persist();
        emit('put', meta, stamp, origin === 'remote' ? 'remote' : 'local');
        return meta;
      });
    },

    // Troca o tipo ou a legenda. Sem mudança de fato, não grava nada (nem avisa).
    async update(id, patch = {}, { origin = 'local', updatedAt } = {}) {
      checkId(id);
      await load();
      return serial(async () => {
        const current = index.get(id);
        if (!isMeta(current)) return null;
        const next = {
          ...current,
          kind: isMealKind(patch.kind) ? patch.kind : current.kind,
          caption: patch.caption === undefined ? current.caption : cleanCaption(patch.caption),
        };
        const remote = origin === 'remote';
        if (!remote && next.kind === current.kind && next.caption === current.caption) return current;
        const stamp = stampFor(current, { origin, updatedAt });
        if (!stamp) return null;
        next.updatedAt = stamp;
        await backend.write([{ store: 'index', key: id, value: next }]);
        index.set(id, next);
        publish();
        emit('update', next, stamp, remote ? 'remote' : 'local');
        return next;
      });
    },

    async remove(id, { origin = 'local', updatedAt } = {}) {
      checkId(id);
      await load();
      // As imagens são lidas antes de sair, para o "Desfazer" poder devolvê-las.
      const keep = origin !== 'remote' && isMeta(index.get(id));
      const [full, thumb] = keep ? await Promise.all([backend.get('full', id), backend.get('thumb', id)]) : [];
      return serial(async () => {
        const meta = await removeNow(id, { origin, updatedAt });
        if (!meta) return null;
        publish();
        return { meta, full, thumb };
      });
    },

    // Desfaz uma exclusão: a mesma refeição (id, tipo, legenda, hora) volta com um carimbo novo,
    // que vale mais do que a lápide. Devolve o meta, ou null se não há o que devolver.
    async restore(removed) {
      if (!removed?.meta || !removed.full || !removed.thumb) return null;
      const { meta, full, thumb } = removed;
      return this.put(meta, { full, thumb, width: meta.width, height: meta.height });
    },

    // Exclui todas as refeições deste aparelho (cada uma deixa a sua lápide). Devolve quantas eram.
    async clear() {
      await load();
      return serial(async () => {
        const ids = [...index.values()].filter(isMeta).map((meta) => meta.id);
        let removed = 0;
        try {
          for (const id of ids) if (await removeNow(id, {})) removed += 1;
        } finally {
          if (removed) publish();
        }
        return removed;
      });
    },

    async getBlob(id, kind = 'full') {
      checkId(id);
      const buffer = await backend.get(kind === 'thumb' ? 'thumb' : 'full', id);
      return buffer ? new Blob([buffer], { type: MEAL_MIME }) : null;
    },

    async getURL(id, kind = 'full') {
      const blob = await this.getBlob(id, kind);
      return blob ? createObjectURL(blob) : null;
    },

    usage() {
      return { count: snapshot.count, days: snapshot.days.length, bytes: snapshot.bytes };
    },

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

    // meals: lista (ou iterável assíncrono) de { id, full, thumb, width, height, kind?, caption?,
    // takenAt?, updatedAt? }. Uma refeição que já existe aqui fica como está (a importação não
    // duplica nem substitui). Dias futuros e itens inválidos são ignorados; o limite por dia é da
    // tela, e não vale aqui: um backup nunca perde fotos ao voltar. O updatedAt do backup é mantido;
    // uma refeição que volta depois de excluída aqui ganha um carimbo novo.
    //
    // Com { atomic: true }, um item inválido ou uma gravação que falha desfaz o que esta importação
    // já gravou e lança o erro. Dando certo, o resultado traz commit() e undo(): quem restaura
    // vários acervos chama commit() no fim, ou undo() se um passo seguinte falhar (lib/full-backup.js).
    async importAll(meals, onProgress, { atomic = false } = {}) {
      await load();
      const result = { added: 0, skipped: 0, invalid: 0 };
      const written = []; // { key, meta, previous } do que esta importação gravou
      let done = 0;
      try {
        for await (const meal of meals) {
          done += 1;
          const parsed = parseMealId(meal?.id);
          if (!parsed || parsed.date > today()) {
            if (atomic) throw new TypeError('Refeição inválida na importação.');
            result.invalid += 1;
          } else {
            const outcome = await serial(async () => {
              const current = index.get(meal.id);
              if (isMeta(current)) return 'skipped';
              try {
                const stamp = localStamp(current, now().toISOString(), meal.updatedAt);
                const meta = await writeMeal(meal.id, meal, meal, stamp);
                written.push({ key: meal.id, meta, previous: current });
                if (!atomic) emit('put', meta, stamp, 'local');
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
        for (const { meta } of written) emit('put', meta, meta.updatedAt, 'local');
        throw new MealRollbackError(error);
      } finally {
        if (result.added) {
          publish();
          persist();
        }
      }
      // Importação atômica: os avisos de mudança só saem em commit(), quando quem restaura confirma
      // que os outros passos também deram certo; antes disso, undo() desfaz tudo sem deixar rastro.
      // Sem atomic, os avisos já saíram e não há o que confirmar nem desfazer.
      let settled = !atomic;
      const commit = () => {
        if (settled) return;
        settled = true;
        for (const { meta } of written) emit('put', meta, meta.updatedAt, 'local');
      };
      const undo = async () => {
        if (settled) return false;
        settled = true;
        try {
          await rollback(written);
        } catch (error) {
          for (const { meta } of written) emit('put', meta, meta.updatedAt, 'local');
          throw new MealRollbackError(error);
        }
        publish();
        return true;
      };
      return { ...result, commit, undo };
    },
  };
}
