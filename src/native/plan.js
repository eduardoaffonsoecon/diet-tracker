// Validação dos dados trocados com o app Android (src/native/index.js). Funções puras, testadas sem Capacitor.
import { isISODate, toISODate } from '../lib/dates.js';

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/**
 * Dia local no formato AAAA-MM-DD a partir de um Date ou de uma string que começa por AAAA-MM-DD (um ISO
 * completo também serve: só a parte da data é usada). Devolve null se não for uma data válida.
 */
export function toLocalDay(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : toISODate(value);
  if (typeof value !== 'string') return null;
  const day = value.trim().slice(0, 10);
  return isISODate(day) ? day : null;
}

/** Período de datas (inclusivo) em AAAA-MM-DD, ou null se alguma data for inválida ou o início vier depois do fim. */
export function toDateRange(start, end) {
  const from = toLocalDay(start);
  const to = toLocalDay(end);
  if (!from || !to || from > to) return null;
  return { start: from, end: to };
}

/** Só as entradas { 'AAAA-MM-DD': passos } com data válida e contagem inteira não negativa. */
export function sanitizeDailySteps(days) {
  const result = {};
  if (!days || typeof days !== 'object') return result;
  for (const [date, count] of Object.entries(days)) {
    const steps = Number(count);
    if (isISODate(date) && Number.isFinite(steps) && steps >= 0) result[date] = Math.round(steps);
  }
  return result;
}

/** Faixa aceita para os batimentos, em batimentos por minuto (a mesma de health/HealthHeart.kt). */
export const HEART_MIN = 30;
export const HEART_MAX = 230;

/**
 * Batimentos de um dia ({ avg, min, max }, em bpm inteiros, e maxAt, a hora 'HH:MM' do pico, quando se sabe),
 * ou null fora da faixa ou sem min <= avg <= max.
 */
export function sanitizeHeartDay(day) {
  const values = [day?.avg, day?.min, day?.max];
  if (!values.every((value) => typeof value === 'number' && Number.isFinite(value))) return null;
  const [avg, min, max] = values.map(Math.round);
  if (min < HEART_MIN || min > avg || avg > max || max > HEART_MAX) return null;
  const maxAt = normalizeTime(day.maxAt);
  return { avg, min, max, ...(maxAt && { maxAt }) };
}

/** Só as entradas { 'AAAA-MM-DD': { avg, min, max } } com data e batimentos válidos. */
export function sanitizeDailyHeart(days) {
  const result = {};
  if (!days || typeof days !== 'object') return result;
  for (const [date, value] of Object.entries(days)) {
    const day = isISODate(date) ? sanitizeHeartDay(value) : null;
    if (day) result[date] = day;
  }
  return result;
}

/** Hora do pico por dia ({ 'AAAA-MM-DD': 'HH:MM' }), só com datas e horários válidos. */
export function sanitizeHeartPeaks(peaks) {
  const result = {};
  for (const [date, value] of Object.entries(peaks && typeof peaks === 'object' ? peaks : {})) {
    const time = isISODate(date) ? normalizeTime(value) : null;
    if (time) result[date] = time;
  }
  return result;
}

/** Horário 'HH:MM' normalizado (aceita '7:05'), ou null. */
export function normalizeTime(value) {
  const match = typeof value === 'string' ? TIME.exec(value.trim()) : null;
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : null;
}

/**
 * Plano de caminhada limpo, no formato que o app Android espera:
 * { enabled, days (0 = domingo … 6 = sábado, sem repetição e em ordem), time 'HH:MM', onlyIfBelowGoal, stepGoal }.
 * Lança TypeError se o plano estiver ativo (com dias) e o horário for inválido.
 */
export function normalizePlan(plan = {}) {
  const days = Array.isArray(plan?.days)
    ? [...new Set(plan.days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort((a, b) => a - b)
    : [];
  const enabled = Boolean(plan?.enabled);
  const time = normalizeTime(plan?.time);
  if (enabled && days.length > 0 && !time) throw new TypeError(`Horário inválido para o lembrete: ${plan?.time}`);
  const goal = Number(plan?.stepGoal);
  return {
    enabled,
    days,
    time: time ?? '18:00',
    onlyIfBelowGoal: Boolean(plan?.onlyIfBelowGoal),
    stepGoal: Number.isFinite(goal) && goal > 0 ? Math.round(goal) : 0,
  };
}

/**
 * Lembrete de registro no formato que o app Android espera: { enabled, time 'HH:MM', weighInDay, photosFrom }.
 * weighInDay é o dia da pesagem (0 = domingo … 6 = sábado; domingo se faltar ou for inválido):
 * nesse dia o texto do lembrete fala do peso. photosFrom (AAAA-MM-DD ou null) é a partir de quando ele fala das
 * fotos de progresso.
 * Lança TypeError se o lembrete estiver ligado e o horário for inválido.
 */
export function normalizeLogPlan(plan = {}) {
  const enabled = Boolean(plan?.enabled);
  const time = normalizeTime(plan?.time);
  if (enabled && !time) throw new TypeError(`Horário inválido para o lembrete de registro: ${plan?.time}`);
  const day = plan?.weighInDay;
  const weighInDay = Number.isInteger(day) && day >= 0 && day <= 6 ? day : 0;
  const photosFrom = isISODate(plan?.photosFrom) ? plan.photosFrom : null;
  return { enabled, time: time ?? '21:00', weighInDay, photosFrom };
}

/** Dias registrados mandados ao app Android: datas AAAA-MM-DD válidas, sem repetição, em ordem e no máximo 31. */
export function sanitizeLoggedDays(days) {
  if (!Array.isArray(days)) return [];
  return [...new Set(days.filter(isISODate))].sort().slice(-31);
}

/**
 * Dias com registro mandados ao widget Semana: { 'AAAA-MM-DD': boolean } (true = dieta cumprida), só com
 * datas válidas e valores booleanos, em ordem e no máximo os 31 mais recentes.
 */
export function sanitizeDietDays(days) {
  if (!days || typeof days !== 'object' || Array.isArray(days)) return {};
  const valid = Object.keys(days).filter((date) => isISODate(date) && typeof days[date] === 'boolean');
  return Object.fromEntries(
    valid
      .sort()
      .slice(-31)
      .map((date) => [date, days[date]]),
  );
}

/** Tipos de dado do Health Connect que o app lê. */
export const HEALTH_TYPES = ['steps', 'sleep', 'exercise', 'weight', 'heart'];

/** Permissões de leitura por tipo ({ steps, sleep, exercise, weight, heart }), todas booleanas. */
export function normalizeHealthPermissions(raw) {
  return Object.fromEntries(HEALTH_TYPES.map((type) => [type, raw?.[type] === true]));
}

/** Tipos pedidos ao Health Connect: só os conhecidos, sem repetição. */
export const sanitizeHealthTypes = (types) =>
  Array.isArray(types) ? HEALTH_TYPES.filter((type) => types.includes(type)) : [];

const MINUTES_PER_DAY = 24 * 60;
const positiveMinutes = (value) => {
  const minutes = Math.round(Number(value));
  return Number.isFinite(minutes) && minutes > 0 && minutes <= MINUTES_PER_DAY ? minutes : null;
};

/**
 * Resumo de um dia lido do Health Connect, com tipos seguros:
 * { sleepMinutes: number | null, exercises: [{ type, minutes }], weightKg: number | null }.
 * Minutos fora de 1 a 1.440 e pesos que não são números positivos viram null (ou somem da lista).
 */
export function normalizeDaySummary(raw) {
  const exercises = Array.isArray(raw?.exercises)
    ? raw.exercises
        .map((item) => ({
          type: typeof item?.type === 'string' && item.type.trim() ? item.type.trim() : 'other',
          minutes: positiveMinutes(item?.minutes),
        }))
        .filter((item) => item.minutes !== null)
    : [];
  const weight = Number(raw?.weightKg);
  return {
    sleepMinutes: positiveMinutes(raw?.sleepMinutes),
    exercises,
    weightKg: raw?.weightKg != null && Number.isFinite(weight) && weight > 0 ? weight : null,
  };
}
