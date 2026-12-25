// Registro privado: os dias que a pessoa marca num registro só dela. Fica só neste aparelho; o
// arquivo de backup leva junto (lib/private-backup.js).
// O app não sabe o que está sendo marcado: guarda as datas, e o nome e o ícone que a pessoa
// escolhe ficam nas preferências do aparelho (lib/private-prefs.js).
//
// Regra de privacidade: nada daqui entra nos registros, nos ajustes nem nos passos, e nenhum
// módulo que fala com a rede (storage.js, settings.js, steps.js, http.js) ou que monta o que é
// compartilhado (report-summary.js, share-card.js, share.js, csv.js, nutrition-report.js) pode
// importar este arquivo; private-privacy.test.js confere isso. Este módulo não faz requisições.
//
// No localStorage, numa chave só, um registro por data, com a hora da última mudança:
//   { "v": 2, "days": { "2026-01-03": { "on": true, "at": "2026-01-03T22:10:00.000Z" } } }
// - Datas locais AAAA-MM-DD (como em dates.js). `on: false` é um dia desmarcado: o registro fica
//   (e não some) para que outro aparelho possa saber que o dia foi desmarcado.
// - Dois aparelhos se juntam com mergeRecords: por data, vale o registro com o `at` mais novo.
// - O formato antigo (uma lista de datas, ou { v: 1, days: [...] }) é lido como `on: true` com
//   uma hora fixa e antiga (LEGACY_AT), então qualquer mudança feita depois ganha dele.
// - Na leitura, o que não for uma data que existe no calendário, ou um registro bem formado, é
//   ignorado.
//
// As contas (por ano, mês, dia da semana, sequências, intervalos) usam só os dias com `on: true`
// e ficam em private-stats.js.
import { LEGACY_AT, cleanTimestamp, createDeviceStore, stampAfter } from './device-store.js';
import { isISODate, todayISO } from './dates.js';
import { countInYear, lastOf, monthCounts, yearsOf } from './private-stats.js';

export const PRIVATE_LOG_KEY = 'diet-private-log';
const FORMAT_VERSION = 2;

export { LEGACY_AT, cleanTimestamp };

const EMPTY_DATES = Object.freeze([]);
const EMPTY_RECORDS = Object.freeze({});

// Só datas válidas, sem repetição, em ordem crescente. Qualquer outra coisa é descartada.
export function cleanDates(value) {
  if (!Array.isArray(value)) return EMPTY_DATES;
  const dates = [...new Set(value.filter(isISODate))].sort();
  return dates.length ? Object.freeze(dates) : EMPTY_DATES;
}

const freezeRecords = (entries) => {
  if (entries.length === 0) return EMPTY_RECORDS;
  entries.sort(([a], [b]) => (a < b ? -1 : 1));
  return Object.freeze(Object.fromEntries(entries));
};

// Registros válidos, por data: { "2026-01-03": { on, at } }. Aceita também o formato antigo, uma
// lista de datas, lida como dias marcados em LEGACY_AT. O que não serve é ignorado.
export function cleanRecords(value) {
  if (Array.isArray(value)) {
    return freezeRecords(cleanDates(value).map((date) => [date, Object.freeze({ on: true, at: LEGACY_AT })]));
  }
  if (value === null || typeof value !== 'object') return EMPTY_RECORDS;
  const entries = [];
  for (const [date, record] of Object.entries(value)) {
    if (!isISODate(date) || record === null || typeof record !== 'object' || typeof record.on !== 'boolean') continue;
    const at = cleanTimestamp(record.at);
    if (at) entries.push([date, Object.freeze({ on: record.on, at })]);
  }
  return freezeRecords(entries);
}

// Junta os registros de dois aparelhos: por data, fica o que tem o `at` mais novo; no empate, o
// local. `incoming` pode vir com lixo ou no formato antigo (cleanRecords cuida disso).
// Devolve o próprio `local` quando nada muda.
export function mergeRecords(local, incoming) {
  const merged = { ...local };
  let changed = false;
  for (const [date, record] of Object.entries(cleanRecords(incoming))) {
    const mine = merged[date];
    if (mine && mine.at >= record.at) continue;
    merged[date] = record;
    changed = true;
  }
  return changed ? freezeRecords(Object.entries(merged)) : local;
}

// O que mudou de `before` para `after`, em ordem de data: [{ date, on, at }].
// Um dia marcado que sumiu de vez (o armazenamento foi limpo em outra aba) aparece como desmarcado,
// com a hora que tinha.
export function changedRecords(before, after) {
  const changes = [];
  for (const [date, record] of Object.entries(after)) {
    const old = before[date];
    if (!old || old.on !== record.on || old.at !== record.at) changes.push({ date, ...record });
  }
  for (const [date, old] of Object.entries(before)) {
    if (old.on && !(date in after)) changes.push({ date, on: false, at: old.at });
  }
  return changes.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// Os dias marcados (on: true), em ordem.
export function markedDates(records) {
  const dates = Object.keys(records).filter((date) => records[date].on);
  return dates.length ? Object.freeze(dates) : EMPTY_DATES;
}

// Texto guardado → registros. Aceita o formato atual, o antigo ({ v: 1, days: [...] }) e uma
// lista simples de datas.
export function parseStored(raw) {
  if (typeof raw !== 'string' || !raw) return EMPTY_RECORDS;
  try {
    const data = JSON.parse(raw);
    return cleanRecords(Array.isArray(data) ? data : data?.days);
  } catch {
    return EMPTY_RECORDS;
  }
}

const serialize = (records) =>
  Object.keys(records).length ? JSON.stringify({ v: FORMAT_VERSION, days: records }) : null;

// `storage` e `events` são injetados nos testes (no app, o localStorage e a janela), assim como
// `now`, que devolve a hora atual em ISO.
export function createPrivateLog({ now = () => new Date().toISOString(), ...options } = {}) {
  const store = createDeviceStore({ key: PRIVATE_LOG_KEY, parse: parseStored, serialize, ...options });
  const listeners = new Set();
  let known = EMPTY_RECORDS; // os registros como estavam no último aviso
  let origin = 'storage'; // de onde vem a mudança em curso
  let stopWatching = null;
  let listed = { records: null, dates: EMPTY_DATES };

  // Lista ordenada e congelada dos dias marcados; a mesma referência enquanto nada mudar.
  const list = () => {
    const records = store.get();
    if (listed.records !== records) listed = { records, dates: markedDates(records) };
    return listed.dates;
  };

  // Avisa, registro por registro, o que mudou desde o último aviso.
  const announce = () => {
    const next = store.get();
    const changes = changedRecords(known, next);
    known = next;
    const from = origin;
    for (const change of changes) {
      for (const listener of [...listeners]) listener({ ...change, origin: from });
    }
  };

  // Antes de gravar: parte do que está guardado agora (outra aba pode ter gravado sem que o evento
  // "storage" tenha chegado) e avisa essas mudanças como vindas de fora.
  const current = () => {
    const records = store.refresh();
    if (listeners.size > 0 && records !== known) announce();
    return records;
  };

  const commit = (records, from) => {
    origin = from;
    try {
      store.set(records); // o store avisa `announce`, que distribui as mudanças
    } finally {
      origin = 'storage';
    }
  };

  return {
    list,
    // Todos os registros, inclusive os dias desmarcados: { data: { on, at } }. Congelado.
    records: store.get,
    has: (date) => store.get()[date]?.on === true,

    // Marca ou desmarca um dia e devolve como ele ficou.
    // `options` (ou só a data de hoje, como texto):
    // - today: um dia depois de hoje nunca é marcado por aqui;
    // - origin: 'local' (padrão) ou 'remote', para uma mudança que chega de outro aparelho. A
    //   remota precisa trazer o `at` de lá, só vale se ele for mais novo que o do registro daqui
    //   (mergeRecords) e é avisada com origin 'remote', para quem sincroniza não a mandar de volta;
    // - at: a hora da mudança (ISO), usada só nas remotas; nas locais vale a hora de agora.
    set(date, on, options = {}) {
      const {
        today = todayISO(),
        origin: from = 'local',
        at,
      } = typeof options === 'string' ? { today: options } : options;
      if (!isISODate(date)) return false;
      const records = current();
      const mine = records[date];
      const marked = mine?.on === true;
      const want = Boolean(on);

      if (from === 'remote') {
        const merged = mergeRecords(records, { [date]: { on: want, at } });
        if (merged !== records) commit(merged, 'remote');
        return merged[date]?.on === true;
      }
      if (want && date > today) return marked;
      if (want === marked) return marked;
      commit(
        freezeRecords(
          Object.entries({ ...records, [date]: Object.freeze({ on: want, at: stampAfter(mine?.at, now()) }) }),
        ),
        from,
      );
      return want;
    },

    count: (year) => countInYear(list(), year),
    months: (year) => monthCounts(list(), year),
    years: () => yearsOf(list()),
    last: () => lastOf(list()),

    // Cópia para o arquivo de backup (e, no futuro, para a sincronização): { days: { data: { on, at } } },
    // com os dias desmarcados; null se não há registro nenhum.
    exportData() {
      const records = store.get();
      return Object.keys(records).length ? { days: { ...records } } : null;
    },

    // Junta registros vindos de fora (os de exportData, um mapa { data: { on, at } } ou, no formato
    // antigo, uma lista de datas) com os deste aparelho, por mergeRecords. Nenhum registro é
    // apagado: um dia só é desmarcado se o que chega tiver uma desmarcação mais nova.
    // Devolve { added, removed }: quantos dias passaram a marcados e a desmarcados.
    importData(data, { origin: from = 'import' } = {}) {
      const wrapped = data !== null && typeof data === 'object' && !Array.isArray(data) && 'days' in data;
      const incoming = cleanRecords(wrapped ? data.days : data);
      const records = current();
      const merged = mergeRecords(records, incoming);
      const changes = changedRecords(records, merged);
      if (merged !== records) commit(merged, from);
      return {
        added: changes.filter((c) => c.on && records[c.date]?.on !== true).length,
        removed: changes.filter((c) => !c.on && records[c.date]?.on === true).length,
      };
    },

    // Avisa cada mudança, com { date, on, at, origin }. origin diz de onde ela veio:
    // 'local' (um toque nesta aba), 'import' (um backup importado), 'storage' (outra aba deste
    // aparelho) ou 'remote' (aplicada por quem sincroniza, com set ou importData).
    // Quem sincroniza envia adiante tudo, menos o que tem origin 'remote'. Reenviar uma mudança
    // não faz mal: do outro lado, mergeRecords ignora o que não for mais novo.
    // Devolve a função que cancela.
    subscribe(listener) {
      if (listeners.size === 0) {
        known = store.get();
        stopWatching = store.subscribe(announce);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && stopWatching) {
          stopWatching();
          stopWatching = null;
        }
      };
    },
    // false quando a última gravação ficou só na memória (armazenamento bloqueado ou cheio).
    persistent: store.persistent,
  };
}

// O registro deste aparelho.
export const privateLog = createPrivateLog();
