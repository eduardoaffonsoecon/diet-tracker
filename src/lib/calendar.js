// Lógica do calendário mensal do histórico: grade do mês, navegação e textos acessíveis.
// Meses são strings AAAA-MM; dias, AAAA-MM-DD (datas locais, como em dates.js).
import { addDays, formatDayMonthLong, parseISODate, todayISO } from './dates.js';
import { hasExercise } from './entries.js';

const pad = (n) => String(n).padStart(2, '0');

export const monthOf = (day) => day.slice(0, 7);

export const firstDayOf = (month) => `${month}-01`;

export function addMonths(month, n) {
  const [year, m] = month.split('-').map(Number);
  const d = new Date(year, m - 1 + n, 1, 12);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export const daysInMonth = (month) => {
  const [year, m] = month.split('-').map(Number);
  return new Date(year, m, 0).getDate();
};

// Semanas do mês (domingo a sábado). Posições fora do mês ficam null.
export function monthGrid(month) {
  const offset = parseISODate(firstDayOf(month)).getDay();
  const total = daysInMonth(month);
  const cells = [...Array(offset).fill(null), ...Array.from({ length: total }, (_, i) => `${month}-${pad(i + 1)}`)];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

// Do mês do primeiro registro até o mês atual.
export function monthBounds(entries, today = todayISO()) {
  const first = entries.reduce((min, e) => (e.date < min ? e.date : min), today);
  return { min: monthOf(first), max: monthOf(today) };
}

// Mantém o dia entre o primeiro dia navegável e hoje.
export const clampDay = (day, bounds, today = todayISO()) => {
  const min = firstDayOf(bounds.min);
  return day < min ? min : day > today ? today : day;
};

// Mesmo dia do mês em outro mês, ajustado ao tamanho dele (31/jan → 28/fev).
export function shiftMonth(day, n) {
  const month = addMonths(monthOf(day), n);
  return `${month}-${pad(Math.min(Number(day.slice(8)), daysInMonth(month)))}`;
}

// Destino das teclas na grade (padrão de grade de datas da WAI-ARIA).
export function keyTarget(key, day) {
  const weekday = parseISODate(day).getDay();
  switch (key) {
    case 'ArrowLeft':
      return addDays(day, -1);
    case 'ArrowRight':
      return addDays(day, 1);
    case 'ArrowUp':
      return addDays(day, -7);
    case 'ArrowDown':
      return addDays(day, 7);
    case 'Home':
      return addDays(day, -weekday);
    case 'End':
      return addDays(day, 6 - weekday);
    case 'PageUp':
      return shiftMonth(day, -1);
    case 'PageDown':
      return shiftMonth(day, 1);
    default:
      return null;
  }
}

export function dayStatus(day, entry, today = todayISO()) {
  if (day > today) return 'future';
  if (!entry) return 'empty';
  return entry.diet ? 'diet' : 'missed';
}

// Faixas lidas em voz alta: "<6h" viraria "menor que seis h".
const SPOKEN_RANGES = {
  '<6h': 'menos de 6h',
  '6-8h': '6–8h',
  '>8h': 'mais de 8h',
  '<2h': 'menos de 2h',
  '2-4h': '2–4h',
  '>4h': 'mais de 4h',
};
export const spokenRange = (value) => SPOKEN_RANGES[value] ?? value;

// "12 de outubro: dieta cumprida, exercício 45 min, sono 6–8h"
export function dayLabel(day, entry, today = todayISO()) {
  const name = `${formatDayMonthLong(day, today)}${day === today ? ', hoje' : ''}`;
  const status = dayStatus(day, entry, today);
  if (status === 'future') return `${name}: dia futuro`;
  if (status === 'empty') return `${name}: sem registro`;
  const parts = [entry.diet ? 'dieta cumprida' : 'dieta não cumprida'];
  if (hasExercise(entry)) parts.push(`exercício ${entry.exerciseMinutes} min`);
  if (entry.sleepCategory) parts.push(`sono ${spokenRange(entry.sleepCategory)}`);
  if (entry.studied) parts.push(entry.studyHours ? `estudo ${spokenRange(entry.studyHours)}` : 'estudou');
  if (entry.cheatMeal) parts.push(entry.cheatMealDesc ? `refeição livre: ${entry.cheatMealDesc}` : 'refeição livre');
  return `${name}: ${parts.join(', ')}`;
}

// Números do mês para o resumo abaixo da grade.
export function monthSummary(entries, month) {
  const inMonth = entries.filter((e) => monthOf(e.date) === month);
  return {
    recorded: inMonth.length,
    dietDays: inMonth.filter((e) => e.diet).length,
    missedDays: inMonth.filter((e) => !e.diet).length,
    cheatDays: inMonth.filter((e) => e.cheatMeal).length,
  };
}
