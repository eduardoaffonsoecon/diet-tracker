// Sono medido pelo relógio: os minutos, a hora de dormir e a de acordar e as fases de cada noite, lidos do Samsung
// Health (pelo Health Connect) no app Android e guardados no Firebase, para terem histórico e aparecerem também
// no site. É separado do sono do registro (sleepCategory, a faixa que a pessoa confirma no Registrar).
//
// Cada noite fica em /users/{userId}/sleep/{AAAA-MM-DD}.json, na data em que a pessoa acordou:
//   { minutes, from, to, deep, rem, light, awake, updatedAt }
// com a cópia local ('diet-sleep'), a fila de envio e as regras de sincronização de day-store.js. As fases, em
// minutos, faltam quando o relógio não as registrou. Tudo o que é lido passa por normalizeSleepNight.
import { sanitizeSleepNight, sanitizeSleepNights } from '../native/plan.js';
import { isISODate, todayISO } from './dates.js';
import { createDayStore, planDaysImport, syncStart } from './day-store.js';
import { SLEEP_SHORT_MINUTES } from './health.js';
import { hoursOf, minutesOf } from './heart-day.js';
import { inPeriod } from './heart.js';

export const SLEEP_KEY = 'diet-sleep';
// Noites lidas do Health Connect a cada sincronização, como os passos e os batimentos.
export const SLEEP_SYNC_DAYS = 30;

const FIELDS = ['minutes', 'from', 'to', 'deep', 'rem', 'light', 'awake'];
const sameNight = (a, b) => FIELDS.every((key) => a[key] === b[key]);

// Uma noite com tipos seguros, ou null.
export function normalizeSleepNight(raw) {
  const night = sanitizeSleepNight(raw);
  if (night && typeof raw.updatedAt === 'string' && raw.updatedAt) night.updatedAt = raw.updatedAt;
  return night;
}

// { 'AAAA-MM-DD': noite }, só com datas e noites válidas.
export function normalizeSleep(raw) {
  const nights = {};
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return nights;
  for (const [date, value] of Object.entries(raw)) {
    const night = isISODate(date) ? normalizeSleepNight(value) : null;
    if (night) nights[date] = night;
  }
  return nights;
}

// Noites guardadas no aparelho, para o backup da tela de erro.
export function readCachedSleep(storage = globalThis.localStorage) {
  try {
    return normalizeSleep(JSON.parse(storage.getItem(SLEEP_KEY)));
  } catch {
    return {};
  }
}

// Store do sono (day-store.js), com as mesmas opções do store dos passos.
export const createSleepStore = (options) =>
  createDayStore({
    ...options,
    node: 'sleep',
    key: SLEEP_KEY,
    normalize: normalizeSleep,
    fromReadings: sanitizeSleepNights,
    unchanged: (night, current) => Boolean(current) && sameNight(night, current),
    // Celular novo: ele pode conhecer só uma parte do sono que o antigo já gravou.
    partial: (night, current) => night.minutes < current.minutes,
  });

// Sincroniza as noites: a nuvem e, com a permissão (`allowed`), as últimas do Health Connect (e as dos dias em
// que o app ficou fechado). Sem permissão e sem nenhuma noite guardada aqui, não faz nenhuma requisição.
// Devolve { changed, error? }.
export async function syncSleep({ store, native, allowed = false, today = todayISO() }) {
  if (allowed || Object.keys(store.get()).length > 0) await store.load();
  if (!allowed) return { changed: [] };
  let readings;
  try {
    readings = await native.readSleepNights(syncStart(store.checkedAt(), today, SLEEP_SYNC_DAYS), today);
  } catch (error) {
    return { changed: [], error }; // ex.: limite de consultas do Health Connect
  }
  return store.saveReadings(readings);
}

// Plano de importação do sono de um backup (day-store.js).
export const planSleepImport = (incoming, current) => planDaysImport(normalizeSleep(incoming), current, sameNight);

// ---- Números ------------------------------------------------------------------------------------

const DAY = 24 * 60;
const NOON = 12 * 60;
const mean = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
const pad = (n) => String(n).padStart(2, '0');
const clock = (minutes) => {
  const whole = ((Math.round(minutes) % DAY) + DAY) % DAY;
  return `${pad(Math.floor(whole / 60))}:${pad(whole % 60)}`;
};
// Minutos desde o meio-dia: 23:50 e 00:10 ficam lado a lado, e a média das duas é meia-noite, não meio-dia.
const sinceNoon = (time) => (minutesOf(time) + DAY - NOON) % DAY;
const averageClock = (times) => clock(mean(times.map(sinceNoon)) + NOON);

// O sono de um período (de `from` a `to`, inclusivos; from null = tudo), ou null sem nenhuma noite:
// { nights, average, bed, wake, drift, short, last }. average em minutos; bed e wake, as horas médias de dormir e
// de acordar; drift, quanto a hora de dormir costuma variar, em minutos (null com menos de 3 noites); short, as
// noites com menos de 6 h; last, a noite mais recente ({ date, ...noite }).
export function summarizeSleep(sleep, from, to) {
  const period = inPeriod(sleep, from, to);
  if (period.length === 0) return null;
  const nights = period.map(([, night]) => night);
  const beds = nights.map((night) => sinceNoon(night.from));
  const usual = mean(beds);
  const [date, last] = period.at(-1);
  return {
    nights: nights.length,
    average: Math.round(mean(nights.map(({ minutes }) => minutes))),
    bed: averageClock(nights.map((night) => night.from)),
    wake: averageClock(nights.map((night) => night.to)),
    drift: nights.length < 3 ? null : Math.round(mean(beds.map((bed) => Math.abs(bed - usual)))),
    short: nights.filter(({ minutes }) => minutes < SLEEP_SHORT_MINUTES).length,
    last: { date, ...last },
  };
}

// As fases de uma noite para a barra: [{ key, label, minutes }], ou [] sem as fases.
const STAGES = [
  { key: 'deep', label: 'Profundo' },
  { key: 'rem', label: 'REM' },
  { key: 'light', label: 'Leve' },
];
export const sleepStages = (night) =>
  STAGES.flatMap(({ key, label }) => (night?.[key] ? [{ key, label, minutes: night[key] }] : []));

// A média dos batimentos durante o sono de uma noite: a das horas inteiras do dia dentro dele (lib/heart.js
// guarda as 24 horas de cada dia; o pedaço antes da meia-noite fica no dia anterior). null sem pelo menos duas.
export function heartAsleep(night, heartDay) {
  const hours = hoursOf(heartDay);
  if (!night || !hours) return null;
  const [start, end] = [minutesOf(night.from), minutesOf(night.to)];
  const first = start < end ? Math.ceil(start / 60) : 0;
  const values = hours.slice(first, Math.floor(end / 60)).filter(Boolean);
  return values.length < 2 ? null : Math.round(mean(values.map(({ avg }) => avg)));
}

// O coração e o sono no período: { asleep, shortDiff }. asleep é a média dos batimentos dormindo; shortDiff,
// quantos bpm a média do dia fica acima (ou abaixo) depois de uma noite com menos de 6 h, comparada às outras.
// Cada um é null sem noites suficientes (3 para asleep; 3 de cada lado para shortDiff).
const MIN_NIGHTS = 3;
export function sleepAndHeart(sleep, heart, from, to) {
  const period = inPeriod(sleep, from, to).filter(([date]) => heart[date]);
  const asleep = period.map(([date, night]) => heartAsleep(night, heart[date])).filter(Boolean);
  const averages = (short) =>
    period.filter(([, { minutes }]) => minutes < SLEEP_SHORT_MINUTES === short).map(([date]) => heart[date].avg);
  const [after, others] = [averages(true), averages(false)];
  return {
    asleep: asleep.length < MIN_NIGHTS ? null : Math.round(mean(asleep)),
    shortDiff: Math.min(after.length, others.length) < MIN_NIGHTS ? null : Math.round(mean(after) - mean(others)),
  };
}
