import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  HISTORY_METRICS,
  availableMetrics,
  collapseEmpty,
  formatHours,
  historyMetric,
  monthRows,
  yearRows,
} from './history-view.js';
import { buildMonths, compareYears } from './long-term.js';

const pad = (n) => String(n).padStart(2, '0');
// `total` dias de um mês; os primeiros `kept` com a dieta cumprida e exercício.
const month = (key, total, kept, extra = {}) =>
  Array.from({ length: total }, (_, i) => ({
    date: `${key}-${pad(i + 1)}`,
    diet: i < kept,
    exercise: i < kept ? 'Musculação' : null,
    exerciseMinutes: i < kept ? 45 : 0,
    sleepCategory: '6-8h',
    studied: false,
    cheatMeal: false,
    ...extra,
  }));

test('mês a mês: do mais recente para o mais antigo, com a barra e a variação de cada medida', () => {
  const months = buildMonths({
    entries: [...month('2026-04', 30, 15), ...month('2026-05', 31, 31), ...month('2026-06', 4, 1)],
    today: '2026-06-10',
  });
  const rows = monthRows(months, historyMetric('diet'));
  assert.deepEqual(
    rows.map(({ key, text, fill, change, solid }) => ({ key, text, fill, change, solid })),
    [
      // Junho tem 4 dias registrados: mostra o número, mas não compara.
      { key: '2026-06', text: '25%', fill: 0.25, change: null, solid: false },
      { key: '2026-05', text: '100%', fill: 1, change: '+50 p.p.', solid: true },
      { key: '2026-04', text: '50%', fill: 0.5, change: null, solid: true },
    ],
  );
  const exercise = monthRows(months, historyMetric('exercise'));
  assert.equal(exercise[1].text, '7,0/sem');
  assert.equal(exercise[1].change, '+3,5');
});

test('mês sem registro aparece vazio, sem barra nem variação', () => {
  const months = buildMonths({
    entries: [...month('2026-04', 30, 15), ...month('2026-06', 20, 5)],
    today: '2026-06-20',
  });
  const [, may] = monthRows(months, historyMetric('diet'));
  assert.deepEqual(may, {
    key: '2026-05',
    text: '—',
    fill: null,
    change: null,
    solid: false,
    inProgress: false,
    recorded: 0,
    days: 31,
  });
});

test('meses seguidos sem registro viram uma linha só', () => {
  const months = buildMonths({
    entries: [...month('2026-01', 31, 15), ...month('2026-05', 20, 5)],
    today: '2026-05-20',
  });
  const rows = collapseEmpty(monthRows(months, historyMetric('diet')));
  assert.deepEqual(
    rows.map((row) => (row.gap ? [row.from, row.to, row.count] : row.key)),
    ['2026-05', ['2026-02', '2026-04', 3], '2026-01'],
  );
});

test('um mês só com passos continua na lista', () => {
  const steps = Object.fromEntries(Array.from({ length: 28 }, (_, i) => [`2026-02-${pad(i + 1)}`, { count: 8000 }]));
  const months = buildMonths({
    entries: [...month('2026-01', 31, 15), ...month('2026-03', 20, 5)],
    steps,
    today: '2026-03-20',
  });
  const rows = collapseEmpty(monthRows(months, historyMetric('steps')));
  assert.equal(rows[1].text, '8.000');
});

test('passos são relativos ao maior mês e o peso não tem barra', () => {
  const steps = Object.fromEntries(
    Array.from({ length: 30 }, (_, i) => [`2026-04-${pad(i + 1)}`, { count: 5000 }]).concat(
      Array.from({ length: 31 }, (_, i) => [`2026-05-${pad(i + 1)}`, { count: 10000 }]),
    ),
  );
  const months = buildMonths({
    entries: [...month('2026-04', 30, 15, { weight: 84 }), ...month('2026-05', 31, 31, { weight: 82.5 })],
    steps,
    today: '2026-05-31',
  });
  const walked = monthRows(months, historyMetric('steps'));
  assert.deepEqual(
    walked.map((row) => [row.text, row.fill, row.change]),
    [
      ['10.000', 1, '+5.000'],
      ['5.000', 0.5, null],
    ],
  );
  const weighed = monthRows(months, historyMetric('weight'));
  assert.deepEqual(
    weighed.map((row) => [row.text, row.fill, row.change]),
    [
      ['82,5 kg', null, '−1,5 kg'],
      ['84,0 kg', null, null],
    ],
  );
});

test('só oferece as medidas que existem no histórico', () => {
  const months = buildMonths({ entries: month('2026-04', 30, 15), today: '2026-04-30' });
  const keys = availableMetrics(months).map((metric) => metric.key);
  assert.deepEqual(keys, ['diet', 'exercise', 'sleep', 'study', 'cheats']);
});

test('ano contra ano: uma linha por medida, com a variação', () => {
  const comparison = compareYears({
    entries: [...month('2025-05', 31, 0), ...month('2026-05', 31, 31, { weight: 80 })],
    today: '2026-05-31',
    kind: 'month',
  });
  const rows = yearRows(comparison);
  assert.deepEqual(rows[0], { key: 'diet', label: 'Dieta', previous: '0%', latest: '100%', change: '+100 p.p.' });
  assert.deepEqual(rows.at(-1), { key: 'weight', label: 'Peso médio', previous: '—', latest: '80,0 kg', change: null });
});

test('toda medida tem um texto para a falta de dados', () => {
  for (const metric of HISTORY_METRICS) assert.equal(metric.format(null), '—', metric.key);
});

test('horas de exercício', () => {
  assert.equal(formatHours(45), '45 min');
  assert.equal(formatHours(8880), '148 h');
});
