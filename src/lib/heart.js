// Batimentos por dia: a média, a mínima, a máxima e a hora do pico do que o relógio mediu, lidas do Samsung Health
// (pelo Health Connect) no app Android e guardadas no Firebase, para terem histórico e aparecerem
// também no site. É medida de relógio de pulso: o app só mostra os números, sem dizer se são bons ou
// ruins.
//
// Cada dia fica em /users/{userId}/heart/{AAAA-MM-DD}.json, para sempre, ao lado dos passos:
//   { avg, min, max, maxAt, hours, workouts, updatedAt }
// maxAt é a hora 'HH:MM' do pico; hours, as 24 horas em texto ("média/mínima/máxima" de cada uma); workouts,
// os exercícios do dia com a média e o pico no horário de cada um (formatos em native/plan.js). Os três faltam
// nos dias em que não se sabe. A cópia local ('diet-heart'), a fila de envio e as regras de sincronização são
// as de day-store.js. A permissão é opcional e pedida junto com sono, exercício e peso. O que se tira das
// horas e dos exercícios para a tela está em heart-day.js.
//
// Tudo o que é lido (nuvem, cópia local, backup) passa por normalizeHeart: um dia fora de 30 a 230 bpm,
// ou sem mínima <= média <= máxima, é descartado.
import { sanitizeDailyHeart, sanitizeHeartDay } from '../native/plan.js';
import { addDays, isISODate, toISODate, todayISO } from './dates.js';
import { createDayStore, planDaysImport, syncStart } from './day-store.js';
import { dayNumber, fromDayNumber } from './weight.js';

export const HEART_KEY = 'diet-heart';
export const HEART_UNSENT_KEY = `${HEART_KEY}-unsent`;
export const HEART_OWED_KEY = `${HEART_KEY}-owed`; // dias cujo detalhe falta ler no Health Connect
// Dias lidos do Health Connect a cada sincronização (hoje e os 29 anteriores), como os passos.
export const HEART_SYNC_DAYS = 30;

// Um dia de batimentos com tipos seguros, ou null.
export function normalizeHeartDay(raw) {
  const day = sanitizeHeartDay(raw);
  if (day && typeof raw.updatedAt === 'string' && raw.updatedAt) day.updatedAt = raw.updatedAt;
  return day;
}

// { 'AAAA-MM-DD': { avg, min, max, updatedAt? } }, só com datas e batimentos válidos.
export function normalizeHeart(raw) {
  const days = {};
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return days;
  for (const [date, value] of Object.entries(raw)) {
    const day = isISODate(date) ? normalizeHeartDay(value) : null;
    if (day) days[date] = day;
  }
  return days;
}

// Batimentos guardados no aparelho, para o backup da tela de erro.
export function readCachedHeart(storage = globalThis.localStorage) {
  try {
    return normalizeHeart(JSON.parse(storage.getItem(HEART_KEY)));
  } catch {
    return {};
  }
}

const sameNumbers = (a, b) => a.avg === b.avg && a.min === b.min && a.max === b.max;
// O que nem todo dia tem: a hora do pico, as 24 horas e os exercícios.
const DETAILS = ['maxAt', 'hours', 'workouts'];
const sameDetail = (a, b) => (key) => JSON.stringify(a[key]) === JSON.stringify(b[key]);
const sameBeats = (a, b) => sameNumbers(a, b) && DETAILS.every(sameDetail(a, b));

// Store dos batimentos (day-store.js), com as mesmas opções do store dos passos, e os dias que ainda devem o
// detalhe (withDetails).
export function createHeartStore(options) {
  const { storage = globalThis.localStorage } = options;
  const store = createDayStore({
    ...options,
    node: 'heart',
    key: HEART_KEY,
    normalize: normalizeHeart,
    fromReadings: sanitizeDailyHeart,
    unchanged: (day, current) => Boolean(current) && sameBeats(day, current),
    // Celular novo: a leitura completa de um dia sempre abrange a mínima e a máxima já gravadas; se não
    // abrange, este celular só conhece uma parte das medidas daquele dia.
    partial: (day, current) => day.min > current.min || day.max < current.max,
  });
  return {
    ...store,
    pendingDetails: () => {
      try {
        const dates = JSON.parse(storage.getItem(HEART_OWED_KEY));
        return Array.isArray(dates) ? dates.filter(isISODate) : [];
      } catch {
        return [];
      }
    },
    setPendingDetails: (dates) => {
      try {
        if (dates.length) storage.setItem(HEART_OWED_KEY, JSON.stringify(dates));
        else storage.removeItem(HEART_OWED_KEY);
      } catch {
        // Armazenamento cheio ou bloqueado: hoje e ontem são lidos de novo de qualquer jeito.
      }
    },
  };
}

// Dias (com os números de cada um) para os quais o Health Connect já disse não ter o detalhe, por store: não
// se pergunta de novo a cada volta ao app.
const noDetails = new WeakMap();
// Dias com o detalhe lido a cada sincronização: a resposta lê todas as medidas do dia. O que passar disso (a
// primeira vez, com o mês inteiro) fica para as próximas, do mais novo para o mais antigo.
export const HEART_DETAIL_DAYS = 10;

// Junta às leituras o detalhe de cada dia (hora do pico, as 24 horas e os exercícios): o que já se sabe e o que
// o Health Connect disser. São perguntados os dias que ainda podiam mudar na última leitura (`checkedAt`, lido
// antes desta), os que mudaram de números, os que não têm o detalhe e os que ficaram devendo de outra vez: a
// lista deles fica no aparelho, para uma leitura que falhou não deixar um dia pela metade.
async function withDetails(readings, { store, native, today, checkedAt }) {
  const known = store.get();
  const skip = noDetails.get(store) ?? new Set();
  noDetails.set(store, skip);
  const days = sanitizeDailyHeart(readings);
  const mark = (date) => `${date}|${days[date].avg}|${days[date].min}|${days[date].max}`;
  const lastRead = checkedAt ? toISODate(new Date(checkedAt)) : today;
  const open = addDays(lastRead < today ? lastRead : today, -1); // daqui em diante, o dia ainda podia mudar
  const owed = new Set(store.pendingDetails());
  const wanted = [];
  for (const date of Object.keys(days).sort().reverse()) {
    const day = days[date];
    const saved = known[date];
    if (saved?.maxAt && saved.max === day.max) day.maxAt = saved.maxAt;
    // Até a resposta chegar, vale o detalhe que já se tinha.
    if (saved?.hours) day.hours = saved.hours;
    if (saved?.workouts) day.workouts = saved.workouts;
    const changed = !saved || !sameNumbers(day, saved);
    const missing = !day.hours && !skip.has(mark(date));
    if (date >= open || owed.has(date) || (changed && !skip.has(mark(date))) || missing) wanted.push(date);
  }
  const asked = wanted.slice(0, HEART_DETAIL_DAYS);
  let owing = wanted;
  try {
    const details = asked.length ? await native.readHeartDetails(asked) : {};
    for (const date of asked) {
      if (!details[date]?.hours) skip.add(mark(date));
      Object.assign(days[date], details[date]);
      if (days[date].workouts?.length === 0) delete days[date].workouts;
    }
    owing = wanted.slice(asked.length);
  } catch {
    // Sem o detalhe agora (ex.: limite de consultas): os números valem, e a próxima leitura pergunta de novo.
  }
  store.setPendingDetails(owing);
  return days;
}

// Sincroniza os batimentos: a nuvem e, com a permissão (`allowed`), os últimos dias do Health Connect (e os
// dias em que o app ficou fechado), dos quais só os que mudaram são gravados. `native` traz as funções de
// src/native/index.js.
//
// Sem permissão e sem nenhum dia guardado aqui, não faz nenhuma requisição: quem nunca usou os batimentos
// não paga por eles a cada abertura. Devolve { changed, error? }.
export async function syncHeart({ store, native, allowed = false, today = todayISO() }) {
  if (allowed || Object.keys(store.get()).length > 0) await store.load();
  if (!allowed) return { changed: [] };
  const checkedAt = store.checkedAt();
  let readings;
  try {
    readings = await native.readDailyHeartRate(syncStart(checkedAt, today, HEART_SYNC_DAYS), today);
  } catch (error) {
    return { changed: [], error }; // ex.: limite de consultas do Health Connect
  }
  return store.saveReadings(await withDetails(readings, { store, native, today, checkedAt }));
}

// Plano de importação dos batimentos de um backup (day-store.js). Um backup de antes da hora do pico, ou das
// 24 horas, não apaga o que já se sabe: só conta como diferença o que ele traz.
export const planHeartImport = (incoming, current) =>
  planDaysImport(
    normalizeHeart(incoming),
    current,
    (day, existing) => sameNumbers(day, existing) && DETAILS.filter((key) => day[key]).every(sameDetail(day, existing)),
  );

// Os dias de `from` a `to` (inclusivos; from null = tudo), em ordem: [[data, dia]].
export const inPeriod = (heart, from, to) =>
  Object.entries(heart ?? {})
    .filter(([date]) => (!from || date >= from) && date <= to)
    .sort(([a], [b]) => a.localeCompare(b));

// Resumo de um período (de `from` a `to`, inclusivos; from null = tudo), ou null sem nenhum dia com
// medida: { days, average, lowest, highest, peak }. A média é a das médias diárias, para um dia com mais
// medidas não pesar mais; lowest e highest são o dia de menor e o de maior média ({ date, avg }) e peak, a
// maior medida do período ({ date, max, at }; at é a hora 'HH:MM' ou null).
export function summarizeHeart(heart, from, to) {
  const period = inPeriod(heart, from, to);
  const list = period.map(([date, { avg }]) => ({ date, avg }));
  if (list.length === 0) return null;
  const [peakDate, peakDay] = period.reduce((best, day) => (day[1].max > best[1].max ? day : best));
  return {
    days: list.length,
    average: Math.round(list.reduce((sum, day) => sum + day.avg, 0) / list.length),
    lowest: list.reduce((best, day) => (day.avg < best.avg ? day : best)),
    highest: list.reduce((best, day) => (day.avg > best.avg ? day : best)),
    peak: { date: peakDate, max: peakDay.max, at: peakDay.maxAt ?? null },
  };
}

// Partes do dia, pela hora em que começam.
const DAY_PARTS = [
  { from: 18, label: 'à noite' },
  { from: 12, label: 'à tarde' },
  { from: 5, label: 'de manhã' },
  { from: 0, label: 'de madrugada' },
];
const MIN_PATTERN_DAYS = 5;

// A parte do dia em que o pico mais acontece: { label, count, days }, ou null com menos de 5 dias com a
// hora conhecida ou quando nenhuma parte reúne mais da metade deles.
export function peakPattern(heart, from, to) {
  const times = inPeriod(heart, from, to).flatMap(([, { maxAt }]) => (maxAt ? [Number(maxAt.slice(0, 2))] : []));
  if (times.length < MIN_PATTERN_DAYS) return null;
  const counts = new Map();
  for (const hour of times) {
    const { label } = DAY_PARTS.find((part) => hour >= part.from);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const [label, count] = [...counts].reduce((best, part) => (part[1] > best[1] ? part : best));
  return count * 2 > times.length ? { label, count, days: times.length } : null;
}

// Um ponto por dia, do primeiro ao último dia com medida no período, para o gráfico. Um dia sem medida
// entra com avg null (a linha se interrompe); `alone` marca o dia sem vizinho, que só um ponto mostra.
export function heartChartData(heart, from, to) {
  const list = inPeriod(heart, from, to);
  if (list.length === 0) return [];
  const byDay = new Map(list.map(([date, day]) => [dayNumber(date), day]));
  const [first, last] = [dayNumber(list[0][0]), dayNumber(list.at(-1)[0])];
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const day = first + i;
    const { avg = null, min = null, max = null, maxAt = null } = byDay.get(day) ?? {};
    return { date: fromDayNumber(day), day, avg, min, max, maxAt, alone: !byDay.has(day - 1) && !byDay.has(day + 1) };
  });
}

// Eixo Y em bpm, de 5 em 5 (ou mais, para no máximo 5 intervalos).
export function heartAxis(points) {
  const values = points.filter((point) => point.avg !== null).map((point) => point.avg);
  const [low, high] = [Math.min(...values) - 1, Math.max(...values) + 1];
  const step = [5, 10, 20].find((s) => Math.ceil(high / s) - Math.floor(low / s) <= 5) ?? 50;
  const [from, to] = [Math.floor(low / step) * step, Math.ceil(high / step) * step];
  return { domain: [from, to], ticks: Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step) };
}
