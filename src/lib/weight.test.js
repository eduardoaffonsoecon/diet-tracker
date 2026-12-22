import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dayNumber,
  dayTicks,
  formatWeight,
  formatWeightChange,
  fromDayNumber,
  hasWeight,
  lastWeightBefore,
  parseWeightInput,
  sanitizeWeightInput,
  weightAxis,
  weightCadence,
  weightError,
  weightReport,
  weightSeries,
  weightSummary,
  weightToInput,
  weightTrend,
} from './weight.js';

const entry = (date, weight, fields = {}) => ({
  id: date,
  date,
  diet: true,
  ...(weight !== undefined && { weight }),
  ...fields,
});

test('parseWeightInput aceita vírgula ou ponto e arredonda para 1 casa', () => {
  assert.equal(parseWeightInput('82,4'), 82.4);
  assert.equal(parseWeightInput('82.4'), 82.4);
  assert.equal(parseWeightInput(' 82 '), 82);
  assert.equal(parseWeightInput('82,'), 82);
  assert.equal(parseWeightInput('82,45'), 82.5);
  assert.equal(parseWeightInput(''), null);
  assert.equal(parseWeightInput('   '), null);
  assert.ok(Number.isNaN(parseWeightInput(',')));
  assert.ok(Number.isNaN(parseWeightInput('82kg')));
  assert.ok(Number.isNaN(parseWeightInput('8,2,4')));
});

test('sanitizeWeightInput limita a 3 dígitos inteiros, 1 casa e um separador', () => {
  assert.equal(sanitizeWeightInput('82.4'), '82,4');
  assert.equal(sanitizeWeightInput('82,45'), '82,4');
  assert.equal(sanitizeWeightInput('82.45 kg'), '82,4');
  assert.equal(sanitizeWeightInput('1000'), '100');
  assert.equal(sanitizeWeightInput('8,2,4'), '8,2');
  assert.equal(sanitizeWeightInput('abc'), '');
  assert.equal(sanitizeWeightInput(','), ',');
  assert.equal(sanitizeWeightInput(''), '');
});

test('weightError aceita vazio e a faixa de 30 a 300 kg', () => {
  assert.equal(weightError(''), null);
  assert.equal(weightError('30'), null);
  assert.equal(weightError('300,0'), null);
  assert.equal(weightError('82,4'), null);
  assert.equal(weightError('29,9'), 'O peso deve ficar entre 30 e 300 kg.');
  assert.equal(weightError('300,1'), 'O peso deve ficar entre 30 e 300 kg.');
  assert.equal(weightError(','), 'O peso deve ficar entre 30 e 300 kg.');
});

test('formatação no padrão pt-BR', () => {
  assert.equal(formatWeight(82.4), '82,4');
  assert.equal(formatWeight(82), '82,0');
  assert.equal(formatWeight(105.25), '105,3');
  assert.equal(formatWeightChange(-1.8), '−1,8');
  assert.equal(formatWeightChange(0.6), '+0,6');
  assert.equal(formatWeightChange(0.04), '0,0');
  assert.equal(formatWeightChange(-0.3000000000000007), '−0,3');
  assert.equal(weightToInput(82), '82');
  assert.equal(weightToInput(82.4), '82,4');
  assert.equal(weightToInput(undefined), '');
});

test('hasWeight ignora registros antigos e valores inválidos', () => {
  assert.equal(hasWeight(entry('2026-01-01', 80)), true);
  assert.equal(hasWeight(entry('2026-01-01')), false);
  assert.equal(hasWeight(entry('2026-01-01', null)), false);
  assert.equal(hasWeight(entry('2026-01-01', '80')), false);
  assert.equal(hasWeight(entry('2026-01-01', 0)), false);
  assert.equal(hasWeight(undefined), false);
});

test('lastWeightBefore pega o peso mais recente antes da data, fora de ordem também', () => {
  const entries = [entry('2026-01-05', 81), entry('2026-01-02', 82), entry('2026-01-07'), entry('2026-01-08', 80)];
  assert.deepEqual(lastWeightBefore(entries, '2026-01-08'), { date: '2026-01-05', weight: 81 });
  assert.deepEqual(lastWeightBefore(entries, '2026-01-05'), { date: '2026-01-02', weight: 82 });
  assert.equal(lastWeightBefore(entries, '2026-01-02'), null);
  assert.equal(lastWeightBefore([], '2026-01-02'), null);
  assert.deepEqual(lastWeightBefore(new Map(entries.map((e) => [e.date, e])).values(), '2026-01-09'), {
    date: '2026-01-08',
    weight: 80,
  });
});

test('dayNumber e fromDayNumber são inversos, inclusive na virada do horário de verão', () => {
  for (const iso of ['2026-01-01', '2026-02-28', '2026-03-08', '2026-11-01', '2024-02-29']) {
    assert.equal(fromDayNumber(dayNumber(iso)), iso);
  }
  assert.equal(dayNumber('2026-01-02') - dayNumber('2026-01-01'), 1);
  assert.equal(dayNumber('2026-03-01') - dayNumber('2026-02-28'), 1);
});

test('weightSeries ordena por data e calcula a média móvel de 7 dias corridos', () => {
  const points = weightSeries([
    entry('2026-01-08', 80),
    entry('2026-01-01', 84),
    entry('2026-01-02'), // sem peso: não entra
    entry('2026-01-03', 82),
    entry('2026-01-07', 81),
    entry('2026-01-20', 79),
  ]);
  assert.deepEqual(
    points.map((p) => [p.date, p.weight, p.average]),
    [
      ['2026-01-01', 84, 84],
      ['2026-01-03', 82, 83],
      ['2026-01-07', 81, 82.33], // 01, 03 e 07 estão na janela de 01 a 07
      ['2026-01-08', 80, 81], // a janela de 02 a 08 já não inclui o dia 01
      ['2026-01-20', 79, 79], // sem pesagens na semana anterior
    ],
  );
  assert.deepEqual(weightSeries([entry('2026-01-01')]), []);
});

test('weightSummary: atual, variação, mínimo e máximo (empate fica com o mais recente)', () => {
  const summary = weightSummary(
    weightSeries([
      entry('2026-01-01', 84.2),
      entry('2026-01-02', 83),
      entry('2026-01-03', 84.2),
      entry('2026-01-04', 82.4),
    ]),
  );
  assert.equal(summary.count, 4);
  assert.equal(summary.current.weight, 82.4);
  assert.equal(summary.first.date, '2026-01-01');
  assert.equal(summary.change, -1.8);
  assert.deepEqual([summary.min.date, summary.min.weight], ['2026-01-04', 82.4]);
  assert.deepEqual([summary.max.date, summary.max.weight], ['2026-01-03', 84.2]);
  assert.equal(weightSummary([]), null);
});

test('weightReport recorta o período, mas a média considera pesagens anteriores a ele', () => {
  const all = [entry('2026-01-01', 90), entry('2026-01-05', 86), entry('2026-01-06'), entry('2026-01-07', 84)];
  const period = all.slice(2); // 06 e 07
  const { points, summary } = weightReport(all, period);
  assert.deepEqual(
    points.map((p) => [p.date, p.average]),
    [['2026-01-07', 86.67]],
  );
  assert.equal(summary.count, 1);
  assert.equal(summary.change, 0);
  assert.equal(weightReport(all, [entry('2026-01-06')]).summary, null);
});

// Pesagens em dias corridos a partir de 01/11/2026 (um domingo): [dia, peso].
const weighIns = (...pairs) =>
  weightSeries(pairs.map(([offset, weight]) => entry(fromDayNumber(dayNumber('2026-11-01') + offset), weight)));

test('weightCadence: diária quando a mediana do intervalo entre pesagens é de até 2 dias', () => {
  const kinds = (...offsets) => weightCadence(weighIns(...offsets.map((o) => [o, 80])));
  // Todo dia, com um ou outro dia pulado (como quem se pesa quase sempre).
  assert.deepEqual(kinds(0, 1, 2, 4, 5, 6, 9, 10), { kind: 'daily', medianGap: 1 });
  // Dia sim, dia não: a janela de 7 dias ainda tem 3 ou 4 pesagens.
  assert.deepEqual(kinds(0, 2, 4, 6, 8), { kind: 'daily', medianGap: 2 });
  // A cada 3 dias ou mais já é espaçada.
  assert.deepEqual(kinds(0, 3, 6, 9), { kind: 'sparse', medianGap: 3 });
  // Semanal, mesmo com uma pesagem extra no meio de uma semana.
  assert.deepEqual(kinds(0, 7, 14, 21, 28), { kind: 'sparse', medianGap: 7 });
  assert.deepEqual(kinds(0, 7, 10, 14, 21, 28), { kind: 'sparse', medianGap: 7 });
  // Quantidade par de intervalos: média dos dois do meio (1 e 7 → 4).
  assert.deepEqual(kinds(0, 1, 8), { kind: 'sparse', medianGap: 4 });
  assert.deepEqual(kinds(0, 1, 2, 9, 16), { kind: 'sparse', medianGap: 4 });
  // Histórico diário que virou semanal: enquanto as diárias são maioria no período, vale "diária".
  assert.equal(kinds(0, 1, 2, 3, 4, 5, 6, 13, 20).kind, 'daily');
  assert.equal(kinds(0, 1, 2, 9, 16, 23, 30).kind, 'sparse');
  // Duas pesagens: um intervalo só.
  assert.deepEqual(kinds(0, 1), { kind: 'daily', medianGap: 1 });
  assert.deepEqual(kinds(0, 7), { kind: 'sparse', medianGap: 7 });
  // Sem intervalo para medir.
  assert.deepEqual(kinds(0), { kind: 'sparse', medianGap: null });
  assert.deepEqual(weightCadence([]), { kind: 'sparse', medianGap: null });
});

test('weightTrend: reta de mínimos quadrados, a partir de 3 pesagens em 2 semanas', () => {
  // Queda constante de 0,5 kg por semana: a reta passa pelos pontos.
  const steady = weighIns([0, 84], [7, 83.5], [14, 83], [21, 82.5]);
  const trend = weightTrend(steady);
  assert.equal(trend.perWeek, -0.5);
  assert.ok(Math.abs(trend.perDay + 0.5 / 7) < 1e-9);
  assert.deepEqual(
    steady.map((p) => trend.at(p.day)),
    [84, 83.5, 83, 82.5],
  );
  // Subindo, e com intervalos irregulares.
  assert.equal(weightTrend(weighIns([0, 80], [3, 80.3], [14, 81.4])).perWeek, 0.7);
  // Uma pesagem fora da curva no fim pesa menos do que em "última menos primeira" (−0,2 por semana).
  const noisy = weighIns([0, 84], [7, 83.5], [14, 83], [21, 82.5], [28, 83.2]);
  assert.equal(weightTrend(noisy).perWeek, -0.3);
  assert.equal(weightTrend(noisy).at(noisy[0].day), 83.76);
  // Peso parado: ritmo zero (e não -0).
  assert.equal(Object.is(weightTrend(weighIns([0, 80], [7, 80], [14, 80])).perWeek, 0), true);

  // Pouco para falar em ritmo: menos de 3 pesagens ou menos de 14 dias entre a primeira e a última.
  assert.equal(weightTrend(weighIns([0, 84], [14, 83])), null);
  assert.equal(weightTrend(weighIns([0, 84], [7, 83.5], [13, 83])), null);
  assert.equal(weightTrend(weighIns([0, 84], [1, 83.9], [2, 83.8], [3, 83.7], [4, 83.6])), null);
  assert.notEqual(weightTrend(weighIns([0, 84], [7, 83.5], [14, 83])), null);
  assert.equal(weightTrend([]), null);
});

test('weightReport com pesagens semanais: variação desde a anterior, ritmo e tendência', () => {
  const all = [
    entry('2026-11-01', 84.6),
    entry('2026-11-08', 84),
    entry('2026-11-09'), // dias sem peso não mudam nada
    entry('2026-11-15', 83.5),
    entry('2026-11-22', 83),
    entry('2026-11-29', 82.5),
  ];
  // Período com as 4 últimas pesagens: a anterior à atual está nele.
  const { points, summary, cadence } = weightReport(all, all.slice(1));
  assert.deepEqual(cadence, { kind: 'sparse', medianGap: 7 });
  assert.equal(summary.count, 4);
  assert.equal(summary.change, -1.5);
  assert.deepEqual([summary.previous.date, summary.previous.weight], ['2026-11-22', 83]);
  assert.equal(summary.sincePrevious, -0.5);
  assert.equal(summary.pace, -0.5);
  assert.equal(summary.paceNeeds, null);
  // Cadência semanal: cada ponto leva o peso na reta de tendência (a média de 7 dias, sozinha,
  // repetiria o próprio peso).
  assert.deepEqual(
    points.map((p) => [p.date, p.weight, p.trend, p.average]),
    [
      ['2026-11-08', 84, 84, 84],
      ['2026-11-15', 83.5, 83.5, 83.5],
      ['2026-11-22', 83, 83, 83],
      ['2026-11-29', 82.5, 82.5, 82.5],
    ],
  );

  // Período de 14 dias: 2 pesagens, sem ritmo ali, mas o histórico já daria um.
  const twoWeeks = weightReport(all, all.slice(4));
  assert.equal(twoWeeks.summary.count, 2);
  assert.equal(twoWeeks.summary.pace, null);
  assert.equal(twoWeeks.summary.paceNeeds, 'period');
  assert.equal(twoWeeks.summary.sincePrevious, -0.5);
  assert.equal(twoWeeks.points[0].trend, undefined);

  // Período de 7 dias: uma pesagem só, e a anterior é de antes do período.
  const oneWeek = weightReport(all, all.slice(5));
  assert.equal(oneWeek.summary.count, 1);
  assert.equal(oneWeek.summary.change, 0);
  assert.deepEqual([oneWeek.summary.previous.date, oneWeek.summary.sincePrevious], ['2026-11-22', -0.5]);
  assert.deepEqual(oneWeek.cadence, { kind: 'sparse', medianGap: null });
});

test('weightReport: sem pesagem anterior e o que falta para o ritmo', () => {
  // Primeira pesagem de todas.
  const first = weightReport([entry('2026-11-01', 84)], [entry('2026-11-01', 84)]);
  assert.equal(first.summary.previous, null);
  assert.equal(first.summary.sincePrevious, null);
  assert.equal(first.summary.pace, null);
  assert.equal(first.summary.paceNeeds, 'count');
  // Três pesagens em menos de 2 semanas.
  const short = [entry('2026-11-01', 84), entry('2026-11-08', 83.6), entry('2026-11-12', 83.5)];
  const { summary } = weightReport(short, short);
  assert.equal(summary.pace, null);
  assert.equal(summary.paceNeeds, 'span');
  assert.deepEqual([summary.previous.date, summary.sincePrevious], ['2026-11-08', -0.1]);
});

test('weightReport com pesagens quase diárias mantém a média móvel e ganha o ritmo', () => {
  const all = Array.from({ length: 21 }, (_, i) =>
    entry(fromDayNumber(dayNumber('2026-11-01') + i), i % 5 === 3 ? undefined : 84 - i * 0.1),
  );
  const { points, summary, cadence } = weightReport(all, all);
  assert.equal(cadence.kind, 'daily');
  assert.equal(cadence.medianGap, 1);
  // Sem reta de tendência nos pontos: o contexto da linha continua sendo a média de 7 dias.
  assert.equal(
    points.every((p) => p.trend === undefined && typeof p.average === 'number'),
    true,
  );
  assert.equal(summary.pace, -0.7);
  assert.equal(summary.sincePrevious, -0.1);
  assert.equal(summary.previous.date, '2026-11-20');
});

test('weightAxis usa kg inteiros com passo redondo', () => {
  const axis = weightAxis([
    { weight: 81.9, average: 82.3 },
    { weight: 84.6, average: 84.1 },
  ]);
  assert.deepEqual(axis, { domain: [81, 85], ticks: [81, 82, 83, 84, 85] });

  const flat = weightAxis([{ weight: 82, average: 82 }]);
  assert.deepEqual(flat.domain, [81, 83]);

  const wide = weightAxis([{ weight: 69.8 }, { weight: 90.4 }]);
  assert.equal(wide.ticks.length <= 6, true);
  assert.equal(wide.domain[0] <= 69.6 && wide.domain[1] >= 90.6, true);
  assert.equal((wide.ticks[1] - wide.ticks[0]) % 5, 0);

  // Só as séries desenhadas contam: com a tendência no lugar da média, ou só o peso.
  const points = [
    { weight: 83.9, average: 86.5, trend: 84.4 },
    { weight: 82.6, average: 82.6, trend: 82.1 },
  ];
  assert.deepEqual(weightAxis(points, ['weight', 'trend']).domain, [81, 85]);
  assert.deepEqual(weightAxis(points, ['weight']).domain, [82, 85]);
  assert.deepEqual(weightAxis(points).domain, [82, 87]);
});

test('dayTicks distribui as datas e não repete marcas', () => {
  assert.deepEqual(dayTicks(100, 112), [100, 104, 108, 112]);
  assert.deepEqual(dayTicks(100, 101), [100, 101]);
  assert.deepEqual(dayTicks(100, 102), [100, 101, 102]);
  assert.deepEqual(dayTicks(100, 100), [100]);
});
