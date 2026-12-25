// Batimentos por dia: a média, a mínima e a máxima do que o relógio mediu, lidas do Samsung Health
// (pelo Health Connect) no app Android e guardadas no Firebase, para terem histórico e aparecerem
// também no site. É medida de relógio de pulso: o app só mostra os números, sem dizer se são bons ou
// ruins.
//
// Cada dia fica em /users/{userId}/heart/{AAAA-MM-DD}.json = { avg, min, max, updatedAt }, ao lado dos
// passos, com a mesma cópia local ('diet-heart'), fila de envio e regras de sincronização
// (day-store.js). A permissão é opcional e pedida junto com sono, exercício e peso.
//
// Tudo o que é lido (nuvem, cópia local, backup) passa por normalizeHeart: um dia fora de 30 a 230 bpm,
// ou sem mínima <= média <= máxima, é descartado.
import { sanitizeDailyHeart, sanitizeHeartDay } from '../native/plan.js';
import { addDays, isISODate, todayISO } from './dates.js';
import { createDayStore, planDaysImport } from './day-store.js';
import { dayNumber, fromDayNumber } from './weight.js';

export const HEART_KEY = 'diet-heart';
export const HEART_UNSENT_KEY = `${HEART_KEY}-unsent`;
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

const sameBeats = (a, b) => a.avg === b.avg && a.min === b.min && a.max === b.max;

// Store dos batimentos (day-store.js), com as mesmas opções do store dos passos.
export const createHeartStore = (options) =>
  createDayStore({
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

// Sincroniza os batimentos: a nuvem e, com a permissão (`allowed`), os últimos dias do Health Connect,
// dos quais só os que mudaram são gravados. `native` traz as funções de src/native/index.js.
//
// Sem permissão e sem nenhum dia guardado aqui, não faz nenhuma requisição: quem nunca usou os batimentos
// não paga por eles a cada abertura. Devolve { changed, error? }.
export async function syncHeart({ store, native, allowed = false, today = todayISO() }) {
  if (allowed || Object.keys(store.get()).length > 0) await store.load();
  if (!allowed) return { changed: [] };
  let readings;
  try {
    readings = await native.readDailyHeartRate(addDays(today, -(HEART_SYNC_DAYS - 1)), today);
  } catch (error) {
    return { changed: [], error }; // ex.: limite de consultas do Health Connect
  }
  return store.saveReadings(readings);
}

// Plano de importação dos batimentos de um backup (day-store.js).
export const planHeartImport = (incoming, current) => planDaysImport(normalizeHeart(incoming), current, sameBeats);

const inPeriod = (heart, from, to) =>
  Object.entries(heart ?? {})
    .filter(([date]) => (!from || date >= from) && date <= to)
    .sort(([a], [b]) => a.localeCompare(b));

// Resumo de um período (de `from` a `to`, inclusivos; from null = tudo), ou null sem nenhum dia com
// medida: { days, average, lowest, highest }. A média é a das médias diárias, para um dia com mais
// medidas não pesar mais; lowest e highest são o dia de menor e o de maior média ({ date, avg }).
export function summarizeHeart(heart, from, to) {
  const list = inPeriod(heart, from, to).map(([date, { avg }]) => ({ date, avg }));
  if (list.length === 0) return null;
  return {
    days: list.length,
    average: Math.round(list.reduce((sum, day) => sum + day.avg, 0) / list.length),
    lowest: list.reduce((best, day) => (day.avg < best.avg ? day : best)),
    highest: list.reduce((best, day) => (day.avg > best.avg ? day : best)),
  };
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
    const { avg = null, min = null, max = null } = byDay.get(day) ?? {};
    return { date: fromDayNumber(day), day, avg, min, max, alone: !byDay.has(day - 1) && !byDay.has(day + 1) };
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
