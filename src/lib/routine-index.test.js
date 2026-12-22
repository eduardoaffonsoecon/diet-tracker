import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMonths, daysInMonth } from './long-term.js';
import { buildRetrospective } from './retrospective.js';
import { INDEX_COMPONENTS, buildRoutineIndex, indexReadings, monthContributions } from './routine-index.js';

const pad = (n) => String(n).padStart(2, '0');
// Um mês inteiro de registros, com os primeiros `n` dias de cada hábito cumpridos.
const month = (key, { days, diet = 0, exercise = 0, sleep = 0, study = 0 } = {}) => {
  const total = days ?? daysInMonth(Number(key.slice(0, 4)), Number(key.slice(5)));
  return Array.from({ length: total }, (_, i) => ({
    id: `${key}-${pad(i + 1)}`,
    date: `${key}-${pad(i + 1)}`,
    diet: i < diet,
    exercise: i < exercise ? 'Musculação' : null,
    exerciseMinutes: i < exercise ? 30 : 0,
    sleepCategory: i < sleep ? '6-8h' : '<6h',
    studied: i < study,
  }));
};
const series = (entries, today, extra = {}) => buildRoutineIndex(buildMonths({ entries, today, ...extra }));
const near = (actual, expected, message) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ''} ${actual} ≠ ${expected}`);
const half = { diet: 15, exercise: 15, sleep: 15, study: 15 };

test('os pesos somam 100', () => {
  assert.equal(
    INDEX_COMPONENTS.reduce((total, c) => total + c.weight, 0),
    100,
  );
});

test('a nota é a média ponderada, com o peso dos passos redistribuído quando não há passos', () => {
  const { latest } = series(month('2026-09', { diet: 30, exercise: 15, sleep: 30, study: 0 }), '2026-10-01');
  // 40×100 + 20×50 + 20×100 + 10×0, sobre 90.
  near(latest.nota, 7000 / 90);
  assert.deepEqual(latest.missing, ['steps']);
});

test('a média do período-base é 100, e o índice é a razão com ela', () => {
  const entries = [
    ...month('2026-04', half),
    ...month('2026-06', half),
    ...month('2026-09', half),
    ...month('2026-11', { diet: 30, exercise: 30, sleep: 30, study: 30 }),
  ];
  const result = series(entries, '2026-12-05');
  assert.deepEqual(result.base, { keys: ['2026-04', '2026-06', '2026-09'], provisional: false, remaining: 0 });
  for (const point of result.points.slice(0, 3)) near(point.index, 100);
  near(result.points[3].index, 200);
});

test('com menos de três meses fechados a base é provisória; o mês corrente é prévia e fica fora dela', () => {
  const result = series([...month('2026-09', half), ...month('2026-10', { days: 20, ...half })], '2026-10-20');
  assert.deepEqual(result.base, { keys: ['2026-09'], provisional: true, remaining: 2 });
  assert.equal(result.latest.inProgress, true);
  near(result.latest.index, 150); // 15 de 20 dias contra 15 de 30
});

test('mês com poucos registros fica sem índice, e a leitura diz por quê', () => {
  const entries = [...month('2026-04', half), ...month('2026-05', { days: 6, diet: 6 }), ...month('2026-06', half)];
  const result = series(entries, '2026-07-01');
  assert.deepEqual(
    result.points.map((p) => p.key),
    ['2026-04', '2026-06'],
  );
  const readings = indexReadings(result);
  assert.deepEqual([readings.month.value, readings.month.reason], [null, 'gap']);
  assert.deepEqual([readings.twelve.reason, readings.twelve.availableFrom], ['early', '2027-04']);
  assert.equal(monthContributions(result), null);
});

test('a entrada dos passos não muda o nível do índice', () => {
  const entries = [...month('2026-04', half), ...month('2026-06', half)];
  const steps = Object.fromEntries(month('2026-06').map((e) => [e.date, { count: 9000 }]));
  const result = series(entries, '2026-07-01', { steps, settings: { stepGoal: 8000 } });
  assert.equal(result.latest.scores.steps, 100);
  near(result.latest.index, 100, 'só os componentes presentes nos dois meses contam na variação');
});

test('as contribuições somam a variação do índice no mês', () => {
  const entries = [...month('2026-09', half), ...month('2026-10', { diet: 28, exercise: 10, sleep: 20, study: 15 })];
  const result = series(entries, '2026-11-01');
  const [before, after] = result.points;
  const total = monthContributions(result).reduce((sum, c) => sum + (c.points ?? 0), 0);
  near(total, after.index - before.index);
  near(indexReadings(result).month.value, after.index / before.index - 1);
});

test('sem registros, ou com tudo zerado, não há índice nem divisão por zero', () => {
  assert.equal(series([], '2026-10-01').status, 'empty');
  const zero = series([...month('2026-08'), ...month('2026-09')], '2026-10-01');
  assert.equal(zero.latest.index, null);
  assert.equal(monthContributions(zero), null);
});

test('retrospectiva: melhor mês, mês mais difícil e sequências dentro do ano', () => {
  const entries = [...month('2026-04', half), ...month('2026-06', { diet: 30, exercise: 10, sleep: 30, study: 5 })];
  const retro = buildRetrospective({ entries, today: '2026-12-22', year: 2026 });
  assert.equal(retro.bestMonth.key, '2026-06');
  assert.equal(retro.hardestMonth.key, '2026-04');
  assert.deepEqual(retro.dietStreak, { length: 30, start: '2026-06-01', end: '2026-06-30' });
  assert.equal(retro.topExercise !== null, true);
  const single = buildRetrospective({ entries: month('2026-04', half), today: '2026-12-22', year: 2026 });
  assert.equal(single.bestMonth, null);
});
