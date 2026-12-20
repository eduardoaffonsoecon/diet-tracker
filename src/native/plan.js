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
