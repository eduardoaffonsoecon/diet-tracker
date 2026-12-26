import { addDays } from './dates.js';
import { exerciseLabelFor } from './health.js';
import { inPeriod } from './heart.js';

// O que as horas e os exercícios de cada dia (lib/heart.js) dizem: o painel de um dia, o dia típico de um
// período e o pico em cada tipo de exercício. São só os números e quando aconteceram: nada aqui diz se um valor
// é bom ou ruim.

// As 24 horas de um dia: [{ avg, min, max } | null], ou null sem o detalhe.
export function hoursOf(day) {
  if (!day?.hours) return null;
  return day.hours.split(',').map((text) => {
    if (!text) return null;
    const [avg, min, max] = text.split('/').map(Number);
    return { avg, min, max };
  });
}

export const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const pad = (n) => String(n).padStart(2, '0');
const clock = (minutes) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const mean = (list) => Math.round(list.reduce((sum, value) => sum + value, 0) / list.length);

// A hora de menor e a de maior média: { calm, busy } ({ hour, avg }), ou null com menos de 6 horas medidas (um
// relógio posto há pouco não diz nada sobre o dia).
const MIN_HOURS = 6;
export function extremesOf(hours) {
  const list = (hours ?? []).flatMap((value, hour) => (value ? [{ hour, avg: value.avg }] : []));
  if (list.length < MIN_HOURS) return null;
  return {
    calm: list.reduce((best, item) => (item.avg < best.avg ? item : best)),
    busy: list.reduce((best, item) => (item.avg > best.avg ? item : best)),
  };
}

// Exercícios de um dia para a tela: o nome, a hora em que acabou e se o pico do dia foi nele.
export function workoutsOf(day) {
  return (day?.workouts ?? []).map((workout) => {
    const from = minutesOf(workout.at);
    const peakAt = day.maxAt ? minutesOf(day.maxAt) : null;
    return {
      ...workout,
      label: capital(exerciseLabelFor(workout.type)),
      endsAt: clock(from + workout.minutes),
      dayPeak: workout.max === day.max && peakAt >= from && peakAt <= from + workout.minutes,
    };
  });
}

// A média do dia comparada à dos dias anteriores: { diff, days } (diff em bpm), ou null com menos de 5 dias
// medidos nas duas semanas antes dele.
const COMPARE_DAYS = 14;
const MIN_COMPARE = 5;
export function compareDay(heart, date) {
  const before = inPeriod(heart, addDays(date, -COMPARE_DAYS), addDays(date, -1));
  if (!heart[date] || before.length < MIN_COMPARE) return null;
  return { diff: heart[date].avg - mean(before.map(([, day]) => day.avg)), days: before.length };
}

// Os dias com medida mais próximos de `date`, para as setas do painel: { previous, next } (datas ou null).
export function neighborsOf(heart, date, today) {
  const dates = Object.keys(heart).filter((day) => day <= today);
  return {
    previous: dates.filter((day) => day < date).reduce((best, day) => (day > best ? day : best), '') || null,
    next: dates.filter((day) => day > date).reduce((best, day) => (!best || day < best ? day : best), '') || null,
  };
}

// O dia típico de um período: cada hora com a média das médias, das mínimas e das máximas dos dias que a têm.
// { days, hours, calm, busy }, ou null com menos de 3 dias com o detalhe. Uma hora medida em um dia só não
// entra: seria aquele dia, e não o costume.
const MIN_TYPICAL_DAYS = 3;
const MIN_HOUR_DAYS = 2;
export function typicalDay(heart, from, to) {
  const days = inPeriod(heart, from, to).flatMap(([, day]) => (day.hours ? [hoursOf(day)] : []));
  if (days.length < MIN_TYPICAL_DAYS) return null;
  const hours = Array.from({ length: 24 }, (_, hour) => {
    const values = days.flatMap((day) => (day[hour] ? [day[hour]] : []));
    if (values.length < MIN_HOUR_DAYS) return null;
    return Object.fromEntries(['avg', 'min', 'max'].map((key) => [key, mean(values.map((value) => value[key]))]));
  });
  if (!hours.some(Boolean)) return null;
  return { days: days.length, hours, ...extremesOf(hours) };
}

// O pico em cada tipo de exercício do período, do mais repetido para o menos: [{ label, count, average, top }].
// average é a média dos picos, e top, o maior ({ max, date, at }). Só contam os que têm batimentos.
export function workoutPeaks(heart, from, to) {
  const byLabel = new Map();
  for (const [date, day] of inPeriod(heart, from, to)) {
    for (const { label, max, maxAt = null } of workoutsOf(day)) {
      if (max) byLabel.set(label, [...(byLabel.get(label) ?? []), { max, date, at: maxAt }]);
    }
  }
  return [...byLabel]
    .map(([label, list]) => ({
      label,
      count: list.length,
      average: mean(list.map(({ max }) => max)),
      top: list.reduce((best, item) => (item.max > best.max ? item : best)),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'));
}

// Eixo Y do gráfico das horas: marcas redondas que cobrem da menor mínima à maior máxima.
export function hoursAxis(hours) {
  const values = hours.filter(Boolean);
  const [low, high] = [Math.min(...values.map(({ min }) => min)), Math.max(...values.map(({ max }) => max))];
  const step = [10, 20, 40].find((size) => Math.ceil(high / size) - Math.floor(low / size) <= 5) ?? 50;
  const from = Math.floor(low / step) * step;
  const to = Math.max(from + step, Math.ceil(high / step) * step);
  return { domain: [from, to], ticks: Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step) };
}
