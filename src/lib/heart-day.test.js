import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareDay,
  extremesOf,
  hoursAxis,
  hoursOf,
  neighborsOf,
  typicalDay,
  workoutPeaks,
  workoutsOf,
} from './heart-day.js';

const hoursText = (hours) => Array.from({ length: 24 }, (_, hour) => hours[hour] ?? '').join(',');
// Seis horas medidas: madrugada calma e fim da tarde agitado, tudo deslocado por `plus`.
const HOURS = { 3: 52, 8: 70, 10: 74, 12: 72, 18: 98, 21: 66 };
const day = (plus = 0, extra = {}) => ({
  avg: 72 + plus,
  min: 48,
  max: 138 + plus,
  maxAt: '18:42',
  hours: hoursText(
    Object.fromEntries(Object.entries(HOURS).map(([h, avg]) => [h, `${avg + plus}/${avg - 4}/${avg + plus + 40}`])),
  ),
  ...extra,
});
const walk = (max, at = '18:20') => ({ type: 'walking', at, minutes: 40, avg: 110, max, maxAt: '18:42' });

test('hoursOf: 24 posições, null na hora sem medida', () => {
  const hours = hoursOf(day());
  assert.equal(hours.length, 24);
  assert.deepEqual(hours[3], { avg: 52, min: 48, max: 92 });
  assert.equal(hours[4], null);
  assert.equal(hoursOf({ avg: 70 }), null);
  assert.equal(hoursOf(undefined), null);
});

test('extremesOf: a hora mais calma e a mais agitada, só com horas suficientes', () => {
  assert.deepEqual(extremesOf(hoursOf(day())), { calm: { hour: 3, avg: 52 }, busy: { hour: 18, avg: 98 } });
  assert.equal(extremesOf(hoursOf(day()).map((value, hour) => (hour === 3 ? null : value))), null);
  assert.equal(extremesOf(null), null);
});

test('workoutsOf: nome, hora em que acaba e se o pico do dia foi nele', () => {
  const [first, second] = workoutsOf(
    day(0, { workouts: [walk(138), { type: 'strength_training', at: '23:40', minutes: 50 }] }),
  );
  assert.deepEqual([first.label, first.endsAt, first.dayPeak], ['Caminhada', '19:00', true]);
  assert.deepEqual([second.label, second.endsAt, second.dayPeak], ['Musculação', '00:30', false]);
  assert.equal(workoutsOf(day(0, { workouts: [walk(120)] }))[0].dayPeak, false);
  assert.deepEqual(workoutsOf(undefined), []);
});

test('compareDay: contra os dias medidos das duas semanas anteriores, com pelo menos cinco', () => {
  const heart = Object.fromEntries([10, 11, 12, 13, 14].map((d) => [`2026-12-${d}`, day()]));
  heart['2026-12-20'] = day(5);
  assert.deepEqual(compareDay(heart, '2026-12-20'), { diff: 5, days: 5 });
  delete heart['2026-12-10'];
  assert.equal(compareDay(heart, '2026-12-20'), null);
  assert.equal(compareDay(heart, '2026-12-19'), null);
});

test('neighborsOf: os dias medidos mais próximos, nunca depois de hoje', () => {
  const heart = { '2026-12-10': day(), '2026-12-15': day(), '2026-12-20': day(), '2026-12-22': day() };
  assert.deepEqual(neighborsOf(heart, '2026-12-15', '2026-12-20'), { previous: '2026-12-10', next: '2026-12-20' });
  assert.deepEqual(neighborsOf(heart, '2026-12-20', '2026-12-20'), { previous: '2026-12-15', next: null });
});

test('typicalDay: a média de cada hora, só com o que se repete', () => {
  const heart = { '2026-12-18': day(-2), '2026-12-19': day(), '2026-12-20': day(2) };
  const typical = typicalDay(heart, '2026-12-14', '2026-12-20');
  assert.equal(typical.days, 3);
  assert.deepEqual(typical.hours[18], { avg: 98, min: 94, max: 138 });
  assert.deepEqual([typical.calm.hour, typical.busy.hour], [3, 18]);
  // Uma hora medida em um dia só fica de fora.
  heart['2026-12-20'].hours = hoursText({ 5: '60/58/62' });
  assert.equal(typicalDay(heart, null, '2026-12-20').hours[5], null);
  assert.equal(typicalDay(heart, '2026-12-19', '2026-12-20'), null);
});

test('workoutPeaks: o pico médio e o maior de cada exercício', () => {
  const heart = {
    '2026-12-18': day(0, { workouts: [walk(120), { type: 'strength_training', at: '07:00', minutes: 50 }] }),
    '2026-12-19': day(0, { workouts: [{ ...walk(131), type: 'hiking' }] }),
    '2026-12-20': day(0, { workouts: [walk(138, '17:00'), { ...walk(150), type: 'running' }] }),
  };
  assert.deepEqual(workoutPeaks(heart, null, '2026-12-20'), [
    { label: 'Caminhada', count: 2, average: 129, top: { max: 138, date: '2026-12-20', at: '18:42' } },
    { label: 'Corrida', count: 1, average: 150, top: { max: 150, date: '2026-12-20', at: '18:42' } },
    { label: 'Trilha', count: 1, average: 131, top: { max: 131, date: '2026-12-19', at: '18:42' } },
  ]);
  assert.deepEqual(workoutPeaks({}, null, '2026-12-20'), []);
});

test('hoursAxis: marcas redondas que cobrem todas as horas', () => {
  assert.deepEqual(hoursAxis(hoursOf(day())), { domain: [40, 140], ticks: [40, 60, 80, 100, 120, 140] });
  assert.deepEqual(hoursAxis([{ avg: 70, min: 70, max: 70 }]).domain, [70, 80]);
});
