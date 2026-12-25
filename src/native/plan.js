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
  return { avg, min, max, ...heartDetail(day) };
}

const isBpm = (value) => Number.isInteger(value) && value >= HEART_MIN && value <= HEART_MAX;

/**
 * As 24 horas de um dia em texto: "média/mínima/máxima" de cada hora, separadas por vírgula, com a posição
 * vazia na hora sem medida ("62/58/70,,,…"). É curto porque fica guardado para sempre, dia após dia. Horas
 * inválidas ficam vazias; sem nenhuma válida, ou sem as 24 posições, null.
 */
export function sanitizeHeartHours(text) {
  const hours = typeof text === 'string' ? text.split(',') : [];
  if (hours.length !== 24) return null;
  const clean = hours.map((hour) => {
    const [avg, min, max, ...rest] = hour.split('/').map(Number);
    return !rest.length && [avg, min, max].every(isBpm) && min <= avg && avg <= max ? `${avg}/${min}/${max}` : '';
  });
  return clean.some(Boolean) ? clean.join(',') : null;
}

const MAX_WORKOUTS = 12;
const WORKOUT_TYPE = /^[a-z_]{1,40}$/;

/**
 * Exercícios de um dia: [{ type, at: 'HH:MM', minutes, avg?, max?, maxAt? }], em ordem. avg e max faltam quando
 * o relógio não mediu os batimentos naquele horário.
 */
export function sanitizeHeartWorkouts(list) {
  return (Array.isArray(list) ? list : [])
    .flatMap((raw) => {
      const at = normalizeTime(raw?.at);
      const minutes = Math.round(Number(raw?.minutes));
      if (!at || !WORKOUT_TYPE.test(raw.type) || !(minutes >= 1 && minutes <= 24 * 60)) return [];
      const measured = isBpm(raw.avg) && isBpm(raw.max) && raw.avg <= raw.max;
      const maxAt = measured && normalizeTime(raw.maxAt);
      return [
        { type: raw.type, at, minutes, ...(measured && { avg: raw.avg, max: raw.max }), ...(maxAt && { maxAt }) },
      ];
    })
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(0, MAX_WORKOUTS);
}

// { maxAt?, hours?, workouts? }: a hora do pico, as 24 horas e os exercícios do dia, só o que houver.
function heartDetail(raw) {
  const maxAt = normalizeTime(raw?.maxAt);
  const hours = sanitizeHeartHours(raw?.hours);
  const workouts = sanitizeHeartWorkouts(raw?.workouts);
  return { ...(maxAt && { maxAt }), ...(hours && { hours }), ...(workouts.length && { workouts }) };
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

const SLEEP_STAGES = ['deep', 'rem', 'light', 'awake'];

/**
 * A noite de um dia: { minutes, from, to, deep?, rem?, light?, awake? } (minutos inteiros e horas 'HH:MM'), ou
 * null sem minutos ou horários válidos. As fases faltam quando o relógio não as registrou.
 */
export function sanitizeSleepNight(raw) {
  const minutes = Math.round(Number(raw?.minutes));
  const [from, to] = [normalizeTime(raw?.from), normalizeTime(raw?.to)];
  if (!(minutes >= 1 && minutes <= 24 * 60) || !from || !to) return null;
  const stages = SLEEP_STAGES.flatMap((name) => {
    const value = Math.round(Number(raw[name]));
    return value >= 1 && value <= 24 * 60 ? [[name, value]] : [];
  });
  return { minutes, from, to, ...Object.fromEntries(stages) };
}

/** Só as noites { 'AAAA-MM-DD': noite } com data e valores válidos. */
export function sanitizeSleepNights(nights) {
  const result = {};
  for (const [date, value] of Object.entries(nights && typeof nights === 'object' ? nights : {})) {
    const night = isISODate(date) ? sanitizeSleepNight(value) : null;
    if (night) result[date] = night;
  }
  return result;
}

/**
 * Detalhe dos batimentos por dia: { 'AAAA-MM-DD': { maxAt?, hours?, workouts? } }, só com o que é válido
 * (veja sanitizeHeartDay). Um dia sem nada aproveitável fica de fora. Sem a permissão dos exercícios, workouts
 * falta; com ela e sem nenhum no dia, vem vazio.
 */
export function sanitizeHeartDetails(days) {
  const result = {};
  for (const [date, value] of Object.entries(days && typeof days === 'object' ? days : {})) {
    const detail = isISODate(date) ? heartDetail(value) : {};
    // Uma lista vazia também é resposta: não houve exercício, ou ele foi apagado no Samsung Health.
    if (isISODate(date) && Array.isArray(value?.workouts)) detail.workouts ??= [];
    if (Object.keys(detail).length) result[date] = detail;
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

/**
 * Ligação com o relógio: { samsungHealth, types: { steps: { granted, at, samsung, failed }, … } }. `at` é a
 * hora do último dado em milissegundos (null sem nenhum), e `samsung`, se foi o Samsung Health que o gravou.
 */
export function normalizeHealthLink(raw) {
  const one = (type) => {
    const at = Number(raw?.types?.[type]?.at);
    const known = Number.isFinite(at) && at > 0;
    return {
      granted: raw?.types?.[type]?.granted === true,
      at: known ? at : null,
      samsung: known && raw.types[type].samsung === true,
      failed: raw?.types?.[type]?.failed === true,
    };
  };
  return {
    samsungHealth: raw?.samsungHealth === true,
    types: Object.fromEntries(HEALTH_TYPES.map((type) => [type, one(type)])),
  };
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
