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
  weightError,
  weightReport,
  weightSeries,
  weightSummary,
  weightToInput,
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
});

test('dayTicks distribui as datas e não repete marcas', () => {
  assert.deepEqual(dayTicks(100, 112), [100, 104, 108, 112]);
  assert.deepEqual(dayTicks(100, 101), [100, 101]);
  assert.deepEqual(dayTicks(100, 102), [100, 101, 102]);
  assert.deepEqual(dayTicks(100, 100), [100]);
});
