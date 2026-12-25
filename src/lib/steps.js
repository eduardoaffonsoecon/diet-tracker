// Passos diários: lidos do Samsung Health (pelo Health Connect) no app Android e guardados no
// Firebase, para aparecerem também no site.
//
// Cada dia fica em /users/{userId}/steps/{AAAA-MM-DD}.json = { count, source, updatedAt }, fora
// de /entries: os passos não dependem de haver registro no dia e nunca passam pela fila dos
// registros (lib/storage.js). Uma cópia fica no localStorage ('diet-steps').
//
// A cópia local, a fila de envio e as regras de sincronização são de day-store.js, dividido com os
// batimentos (heart.js).
//
// Tudo o que é lido (nuvem, cópia local, backup) passa por normalizeSteps: um valor com tipo
// errado é descartado em vez de derrubar a interface.
import { sanitizeDailySteps } from '../native/plan.js';
import { addDays, formatDayMonth, isISODate, toISODate, todayISO } from './dates.js';
import { createDayStore, planDaysImport, syncStart } from './day-store.js';

export const STEPS_KEY = 'diet-steps';
export const STEPS_UNSENT_KEY = `${STEPS_KEY}-unsent`;
export const STEPS_CHECKED_KEY = `${STEPS_KEY}-checked`; // última leitura do Health Connect (ISO)
export const STEPS_SOURCE = 'health-connect';
// Dias lidos do Health Connect a cada sincronização (hoje e os 29 anteriores).
export const STEPS_SYNC_DAYS = 30;
// Acima disso o valor é claramente um erro (mais de 200 km de caminhada num dia).
export const MAX_DAILY_STEPS = 300_000;

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Um dia de passos com tipos seguros, ou null. Aceita também só o número (formato mais simples).
export function normalizeStepDay(raw) {
  const value = typeof raw === 'number' || typeof raw === 'string' ? { count: raw } : raw;
  if (!isPlainObject(value)) return null;
  const count = typeof value.count === 'string' && value.count.trim() !== '' ? Number(value.count) : value.count;
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0 || count > MAX_DAILY_STEPS) return null;
  const day = { count: Math.round(count) };
  if (typeof value.source === 'string' && value.source) day.source = value.source;
  if (typeof value.updatedAt === 'string' && value.updatedAt) day.updatedAt = value.updatedAt;
  return day;
}

// { 'AAAA-MM-DD': { count, source?, updatedAt? } }, só com datas e contagens válidas.
export function normalizeSteps(raw) {
  const days = {};
  if (!isPlainObject(raw)) return days;
  for (const [date, value] of Object.entries(raw)) {
    const day = isISODate(date) ? normalizeStepDay(value) : null;
    if (day) days[date] = day;
  }
  return days;
}

// Passos guardados no aparelho, para o backup da tela de erro.
export function readCachedSteps(storage = globalThis.localStorage) {
  try {
    return normalizeSteps(JSON.parse(storage.getItem(STEPS_KEY)));
  } catch {
    return {};
  }
}

export const stepsOf = (steps, date) => steps?.[date]?.count ?? null;

// "8.240"
export const formatSteps = (count) => Math.round(count).toLocaleString('pt-BR');

const pad = (n) => String(n).padStart(2, '0');

// Hora da última atualização dos passos de um dia, no fuso local: "Atualizado às 15:02",
// "Atualizado ontem às 22:10" ou "Atualizado em 18/12 às 22:10". null se `iso` for inválido.
export function updatedLabel(iso, today = todayISO()) {
  const date = typeof iso === 'string' ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  const day = toISODate(date);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (day === today) return `Atualizado às ${time}`;
  if (day === addDays(today, -1)) return `Atualizado ontem às ${time}`;
  return `Atualizado em ${formatDayMonth(day)} às ${time}`;
}

// Store dos passos (day-store.js). `options`: db (o cliente do banco, dividido com os outros stores) ou
// baseUrl, userId, fetchImpl, timeoutMs e auth; storage e now, nos testes.
export const createStepsStore = (options) =>
  createDayStore({
    ...options,
    node: 'steps',
    key: STEPS_KEY,
    normalize: normalizeSteps,
    fromReadings: (readings) =>
      Object.fromEntries(
        Object.entries(sanitizeDailySteps(readings))
          .filter(([, count]) => count <= MAX_DAILY_STEPS)
          .map(([date, count]) => [date, { count, source: STEPS_SOURCE }]),
      ),
    // Um dia com 0 passos que ainda não existe não é gravado.
    unchanged: (day, current) => (current ? current.count === day.count : day.count === 0),
    // Celular novo: ele só conhece parte dos passos dos dias que o antigo já gravou.
    partial: (day, current) => day.count < current.count,
  });

// Lê os passos dos últimos dias no Health Connect (e dos dias em que o app ficou fechado: syncStart, em
// day-store.js) e grava os que mudaram. `native` traz as funções de src/native/index.js (injetadas, para
// os testes). Fora do app Android, ou sem permissão, não lê nada. Devolve { health, changed, synced?, error? }.
export async function syncHealthSteps({ store, native, today = todayISO(), days = STEPS_SYNC_DAYS }) {
  if (!native.isNativeApp()) return { health: 'unavailable', changed: [] };
  const health = await native.getHealthStatus();
  if (health !== 'granted') return { health, changed: [] };
  let readings;
  try {
    readings = await native.readDailySteps(syncStart(store.checkedAt(), today, days), today);
  } catch (error) {
    return { health, changed: [], error }; // ex.: limite de consultas do Health Connect
  }
  return { health, ...(await store.saveReadings(readings)) };
}

// Plano de importação dos passos de um backup (day-store.js).
export const planStepsImport = (incoming, current) =>
  planDaysImport(normalizeSteps(incoming), current, (day, existing) => day.count === existing.count);

// Resumo dos passos de um período (de `from` a `to`, inclusivos): dias com dado, média por dia
// com dado e dias com a meta batida.
export function summarizeSteps(steps, from, to, goal) {
  const counts = Object.entries(steps)
    .filter(([date]) => (!from || date >= from) && date <= to)
    .map(([, day]) => day.count);
  const total = counts.reduce((sum, count) => sum + count, 0);
  return {
    days: counts.length,
    average: counts.length ? Math.round(total / counts.length) : 0,
    atGoal: goal > 0 ? counts.filter((count) => count >= goal).length : 0,
    best: counts.length ? Math.max(...counts) : 0,
  };
}

// Um ponto por dia, do primeiro ao último dia com passos dentro do período, para o gráfico.
// Dias sem dado entram com steps null (recorded: false), para o eixo não pular datas.
export function stepsChartData(steps, from, to, goal) {
  const dates = Object.keys(steps)
    .filter((date) => (!from || date >= from) && date <= to)
    .sort();
  if (dates.length === 0) return [];
  const data = [];
  for (let date = dates[0]; date <= dates.at(-1); date = addDays(date, 1)) {
    const count = stepsOf(steps, date);
    data.push({ date, recorded: count !== null, steps: count, reached: count !== null && goal > 0 && count >= goal });
  }
  return data;
}
