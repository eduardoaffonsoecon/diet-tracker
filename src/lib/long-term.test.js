import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from './dates.js';
import {
  MIN_RECORDED_DAYS,
  buildMonths,
  changeBetween,
  compareYears,
  daysBetween,
  formatChange,
  formatPoints,
  formatRate,
  formatSigned,
  monthEnd,
  monthLabel,
  monthShortLabel,
  monthsInTwoYears,
  periodStats,
  shiftMonth,
  yearComparisonStart,
  yearPeriodLabel,
} from './long-term.js';

const entry = (date, fields = {}) => ({
  id: date,
  date,
  diet: true,
  exercise: null,
  exerciseMinutes: 0,
  sleepCategory: '6-8h',
  sleepOk: true,
  cheatMeal: false,
  studied: false,
  studyHours: null,
  ...fields,
});

// Um registro por dia de `from` a `to`; `fields(date, i)` devolve os campos (ou null para pular o dia).
function fill(from, to, fields = () => ({})) {
  const entries = [];
  let i = 0;
  for (let date = from; date <= to; date = addDays(date, 1), i++) {
    const extra = fields(date, i);
    if (extra !== null) entries.push(entry(date, extra));
  }
  return entries;
}

const SETTINGS = { stepGoal: 8000 };

test('datas: dias corridos, fim do mês e deslocamento de meses', () => {
  assert.equal(daysBetween('2026-12-01', '2026-12-31'), 31);
  assert.equal(daysBetween('2026-12-22', '2026-12-22'), 1);
  assert.equal(monthEnd('2028-02'), '2028-02-29');
  assert.equal(monthEnd('2027-02'), '2027-02-28');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2027-01', -1), '2026-12');
  assert.equal(shiftMonth('2026-10', 12), '2027-10');
  assert.equal(shiftMonth('2026-03', -12), '2025-03');
  assert.equal(monthLabel('2026-12'), 'dezembro de 2026');
  assert.equal(monthShortLabel('2026-03'), 'mar/26');
});

test('formatação: percentuais, pontos percentuais e variações com o sinal tipográfico', () => {
  assert.equal(formatRate(81.6), '82%');
  assert.equal(formatRate(null), '—');
  assert.equal(formatPoints(4), '+4 p.p.');
  assert.equal(formatPoints(-2), '−2 p.p.');
  assert.equal(formatPoints(0), '0 p.p.');
  assert.equal(formatSigned(0.44), '+0,4');
  assert.equal(formatSigned(-1.25), '−1,3');
  assert.equal(formatSigned(-0.04), '0,0');
  assert.equal(formatChange(0.018), '+1,8%');
  assert.equal(formatChange(-0.1234), '−12,3%');
  assert.equal(formatChange(0), '0,0%');
});

test('periodStats: cada percentual usa como base os dias que têm a informação', () => {
  const entries = [
    entry('2026-11-01', { exercise: 'Caminhada', exerciseMinutes: 30, weight: 84 }),
    entry('2026-11-02', { diet: false, sleepCategory: '<6h', sleepOk: false, cheatMeal: true }),
    entry('2026-11-03', { exercise: 'Musculação', exerciseMinutes: 60, sleepCategory: '', studied: true }),
    entry('2026-11-04', { exerciseMinutes: 45, sleepCategory: '>8h', weight: 83 }),
  ];
  const steps = [
    { date: '2026-11-01', count: 9000 },
    { date: '2026-11-02', count: 4000 },
    { date: '2026-11-05', count: 8000 },
  ];
  const stats = periodStats(entries, steps, { from: '2026-11-01', to: '2026-11-10', stepGoal: 8000 });
  assert.equal(stats.days, 10);
  assert.equal(stats.recorded, 4);
  assert.equal(stats.coverage, 0.4);
  assert.equal(stats.comparable, false);
  assert.deepEqual(stats.diet, { days: 3, rate: 75 });
  // Exercício conta pelos minutos, mesmo sem tipo ("Exercício").
  assert.equal(stats.exercise.days, 3);
  assert.equal(stats.exercise.rate, 75);
  assert.equal(stats.exercise.perWeek, 5.25);
  assert.equal(stats.exercise.minutes, 135);
  assert.equal(stats.exercise.avgMinutes, 45);
  assert.deepEqual(
    stats.exercise.types.map((t) => [t.name, t.days, t.minutes]),
    [
      ['Musculação', 1, 60],
      ['Exercício', 1, 45],
      ['Caminhada', 1, 30],
    ],
  );
  // Sono: o dia sem sono informado não conta como noite ruim.
  assert.equal(stats.sleep.informed, 3);
  assert.equal(stats.sleep.okDays, 2);
  assert.equal(stats.sleep.shortDays, 1);
  assert.equal(Math.round(stats.sleep.rate), 67);
  assert.deepEqual(stats.study, { days: 1, rate: 25 });
  assert.equal(stats.cheats.count, 1);
  assert.equal(stats.cheats.perWeek, 1.75);
  // Passos: a base são os dias com passos (inclusive sem registro no dia).
  assert.equal(stats.steps.days, 3);
  assert.equal(stats.steps.average, 7000);
  assert.equal(stats.steps.atGoal, 2);
  assert.equal(Math.round(stats.steps.rate), 67);
  assert.deepEqual(stats.steps.best, { date: '2026-11-01', count: 9000 });
  assert.equal(stats.weight.count, 2);
  assert.equal(stats.weight.average, 83.5);
  assert.equal(stats.weight.change, -1);
  assert.deepEqual(stats.weight.min, { date: '2026-11-04', weight: 83 });
});

test('periodStats: sem registros, os percentuais ficam null (e não zero)', () => {
  const stats = periodStats([], [], { from: '2026-11-01', to: '2026-11-30', stepGoal: 8000 });
  assert.equal(stats.recorded, 0);
  assert.equal(stats.diet.rate, null);
  assert.equal(stats.exercise.perWeek, null);
  assert.equal(stats.sleep.rate, null);
  assert.equal(stats.steps.average, null);
  assert.equal(stats.steps.rate, null);
  assert.equal(stats.weight, null);
  assert.equal(stats.comparable, false);
});

test('buildMonths: sem registros não há meses', () => {
  assert.deepEqual(buildMonths({ entries: [], today: '2026-12-22' }), []);
  assert.deepEqual(buildMonths({ entries: [{ date: 'ontem' }, null], today: '2026-12-22' }), []);
});

test('buildMonths: do mês do primeiro registro até o mês de hoje, com cobertura e mês em andamento', () => {
  const entries = [
    ...fill('2026-10-14', '2026-10-31'),
    ...fill('2026-11-01', '2026-11-30', (date, i) => (i % 3 === 0 ? null : { diet: i % 4 !== 0 })),
    ...fill('2026-12-01', '2026-12-22'),
    entry('2026-12-25'), // futuro: ignorado
  ];
  const months = buildMonths({ entries, settings: SETTINGS, today: '2026-12-22' });
  assert.deepEqual(
    months.map((m) => m.key),
    ['2026-10', '2026-11', '2026-12'],
  );
  const [october, november, december] = months;
  // Outubro: começou no dia 14. A cobertura é sobre o mês inteiro: 18 de 31.
  assert.equal(october.startedOn, '2026-10-14');
  assert.equal(october.recorded, 18);
  assert.equal(october.days, 31);
  assert.equal(october.comparable, true);
  assert.equal(october.inProgress, false);
  assert.equal(october.change, null);
  assert.equal(november.startedOn, null);
  assert.equal(november.recorded, 20);
  assert.equal(november.days, 30);
  // Dezembro: em andamento, conta só os dias até hoje.
  assert.equal(december.inProgress, true);
  assert.equal(december.to, '2026-12-22');
  assert.equal(december.days, 22);
  assert.equal(december.daysInMonth, 31);
  assert.equal(december.recorded, 22);
  assert.equal(december.coverage, 1);
  assert.equal(december.comparable, true);
  // Variação contra novembro, em pontos percentuais sobre os valores arredondados.
  assert.equal(december.change.diet, 100 - Math.round(november.diet.rate));
});

test('buildMonths: um mês com poucos registros é marcado e não é comparado; um mês vazio continua na lista', () => {
  const entries = [
    ...fill('2026-08-01', '2026-08-31'),
    // Setembro sem nenhum registro.
    ...fill('2026-10-01', '2026-10-06'), // 6 dias: poucos
    ...fill('2026-11-01', '2026-11-30', (date, i) => (i < 14 ? {} : null)), // 14 de 30: menos da metade
    ...fill('2026-12-01', '2026-12-15'), // 15 de 31 até o fim do mês, mas hoje é dia 20
  ];
  const months = buildMonths({ entries, settings: SETTINGS, today: '2026-12-20' });
  assert.deepEqual(
    months.map((m) => [m.key, m.recorded, m.comparable]),
    [
      ['2026-08', 31, true],
      ['2026-09', 0, false],
      ['2026-10', 6, false],
      ['2026-11', 14, false],
      ['2026-12', 15, true],
    ],
  );
  assert.equal(months[1].diet.rate, null);
  // Nenhuma variação entre meses que não dá para comparar.
  for (const month of months.slice(1)) {
    assert.equal(month.change.comparable, false, month.key);
    assert.equal(month.change.diet, null, month.key);
    assert.equal(month.change.exercise, null, month.key);
  }
  assert.ok(MIN_RECORDED_DAYS > 6);
});

test('buildMonths: dois registros na mesma data contam um dia só', () => {
  const entries = [
    ...fill('2026-12-01', '2026-12-10'),
    entry('2026-12-10', { id: 'outro', diet: false }),
    entry('2026-12-09', { id: 'x' }),
  ];
  const [month] = buildMonths({ entries, today: '2026-12-10' });
  assert.equal(month.recorded, 10);
});

test('changeBetween: passos e peso têm a própria base, independente dos registros', () => {
  const steps = (from, to, count) =>
    fill(from, to).map((e) => ({
      date: e.date,
      count,
    }));
  const sparse = fill('2026-11-01', '2026-11-05', () => ({ weight: 84 }));
  const full = fill('2026-12-01', '2026-12-31', (date, i) => (i % 7 === 0 ? { weight: 83 } : {}));
  const previous = periodStats(sparse, steps('2026-11-01', '2026-11-30', 7000), {
    from: '2026-11-01',
    to: '2026-11-30',
    stepGoal: 8000,
  });
  const current = periodStats(full, steps('2026-12-01', '2026-12-31', 8200), {
    from: '2026-12-01',
    to: '2026-12-31',
    stepGoal: 8000,
  });
  const change = changeBetween(current, previous);
  assert.equal(change.comparable, false);
  assert.equal(change.diet, null);
  assert.equal(change.sleep, null);
  assert.equal(change.steps, 1200);
  assert.equal(change.weight, -1);
  // Com poucos dias de passos de um lado, a variação dos passos também some.
  const fewSteps = periodStats(full, steps('2026-12-01', '2026-12-09', 8200), {
    from: '2026-12-01',
    to: '2026-12-31',
    stepGoal: 8000,
  });
  assert.equal(changeBetween(fewSteps, previous).steps, null);
});

test('changeBetween: sono só é comparado com sono informado nos dois meses', () => {
  const a = periodStats(fill('2026-11-01', '2026-11-30'), [], { from: '2026-11-01', to: '2026-11-30' });
  const b = periodStats(
    fill('2026-12-01', '2026-12-31', (date, i) => ({ sleepCategory: i < 5 ? '<6h' : '' })),
    [],
    { from: '2026-12-01', to: '2026-12-31' },
  );
  const change = changeBetween(b, a);
  assert.equal(change.comparable, true);
  assert.equal(change.diet, 0);
  assert.equal(change.sleep, null);
});

test('compareYears: o mesmo mês em cada ano; o mês corrente é cortado no mesmo dia', () => {
  const entries = [
    ...fill('2025-12-01', '2025-12-31', (date, i) => ({ diet: i % 2 === 0 })),
    ...fill('2026-01-01', '2026-11-30'),
    ...fill('2026-12-01', '2026-12-22'),
  ];
  const december = compareYears({ entries, settings: SETTINGS, today: '2026-12-22', kind: 'month' });
  assert.equal(december.month, 12);
  assert.equal(december.cut, 22);
  assert.deepEqual(
    december.rows.map((r) => [r.year, r.from, r.to, r.recorded]),
    [
      [2025, '2025-12-01', '2025-12-22', 22],
      [2026, '2026-12-01', '2026-12-22', 22],
    ],
  );
  assert.equal(december.ready, true);
  assert.equal(december.change.diet, 50);
  assert.equal(yearPeriodLabel(december), '1 a 22 de dezembro');

  // Um mês já fechado entra inteiro; 2025 não tem novembro (antes do primeiro registro).
  const november = compareYears({ entries, settings: SETTINGS, today: '2026-12-22', kind: 'month', month: 11 });
  assert.deepEqual(
    november.rows.map((r) => r.year),
    [2026],
  );
  assert.equal(november.ready, false);
  assert.equal(november.change, null);
  assert.equal(yearPeriodLabel(november), 'novembro');
});

test('compareYears: 3 meses e ano até aqui, com a cobertura de cada ano', () => {
  const entries = [...fill('2025-10-10', '2025-12-31'), ...fill('2026-01-01', '2026-12-22')];
  const quarter = compareYears({ entries, today: '2026-12-22', kind: 'quarter' });
  assert.deepEqual(
    quarter.rows.map((r) => [r.year, r.from, r.to]),
    [
      [2025, '2025-10-01', '2025-12-22'],
      [2026, '2026-10-01', '2026-12-22'],
    ],
  );
  assert.equal(yearPeriodLabel(quarter), 'outubro a 22 de dezembro');
  assert.equal(quarter.ready, true);

  const ytd = compareYears({ entries, today: '2026-12-22', kind: 'ytd', month: 3 });
  assert.equal(ytd.month, 12); // no ano até aqui, o mês é sempre o de hoje
  assert.deepEqual(
    ytd.rows.map((r) => [r.year, r.from, r.to, r.comparable]),
    [
      [2025, '2025-01-01', '2025-12-22', false], // registros só a partir de outubro: 74 de 356 dias
      [2026, '2026-01-01', '2026-12-22', true],
    ],
  );
  assert.equal(ytd.change.comparable, false);
  assert.equal(ytd.change.diet, null);
  assert.equal(yearPeriodLabel(ytd), '1º de janeiro a 22 de dezembro');
});

test('compareYears: um mês que ainda não chegou neste ano fica só com os anos anteriores', () => {
  const entries = [...fill('2025-11-01', '2026-12-31'), ...fill('2027-01-01', '2027-03-18')];
  const december = compareYears({ entries, today: '2027-03-18', kind: 'month', month: 12 });
  assert.deepEqual(
    december.rows.map((r) => r.year),
    [2025, 2026],
  );
  assert.equal(december.latest.year, 2026);
  assert.equal(december.ready, true);
  // 29 de fevereiro num ano que não é bissexto: corta no dia 28.
  const leap = compareYears({
    entries: fill('2027-01-01', '2028-02-29'),
    today: '2028-02-29',
    kind: 'ytd',
  });
  assert.deepEqual(
    leap.rows.map((r) => r.to),
    ['2027-02-28', '2028-02-29'],
  );
});

test('compareYears: com um ano só, ainda não há comparação', () => {
  const entries = fill('2026-10-14', '2026-12-22');
  const months = buildMonths({ entries, today: '2026-12-22' });
  const result = compareYears({ entries, today: '2026-12-22' });
  assert.equal(result.ready, false);
  assert.equal(result.previous, null);
  assert.deepEqual(monthsInTwoYears(months, '2026-12-22'), []);
  assert.equal(yearComparisonStart(months), '2027-10');
  assert.equal(yearComparisonStart([]), null);
  assert.equal(compareYears({ entries: [], today: '2026-12-22' }).ready, false);
});

test('monthsInTwoYears: os meses com registros em dois anos, do mais recente para trás', () => {
  const entries = [...fill('2025-11-10', '2026-02-10'), ...fill('2026-11-01', '2027-01-20')];
  const months = buildMonths({ entries, today: '2027-01-20' });
  assert.deepEqual(monthsInTwoYears(months, '2027-01-20'), [1, 12, 11]);
});
