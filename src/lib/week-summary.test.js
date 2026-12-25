import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from './dates.js';
import { DEFAULT_SETTINGS } from './settings.js';
import { buildWeekSummary } from './week-summary.js';

const SUNDAY = '2026-12-20';
const entry = (date, fields = {}) => ({
  id: `${date}-1`,
  date,
  diet: true,
  exercise: null,
  exerciseMinutes: 0,
  sleepCategory: '6-8h',
  sleepOk: true,
  cheatMeal: false,
  studied: false,
  ...fields,
});
const byDate = (entries) => new Map(entries.map((e) => [e.date, e]));
// `count` dias seguidos a partir de `from`, com os campos que `fields(i)` devolver.
const days = (from, count, fields = () => ({})) =>
  Array.from({ length: count }, (_, i) => entry(addDays(from, i), fields(i)));
const build = (entries, { today = SUNDAY, settings = {}, ...measured } = {}) =>
  buildWeekSummary({
    entriesByDate: byDate(entries),
    ...measured,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    today,
  });
const row = (summary, id) => summary.rows.find((r) => r.id === id);

test('só aparece no dia da pesagem escolhido', () => {
  const entries = days('2026-12-08', 14);
  assert.ok(build(entries));
  assert.equal(build(entries, { today: '2026-12-21' }), null);
  assert.ok(build(entries, { today: '2026-12-21', settings: { weighInDay: 1 } }));
});

test('resume os 7 dias completos antes de hoje; hoje e o dia anterior a eles ficam de fora', () => {
  const summary = build([
    entry('2026-12-12', { cheatMeal: true }),
    ...days('2026-12-13', 7),
    entry(SUNDAY, { cheatMeal: true, diet: false }),
  ]);
  assert.deepEqual([summary.from, summary.to, summary.recorded], ['2026-12-13', '2026-12-19', 7]);
  assert.equal(row(summary, 'diet').value, '7 de 7 dias');
  assert.equal(row(summary, 'cheat').value, '0');
});

test('um dia sem registro não vira falta, e uma semana quase vazia não é resumida', () => {
  const summary = build(days('2026-12-13', 4, (i) => ({ diet: i > 0 })));
  assert.equal(summary.recorded, 4);
  assert.equal(row(summary, 'diet').value, '3 de 4 dias');
  assert.equal(build(days('2026-12-13', 2)), null);
  assert.equal(build([]), null);
});

test('mostra a semana anterior ao lado, só quando ela tem registros suficientes', () => {
  const week = days('2026-12-13', 7);
  const both = build([...days('2026-12-06', 5, (i) => ({ diet: i % 2 === 0 })), ...week]);
  assert.equal(row(both, 'diet').previous, '3 de 5 dias');
  assert.equal(row(build([...days('2026-12-06', 2), ...week]), 'diet').previous, null);
});

test('exercício soma os minutos, e a meta só conta quando existe', () => {
  const entries = days('2026-12-13', 7, (i) =>
    i < 3 ? { exercise: 'Musculação', exerciseMinutes: 40 } : { exerciseMinutes: 0 },
  );
  assert.equal(row(build(entries), 'exercise').value, '3 dias · 120 min');
  assert.equal(row(build(entries), 'exercise').reached, null);
  assert.equal(row(build(entries, { settings: { exerciseDaysPerWeek: 3 } }), 'exercise').reached, true);
  assert.equal(row(build(entries, { settings: { exerciseDaysPerWeek: 4 } }), 'exercise').reached, false);
  assert.equal(row(build(days('2026-12-13', 7)), 'exercise').value, 'nenhum dia');
});

test('com o relógio, entram a média do sono e a dos batimentos; sem ele, nada muda', () => {
  const entries = days('2026-12-13', 7);
  const night = (minutes) => ({ minutes, from: '23:30', to: '06:50' });
  const nights = (from, count, minutes) =>
    Object.fromEntries(Array.from({ length: count }, (_, i) => [addDays(from, i), night(minutes)]));
  const heart = {
    '2026-12-13': { avg: 70, min: 50, max: 120 },
    '2026-12-14': { avg: 75, min: 50, max: 120 },
    [SUNDAY]: { avg: 120, min: 90, max: 150 }, // hoje fica de fora
  };
  const summary = build(entries, {
    heart,
    sleep: { ...nights('2026-12-07', 2, 360), ...nights('2026-12-13', 4, 430) },
  });
  assert.equal(row(summary, 'slept').value, '7 h 10');
  assert.equal(row(summary, 'heart').value, '73 bpm');
  // Com a maior parte das noites medida, a faixa informada não repete o mesmo assunto.
  assert.equal(row(summary, 'sleep'), undefined);
  assert.ok(row(build(entries, { sleep: nights('2026-12-13', 3, 430) }), 'sleep'));
  const plain = build(entries);
  assert.deepEqual([row(plain, 'slept'), row(plain, 'heart')], [undefined, undefined]);
});

test('sono conta só as noites informadas, e some sem nenhuma', () => {
  const some = build(days('2026-12-13', 7, (i) => ({ sleepCategory: ['<6h', '6-8h', '>8h', ''][i % 4] })));
  assert.equal(row(some, 'sleep').value, '4 de 6 noites');
  assert.equal(row(build(days('2026-12-13', 7, () => ({ sleepCategory: '' }))), 'sleep'), undefined);
});

test('refeições livres comparam com o limite dos Ajustes', () => {
  const entries = days('2026-12-13', 7, (i) => ({ cheatMeal: i < 3 }));
  assert.equal(row(build(entries), 'cheat').value, '3');
  assert.equal(row(build(entries), 'cheat').reached, false);
  assert.equal(row(build(entries, { settings: { cheatLimitPerWeek: 3 } }), 'cheat').reached, true);
});

test('passos: média dos dias com dado; sem nenhum, a linha some', () => {
  const entries = days('2026-12-13', 7);
  const steps = { '2026-12-13': { count: 6000 }, '2026-12-14': { count: 12000 }, [SUNDAY]: { count: 50 } };
  const summary = build(entries, { steps });
  assert.equal(row(summary, 'steps').value, '9.000');
  assert.equal(row(summary, 'steps').reached, true);
  assert.equal(row(summary, 'steps').previous, null);
  assert.equal(row(build(entries), 'steps'), undefined);
});

test('o peso de hoje entra com a mudança desde a pesagem anterior, mesmo que ela seja antiga', () => {
  const week = days('2026-12-13', 7);
  assert.equal(row(build(week), 'weight'), undefined);
  assert.equal(row(build([...week, entry(SUNDAY, { weight: 82.3 })]), 'weight').change, null);
  const summary = build([entry('2026-11-29', { weight: 83 }), ...week, entry(SUNDAY, { weight: 82.3 })]);
  assert.equal(summary.rows[0].id, 'weight');
  assert.equal(summary.rows[0].value, '82,3 kg');
  assert.deepEqual(summary.rows[0].change, { text: '−0,7 kg', since: '2026-11-29' });
});
