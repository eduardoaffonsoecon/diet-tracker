import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toISODate } from './dates.js';
import {
  DAYS_PER_MONTH,
  allTime,
  countBetween,
  countInYear,
  datesBetween,
  daysApart,
  daysInMonth,
  formatAverage,
  formatDay,
  formatDayList,
  formatSpan,
  gapStats,
  isLeapYear,
  monthCounts,
  monthDates,
  monthText,
  pluralDays,
  pluralWeeks,
  relativeDay,
  rhythm,
  sameDayInYear,
  selectableYears,
  shiftDays,
  topWeekdaysText,
  weekStart,
  weekStreaks,
  weekdayCounts,
  weekdayOf,
  weekdayText,
  yearHistory,
  yearOverYear,
  yearOverYearText,
  yearOverview,
  yearsOf,
} from './private-stats.js';

// n datas, uma a cada `step` dias a partir de `start`.
const every = (start, step, n) => Array.from({ length: n }, (_, i) => shiftDays(start, i * step));

test('dias da semana e semanas: domingo a sábado, em qualquer época', () => {
  assert.equal(weekdayOf('2026-01-01'), 4); // quinta-feira
  assert.equal(weekdayOf('2026-01-04'), 0); // domingo
  assert.equal(weekdayOf('2024-02-29'), 4); // quinta-feira (ano bissexto)
  assert.equal(weekdayOf('2000-01-01'), 6); // sábado
  assert.equal(weekdayOf('1969-12-31'), 3); // quarta-feira, antes de 1970
  assert.equal(weekdayOf('1970-01-01'), 4);

  // Sábado e domingo vizinhos ficam em semanas diferentes.
  assert.equal(weekStart('2026-01-03'), '2025-12-28');
  assert.equal(weekStart('2026-01-04'), '2026-01-04');
  assert.equal(weekStart('2026-01-10'), '2026-01-04');
  // A semana da virada do ano começa no ano anterior.
  assert.equal(weekStart('2026-01-01'), '2025-12-28');
  assert.equal(weekStart('2025-12-28'), '2025-12-28');
});

test('contas de dias atravessam meses, anos e o 29 de fevereiro', () => {
  assert.equal(shiftDays('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDays('2026-01-01', -1), '2025-12-31');
  assert.equal(shiftDays('2024-02-28', 1), '2024-02-29');
  assert.equal(shiftDays('2025-02-28', 1), '2025-03-01');
  assert.equal(daysApart('2026-03-02', '2026-03-05'), 3);
  assert.equal(daysApart('2025-12-31', '2026-01-01'), 1);
  assert.equal(daysApart('2024-01-01', '2025-01-01'), 366);
  assert.equal(daysApart('2025-01-01', '2026-01-01'), 365);
  assert.equal(daysApart('2026-03-05', '2026-03-05'), 0);
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2100), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2026, 12), 31);
});

test('as contas não dependem do fuso do aparelho', () => {
  const original = process.env.TZ;
  const results = ['America/Sao_Paulo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC'].map((zone) => {
    process.env.TZ = zone;
    return [
      weekStart('2026-03-08'),
      shiftDays('2026-03-08', 1),
      weekdayOf('2026-11-01'),
      daysApart('2026-02-20', '2026-03-10'),
    ];
  });
  if (original === undefined) delete process.env.TZ;
  else process.env.TZ = original;
  for (const result of results) assert.deepEqual(result, ['2026-03-08', '2026-03-09', 0, 18]);
});

test('a data local manda no ano: 22h30 de 31 de dezembro em Brasília ainda é o ano velho', () => {
  const original = process.env.TZ;
  process.env.TZ = 'America/Sao_Paulo';
  // 01:30 UTC de 1º de janeiro = 22:30 de 31 de dezembro em Brasília.
  const lateNight = toISODate(new Date('2026-01-01T01:30:00Z'));
  const afterMidnight = toISODate(new Date('2026-01-01T03:30:00Z'));
  if (original === undefined) delete process.env.TZ;
  else process.env.TZ = original;

  assert.equal(lateNight, '2025-12-31');
  assert.equal(afterMidnight, '2026-01-01');
  const dates = [lateNight, afterMidnight];
  assert.equal(countInYear(dates, 2025), 1);
  assert.equal(countInYear(dates, 2026), 1);
  assert.deepEqual(monthCounts(dates, 2025), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(monthCounts(dates, 2026), [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
});

test('contagem por ano e por mês, com o 29 de fevereiro', () => {
  const dates = ['2023-12-31', '2024-01-01', '2024-02-28', '2024-02-29', '2024-03-01', '2024-12-31', '2025-01-01'];
  assert.equal(countInYear(dates, 2024), 5);
  assert.equal(countInYear(dates, 2023), 1);
  assert.equal(countInYear(dates, 2025), 1);
  assert.equal(countInYear(dates, 2022), 0);
  assert.deepEqual(monthCounts(dates, 2024), [1, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(monthDates(dates, 2024)[1], ['2024-02-28', '2024-02-29']);
  assert.deepEqual(monthCounts([], 2024), Array(12).fill(0));
  assert.deepEqual(yearsOf(dates), [2023, 2024, 2025]);
  assert.deepEqual(yearsOf([]), []);
});

test('contagem entre duas datas conta as duas pontas', () => {
  const dates = ['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-15', '2026-02-01'];
  assert.equal(countBetween(dates, '2025-12-31', '2026-01-15'), 3);
  assert.equal(countBetween(dates, '2026-01-01', '2026-01-01'), 1);
  assert.equal(countBetween(dates, '2026-01-02', '2026-01-14'), 0);
  assert.equal(countBetween(dates, '2026-02-01', '2026-01-01'), 0); // início depois do fim
  assert.equal(countBetween([], '2026-01-01', '2026-12-31'), 0);
  assert.deepEqual(datesBetween(dates, '2025-12-31', '2026-01-01'), ['2025-12-31', '2026-01-01']);
});

test('distribuição pelos dias da semana, de domingo a sábado', () => {
  // 2026-03-01 é domingo.
  const dates = ['2026-03-01', '2026-03-06', '2026-03-07', '2026-03-08', '2026-03-13', '2026-03-14', '2026-03-21'];
  assert.deepEqual(weekdayCounts(dates), [2, 0, 0, 0, 0, 2, 3]);
  assert.deepEqual(weekdayCounts([]), [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(
    weekdayCounts(dates).reduce((a, b) => a + b),
    dates.length,
  );
});

test('sequência de semanas: sem dados e com um único dia', () => {
  assert.deepEqual(weekStreaks([]), { longest: null, current: null });
  assert.deepEqual(weekStreaks([], '2026-03-10'), { longest: null, current: null });
  assert.deepEqual(weekStreaks(['2026-03-11']).longest, { weeks: 1, from: '2026-03-08', to: '2026-03-14' });
});

test('sequência de semanas: semanas vizinhas contam, uma semana vazia quebra', () => {
  // Sábado 7/3 e domingo 8/3 são semanas diferentes, mas vizinhas.
  const dates = ['2026-03-07', '2026-03-08', '2026-03-20', '2026-04-08', '2026-04-12', '2026-04-25'];
  const { longest } = weekStreaks(dates);
  // Semanas de 1/3, 8/3 e 15/3 seguidas; depois a de 5/4, 12/4 e 19/4: empate, vale a mais recente.
  assert.deepEqual(longest, { weeks: 3, from: '2026-04-05', to: '2026-04-25' });

  // Vários dias na mesma semana contam uma semana só.
  assert.equal(weekStreaks(['2026-03-08', '2026-03-09', '2026-03-14']).longest.weeks, 1);
  // Sete dias de distância em semanas vizinhas: duas semanas seguidas.
  assert.equal(weekStreaks(['2026-03-14', '2026-03-15']).longest.weeks, 2);
  // Uma semana inteira sem nada no meio: duas sequências de uma semana.
  assert.equal(weekStreaks(['2026-03-07', '2026-03-15']).longest.weeks, 1);
});

test('sequência de semanas atravessa a virada do ano', () => {
  // Semana de 21/12, a de 28/12 (que termina em 3/1) e a de 4/1.
  const dates = ['2025-12-24', '2025-12-30', '2026-01-02', '2026-01-05'];
  assert.deepEqual(weekStreaks(dates).longest, { weeks: 3, from: '2025-12-21', to: '2026-01-10' });
  // Só com as datas de 2026, a semana da virada ainda conta (o dia 2/1 cai nela).
  assert.deepEqual(weekStreaks(dates.filter((d) => d.startsWith('2026'))).longest, {
    weeks: 2,
    from: '2025-12-28',
    to: '2026-01-10',
  });
});

test('sequência em curso: a semana atual, ainda sem dia marcado, não quebra', () => {
  const dates = ['2026-03-03', '2026-03-10', '2026-03-17'];
  // Hoje na semana do último dia marcado.
  assert.deepEqual(weekStreaks(dates, '2026-03-20').current, { weeks: 3, from: '2026-03-01', to: '2026-03-21' });
  // Hoje na semana seguinte, ainda sem nada: a sequência continua valendo.
  assert.equal(weekStreaks(dates, '2026-03-24').current.weeks, 3);
  // Duas semanas depois: acabou.
  assert.equal(weekStreaks(dates, '2026-03-29').current, null);
  assert.equal(weekStreaks(dates, '2026-04-20').current, null);
  // Sem "hoje", não há sequência em curso.
  assert.equal(weekStreaks(dates).current, null);
});

test('intervalos: o maior entre dias marcados e o atual', () => {
  assert.deepEqual(gapStats([]), { longest: null, current: null });
  assert.deepEqual(gapStats([], '2026-03-10'), { longest: null, current: null });
  assert.deepEqual(gapStats(['2026-03-02'], '2026-03-10'), {
    longest: null,
    current: { days: 8, since: '2026-03-02' },
  });

  const dates = ['2026-03-02', '2026-03-05', '2026-03-06', '2026-03-20', '2026-04-03'];
  const stats = gapStats(dates, '2026-04-03');
  // 6/3 → 20/3 e 20/3 → 3/4 têm 14 dias: vale o mais recente.
  assert.deepEqual(stats.longest, { days: 14, from: '2026-03-20', to: '2026-04-03' });
  assert.deepEqual(stats.current, { days: 0, since: '2026-04-03' });
  assert.deepEqual(gapStats(dates, '2026-04-10').current, { days: 7, since: '2026-04-03' });
  // Dias seguidos: intervalo de 1 dia.
  assert.equal(gapStats(['2026-03-05', '2026-03-06']).longest.days, 1);
  // Atravessa a virada do ano e o 29 de fevereiro.
  assert.equal(gapStats(['2025-12-30', '2026-01-02']).longest.days, 3);
  assert.equal(gapStats(['2024-02-28', '2024-03-01']).longest.days, 2);
});

test('intervalos ignoram datas depois de hoje', () => {
  const dates = ['2026-03-02', '2026-03-05', '2026-06-01'];
  const stats = gapStats(dates, '2026-03-10');
  assert.deepEqual(stats.longest, { days: 3, from: '2026-03-02', to: '2026-03-05' });
  assert.deepEqual(stats.current, { days: 5, since: '2026-03-05' });
});

test('ritmo: médias por semana e por mês no intervalo', () => {
  // 4 dias marcados em 28 dias corridos: 1 por semana.
  const dates = every('2026-03-01', 7, 4);
  const stats = rhythm(dates, '2026-03-01', '2026-03-28');
  assert.equal(stats.count, 4);
  assert.equal(stats.days, 28);
  assert.equal(stats.perWeek, 1);
  assert.equal(stats.perMonth, 4); // menos de um mês corrido vale como um mês

  // 8 dias marcados em 61 dias corridos (dois meses): ~0,9 por semana e ~4 por mês.
  const twoMonths = rhythm(every('2026-03-01', 7, 8), '2026-03-01', '2026-04-30');
  assert.equal(twoMonths.days, 61);
  assert.ok(Math.abs(twoMonths.perWeek - 8 / (61 / 7)) < 1e-9);
  assert.ok(Math.abs(twoMonths.perMonth - 8 / (61 / DAYS_PER_MONTH)) < 1e-9);
  assert.equal(formatAverage(twoMonths.perMonth), '4');

  // Ano inteiro (365 dias), 73 dias marcados: 1,4 por semana e ~6,1 por mês.
  const year = rhythm(every('2026-01-01', 5, 73), '2026-01-01', '2026-12-31');
  assert.equal(year.count, 73);
  assert.equal(year.days, 365);
  assert.equal(formatAverage(year.perWeek), '1,4');
  assert.equal(formatAverage(year.perMonth), '6,1');

  // Só os dias do intervalo contam.
  assert.equal(rhythm(['2026-02-28', '2026-03-01', '2026-03-29'], '2026-03-01', '2026-03-28').count, 1);
  // Um único dia marcado hoje: 1 por semana e 1 por mês, não 7 e 30.
  assert.deepEqual(rhythm(['2026-03-10'], '2026-03-10', '2026-03-10'), { count: 1, days: 1, perWeek: 1, perMonth: 1 });
  // Sem dias marcados e intervalo invertido.
  assert.deepEqual(rhythm([], '2026-01-01', '2026-01-31'), { count: 0, days: 31, perWeek: 0, perMonth: 0 });
  assert.equal(rhythm(['2026-03-10'], '2026-03-11', '2026-03-10'), null);
});

test('mesma data em outro ano: 29 de fevereiro vira 28', () => {
  assert.equal(sameDayInYear('2026-12-22', 2025), '2025-12-22');
  assert.equal(sameDayInYear('2024-02-29', 2023), '2023-02-28');
  assert.equal(sameDayInYear('2024-02-29', 2020), '2020-02-29');
  assert.equal(sameDayInYear('2026-12-31', 2025), '2025-12-31');
});

test('ano a ano: mesmo período, de 1º de janeiro à mesma data', () => {
  const dates = [
    '2025-01-10',
    '2025-03-05',
    '2025-06-20',
    '2025-06-21', // depois do corte: não entra na comparação
    '2025-11-02',
    '2026-01-03',
    '2026-02-14',
    '2026-04-01',
    '2026-06-20',
  ];
  const comparison = yearOverYear(dates, 2026, '2026-06-20');
  assert.deepEqual(comparison, {
    year: 2026,
    previousYear: 2025,
    from: '2026-01-01',
    to: '2026-06-20',
    previousFrom: '2025-01-01',
    previousTo: '2025-06-20',
    current: 4,
    previous: 3,
    diff: 1,
    fullYear: false,
  });
  assert.equal(yearOverYearText(comparison), '1 dia a mais que no mesmo período de 2025');

  // Um ano que já terminou é comparado inteiro.
  const past = yearOverYear(dates, 2025, '2026-06-20');
  assert.equal(past, null); // nada em 2024
  const full = yearOverYear([...dates, '2024-05-05'].sort(), 2025, '2026-06-20');
  assert.deepEqual(
    [full.from, full.to, full.previousFrom, full.previousTo, full.current, full.previous, full.diff, full.fullYear],
    ['2025-01-01', '2025-12-31', '2024-01-01', '2024-12-31', 5, 1, 4, true],
  );
  assert.equal(yearOverYearText(full), '4 dias a mais que em 2024');
});

test('ano a ano: menos, igual, sem dados e ano futuro', () => {
  const dates = ['2025-01-10', '2025-02-10', '2025-03-10', '2026-01-05'];
  const fewer = yearOverYear(dates, 2026, '2026-03-31');
  assert.equal(fewer.diff, -2);
  assert.equal(yearOverYearText(fewer), '2 dias a menos que no mesmo período de 2025');
  const same = yearOverYear(dates, 2026, '2026-01-20');
  assert.equal(same.diff, 0);
  assert.equal(yearOverYearText(same), 'O mesmo número de dias que no mesmo período de 2025');

  assert.equal(yearOverYear(['2026-01-05'], 2026, '2026-03-31'), null); // nada no ano anterior
  assert.equal(yearOverYear([], 2026, '2026-03-31'), null);
  assert.equal(yearOverYear(dates, 2027, '2026-03-31'), null); // ano futuro
});

test('ano a ano em 29 de fevereiro: o ano anterior vai até 28', () => {
  const dates = ['2023-02-28', '2023-03-01', '2024-02-29'];
  const comparison = yearOverYear(dates, 2024, '2024-02-29');
  assert.equal(comparison.previousTo, '2023-02-28');
  assert.equal(comparison.previous, 1);
  assert.equal(comparison.current, 1);
});

test('desde o início: total, primeira e última data, sem contar o futuro', () => {
  assert.deepEqual(allTime([], '2026-03-10'), { total: 0, first: null, last: null, years: [] });
  assert.deepEqual(allTime(['2024-02-29', '2025-07-01', '2026-03-09', '2026-09-01'], '2026-03-10'), {
    total: 3,
    first: '2024-02-29',
    last: '2026-03-09',
    years: [2024, 2025, 2026],
  });
});

test('resumo do ano: meses passados, o atual e os futuros', () => {
  const dates = ['2025-11-30', '2026-01-03', '2026-01-17', '2026-03-08', '2026-06-20', '2026-06-22', '2026-09-01'];
  const overview = yearOverview(dates, 2026, '2026-06-21');
  assert.equal(overview.count, 4); // 22/6 e 1/9 ainda não chegaram
  assert.deepEqual(
    overview.months.map((m) => m.count),
    [2, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0],
  );
  assert.deepEqual(
    overview.months.map((m) => m.state),
    ['past', 'past', 'past', 'past', 'past', 'current', 'future', 'future', 'future', 'future', 'future', 'future'],
  );
  assert.deepEqual(overview.months[0], {
    month: 1,
    name: 'janeiro',
    short: 'jan',
    count: 2,
    dates: ['2026-01-03', '2026-01-17'],
    state: 'past',
  });
  assert.equal(overview.max, 2);
  assert.equal(overview.first, '2026-01-03');
  assert.equal(overview.last, '2026-06-20');
  assert.equal(overview.isCurrentYear, true);
  // Há dias marcados antes deste ano: o período vai de 1º de janeiro até hoje.
  assert.deepEqual([overview.from, overview.to, overview.sinceFirst], ['2026-01-01', '2026-06-21', false]);
  assert.equal(overview.rhythm.count, 4);
  assert.equal(overview.rhythm.days, 172);
});

test('resumo do ano: as médias começam no primeiro dia marcado quando ele é deste ano', () => {
  const dates = ['2026-10-05', '2026-10-19', '2026-11-02', '2026-11-30'];
  const overview = yearOverview(dates, 2026, '2026-11-30');
  assert.deepEqual([overview.from, overview.to, overview.sinceFirst], ['2026-10-05', '2026-11-30', true]);
  assert.equal(overview.rhythm.days, 57);
  assert.equal(overview.rhythm.count, 4);
  assert.equal(formatAverage(overview.rhythm.perWeek), '0,5');

  // Ano que já terminou: o período vai até 31 de dezembro.
  const closed = yearOverview(dates, 2026, '2027-02-01');
  assert.deepEqual([closed.from, closed.to, closed.isCurrentYear], ['2026-10-05', '2026-12-31', false]);
  assert.ok(closed.months.every((m) => m.state === 'past'));
  // O ano seguinte, com dados antes dele: de 1º de janeiro até hoje, zerado.
  const next = yearOverview(dates, 2027, '2027-02-01');
  assert.deepEqual([next.count, next.from, next.to, next.rhythm.count], [0, '2027-01-01', '2027-02-01', 0]);
});

test('resumo do ano: sem dados, antes do primeiro dia marcado e ano futuro', () => {
  const empty = yearOverview([], 2026, '2026-06-21');
  assert.equal(empty.count, 0);
  assert.equal(empty.max, 0);
  assert.equal(empty.last, null);
  assert.deepEqual([empty.from, empty.to, empty.rhythm], [null, null, null]);

  const before = yearOverview(['2026-03-01'], 2025, '2026-06-21');
  assert.deepEqual([before.count, before.rhythm, before.from], [0, null, null]);
  assert.ok(before.months.every((m) => m.state === 'past'));

  const future = yearOverview(['2026-03-01'], 2027, '2026-06-21');
  assert.deepEqual([future.count, future.rhythm], [0, null]);
  assert.ok(future.months.every((m) => m.state === 'future'));
});

test('resumo do ano bissexto conta o 29 de fevereiro em fevereiro', () => {
  const overview = yearOverview(['2024-02-28', '2024-02-29', '2024-03-01'], 2024, '2024-12-31');
  assert.equal(overview.months[1].count, 2);
  assert.deepEqual(overview.months[1].dates, ['2024-02-28', '2024-02-29']);
  assert.equal(overview.rhythm.days, 308); // de 28/2 a 31/12 de um ano bissexto
});

test('histórico do ano junta tudo; sequência em curso e intervalo atual só no ano corrente', () => {
  const dates = ['2025-12-20', '2025-12-27', '2026-01-02', '2026-01-09', '2026-01-10', '2026-02-20'];
  const history = yearHistory(dates, 2026, '2026-02-25');
  assert.equal(history.count, 4);
  assert.deepEqual(history.weekdays, [0, 0, 0, 0, 0, 3, 1]);
  // Em 2026: semana de 28/12 (dia 2/1) e a de 4/1 (dias 9 e 10) seguidas; depois só a de 15/2.
  assert.deepEqual(history.streaks.longest, { weeks: 2, from: '2025-12-28', to: '2026-01-10' });
  assert.deepEqual(history.streaks.current, { weeks: 1, from: '2026-02-15', to: '2026-02-21' });
  assert.deepEqual(history.gaps.longest, { days: 41, from: '2026-01-10', to: '2026-02-20' });
  assert.deepEqual(history.gaps.current, { days: 5, since: '2026-02-20' });
  // Mesmo período de 2025 (1/1 a 25/2): nenhum dia; 2026 tem 4.
  assert.deepEqual([history.yearOverYear.current, history.yearOverYear.previous, history.yearOverYear.diff], [4, 0, 4]);
  assert.deepEqual(history.allTime, { total: 6, first: '2025-12-20', last: '2026-02-20', years: [2025, 2026] });

  const previous = yearHistory(dates, 2025, '2026-02-25');
  assert.equal(previous.count, 2);
  assert.equal(previous.streaks.current, null);
  assert.equal(previous.gaps.current, null);
  assert.deepEqual(previous.gaps.longest, { days: 7, from: '2025-12-20', to: '2025-12-27' });
  assert.equal(previous.yearOverYear, null);
});

test('histórico de um ano vazio não quebra', () => {
  const history = yearHistory([], 2026, '2026-02-25');
  assert.equal(history.count, 0);
  assert.deepEqual(history.weekdays, [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(history.streaks, { longest: null, current: null });
  assert.deepEqual(history.gaps, { longest: null, current: null });
  assert.equal(history.yearOverYear, null);
  assert.equal(history.allTime.total, 0);
});

test('anos do seletor: do primeiro ano com dados ao atual, sem pular os vazios', () => {
  assert.deepEqual(selectableYears([], '2026-06-21'), [2026]);
  assert.deepEqual(selectableYears(['2026-01-03'], '2026-06-21'), [2026]);
  assert.deepEqual(selectableYears(['2023-05-01', '2026-01-03'], '2026-06-21'), [2023, 2024, 2025, 2026]);
  // Datas futuras não criam anos.
  assert.deepEqual(selectableYears(['2026-01-03', '2027-01-01'], '2026-06-21'), [2026]);
  // Um ano a mais para trás, para marcar dias antigos.
  assert.deepEqual(selectableYears(['2025-05-01'], '2026-06-21', 1), [2024, 2025, 2026]);
  assert.deepEqual(selectableYears([], '2026-06-21', 1), [2025, 2026]);
});

test('textos: plural, datas por extenso e listas de dias', () => {
  assert.equal(pluralDays(1), '1 dia');
  assert.equal(pluralDays(0), '0 dias');
  assert.equal(pluralDays(37), '37 dias');
  assert.equal(pluralWeeks(1), '1 semana');
  assert.equal(pluralWeeks(5), '5 semanas');
  assert.equal(formatDay('2026-03-08'), '8 de março');
  assert.equal(formatDay('2026-12-22', true), '22 de dezembro de 2026');
  assert.equal(formatSpan('2026-03-02', '2026-03-09'), '2 a 9 de março');
  assert.equal(formatSpan('2026-03-28', '2026-04-05'), '28 de março a 5 de abril');
  assert.equal(formatSpan('2025-12-28', '2026-01-10'), '28 de dezembro de 2025 a 10 de janeiro de 2026');
  assert.equal(formatSpan('2026-03-02', '2026-03-02'), '2 de março');
  assert.equal(formatDayList(['2026-03-02', '2026-03-09', '2026-03-16', '2026-03-28']), '2, 9, 16 e 28');
  assert.equal(formatDayList(['2026-03-02', '2026-03-09']), '2 e 9');
  assert.equal(formatDayList(['2026-03-02']), '2');
  assert.equal(formatDayList([]), '');
  assert.equal(formatAverage(3.14), '3,1');
  assert.equal(formatAverage(2), '2');
});

test('"hoje", "ontem" e "há N dias"', () => {
  assert.equal(relativeDay('2026-03-10', '2026-03-10'), 'hoje');
  assert.equal(relativeDay('2026-03-09', '2026-03-10'), 'ontem');
  assert.equal(relativeDay('2026-03-08', '2026-03-10'), 'há 2 dias');
  assert.equal(relativeDay('2025-12-31', '2026-01-01'), 'ontem');
  assert.equal(relativeDay('2025-12-22', '2026-01-01'), 'há 10 dias');
});

test('meses e dias da semana por extenso', () => {
  const { months } = yearOverview(['2026-01-03', '2026-03-08', '2026-03-09', '2026-06-20'], 2026, '2026-06-21');
  assert.equal(monthText(months[0]), 'janeiro: 1 dia');
  assert.equal(monthText(months[1]), 'fevereiro: nenhum dia');
  assert.equal(monthText(months[2]), 'março: 2 dias');
  assert.equal(monthText(months[5]), 'junho: 1 dia até agora');
  assert.equal(monthText(months[6]), 'julho: mês futuro');
  assert.equal(weekdayText(6, 12), 'sábado: 12 dias');
  assert.equal(weekdayText(2, 0), 'terça-feira: nenhum dia');
  assert.equal(weekdayText(0, 1), 'domingo: 1 dia');
});

test('dias da semana mais comuns: um, empate e nenhum', () => {
  assert.equal(topWeekdaysText([1, 0, 0, 0, 0, 2, 5]), 'sábado');
  assert.equal(topWeekdaysText([0, 0, 0, 0, 0, 3, 3]), 'sexta-feira e sábado');
  assert.equal(topWeekdaysText([2, 0, 0, 2, 0, 2, 1]), 'domingo, quarta-feira e sexta-feira');
  assert.equal(topWeekdaysText([0, 0, 0, 0, 0, 0, 0]), null);
  assert.equal(topWeekdaysText([2, 2, 2, 2, 2, 2, 2]), null); // todos iguais: nenhum se destaca
});
