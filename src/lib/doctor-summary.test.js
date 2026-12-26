import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from './dates.js';
import { buildDoctorSummary, formatDoctorSummary } from './doctor-summary.js';

const TODAY = '2026-12-22';
const entry = (date, fields = {}) => ({
  id: date,
  date,
  diet: true,
  exercise: null,
  exerciseMinutes: 0,
  sleepCategory: '6-8h',
  cheatMeal: false,
  studied: false,
  ...fields,
});
const days = (from, count, fields = () => ({})) =>
  Array.from({ length: count }, (_, i) => entry(addDays(from, i), fields(i)));
const section = (summary, title) => summary.sections.find((s) => s.title === title)?.lines;

test('o período termina hoje e tem 3, 6 ou 12 meses; o mês mais curto não estoura', () => {
  const entries = [entry('2020-01-01'), entry(TODAY)];
  const from = (months, today = TODAY) =>
    buildDoctorSummary({ entries: [entry('2020-01-01'), entry(today)], today, months }).from;
  assert.deepEqual([from(3), from(6), from(12)], ['2026-09-23', '2026-06-23', '2025-12-23']);
  assert.equal(from(3, '2026-05-31'), '2026-03-01');
  assert.equal(buildDoctorSummary({ entries: [entries[0]], today: TODAY, months: 12 }), null);
});

test('quem começou no meio do período é medido desde o primeiro registro', () => {
  const summary = buildDoctorSummary({ entries: days('2026-12-13', 10), today: TODAY, months: 12 });
  assert.deepEqual([summary.from, summary.days, summary.recorded], ['2026-12-13', 10, 10]);
});

test('peso e medidas: do primeiro ao último valor do período', () => {
  const entries = [
    entry('2025-01-01', { weight: 99, measures: { waist: 110 } }),
    entry('2026-10-01', { weight: 84, measures: { waist: 95, hip: 104 } }),
    entry('2026-11-01', { weight: 85.5 }),
    entry('2026-12-20', { weight: 82.3, measures: { waist: 93.5 } }),
  ];
  const summary = buildDoctorSummary({ entries, today: TODAY, months: 3 });
  assert.deepEqual(section(summary, 'Peso'), [
    '84,0 kg (01/10/2026) → 82,3 kg (20/12/2026)',
    'Variação: −1,7 kg · mínimo 82,3 · máximo 85,5 · 3 pesagens',
  ]);
  assert.ok(section(summary, 'Medidas').includes('Cintura: 95,0 → 93,5 cm (−1,5)'));
  assert.equal(section(summary, 'Medidas').length, 2);
});

test('atividade física, sono, passos e alimentação, sempre com a base', () => {
  const entries = days('2026-12-13', 10, (i) => ({
    diet: i < 8,
    cheatMeal: i === 3,
    sleepCategory: ['<6h', '6-8h', '6-8h', '>8h', ''][i % 5],
    ...(i < 2 && { exercise: 'Fisioterapia', exerciseMinutes: 50 }),
    ...(i === 5 && { exercise: 'Pilates', exerciseMinutes: 35 }),
  }));
  const steps = { '2026-12-14': { count: 6000 }, '2026-12-15': { count: 9000 }, '2026-01-01': { count: 1 } };
  const summary = buildDoctorSummary({ entries, steps, today: TODAY, months: 3 });
  assert.deepEqual(section(summary, 'Atividade física'), [
    '3 dias com exercício em 10 registrados (2,1 por semana)',
    'Duração média: 45 min',
    'Fisioterapia: 2 dias',
    'Pilates: 1 dia',
  ]);
  assert.deepEqual(section(summary, 'Passos'), ['Média de 7.500 por dia (2 dias com dado)']);
  assert.equal(section(summary, 'Sono')[0], 'Menos de 6 h: 25%');
  assert.equal(section(summary, 'Sono').at(-1), 'Base: 8 noites informadas');
  assert.match(section(summary, 'Alimentação')[0], /8 de 10 dias registrados \(80%\)/);
});

test('o sono medido pelo relógio vem antes das faixas informadas, e aparece mesmo sem elas', () => {
  const entries = days('2026-12-13', 3, () => ({ sleepCategory: '' }));
  const sleep = {
    '2026-12-14': { minutes: 420, from: '23:30', to: '06:50' },
    '2026-12-15': { minutes: 400, from: '00:10', to: '07:10' },
    '2026-01-01': { minutes: 60, from: '03:00', to: '04:00' }, // fora do período
  };
  assert.deepEqual(section(buildDoctorSummary({ entries, sleep, today: TODAY, months: 3 }), 'Sono'), [
    'Média de 6 h 50 por noite, medida pelo relógio (2 noites)',
    'Horários médios: dorme às 23:50 e acorda às 07:00',
  ]);
});

test('sem um dado, a seção some em vez de mostrar zero', () => {
  const summary = buildDoctorSummary({
    entries: days('2026-12-13', 3, () => ({ sleepCategory: '' })),
    today: TODAY,
    months: 3,
  });
  assert.deepEqual(
    summary.sections.map((s) => s.title),
    ['Atividade física', 'Alimentação'],
  );
});

test('texto livre nunca entra: anotações e descrição das refeições', () => {
  const entries = days('2026-12-13', 5, () => ({
    note: 'ZARABATANA',
    cheatMeal: true,
    cheatMealDesc: 'ZARABATANA',
    qualquer: 'ZARABATANA',
  }));
  const text = formatDoctorSummary(buildDoctorSummary({ entries, today: TODAY, months: 3 }));
  assert.doesNotMatch(text, /zarabatana/i);
  assert.match(text, /^Resumo para consulta\nPeríodo: 13\/12\/2026 a 22\/12\/2026 \(5 de 10 dias com registro\)/);
});

test('batimentos: a média do período e o maior pico, ditos como medida do relógio e sem julgamento', () => {
  const entries = [entry('2026-12-10'), entry('2026-12-15')];
  const beats = (avg) => ({ avg, min: avg - 20, max: avg + 60 });
  const heart = { '2026-12-14': beats(70), '2026-12-15': beats(75), '2026-01-01': beats(200) };
  const summary = buildDoctorSummary({ entries, heart, today: TODAY, months: 3 });
  assert.deepEqual(section(summary, 'Batimentos'), [
    'Média de 73 bpm, medida pelo relógio (2 dias com dado)',
    'Maior pico: 135 bpm em 15/12/2026',
  ]);
  heart['2026-12-14'].max = 140;
  heart['2026-12-14'].maxAt = '18:42';
  const timed = buildDoctorSummary({ entries, heart, today: TODAY, months: 3 });
  assert.equal(section(timed, 'Batimentos')[1], 'Maior pico: 140 bpm em 14/12/2026, às 18:42');
  assert.match(formatDoctorSummary(summary), /BATIMENTOS\n- Média de 73 bpm, medida pelo relógio/);
  assert.equal(section(buildDoctorSummary({ entries, today: TODAY, months: 3 }), 'Batimentos'), undefined);
});
