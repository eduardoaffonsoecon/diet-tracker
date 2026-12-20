import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from './dates.js';
import { bestStreak, buildInsights, formatDayRange, MAX_INSIGHTS, weekdayPattern } from './insights.js';

const entry = (date, fields = {}) => ({
  id: date,
  date,
  diet: true,
  exercise: null,
  exerciseMinutes: 0,
  sleepCategory: '',
  sleepOk: false,
  cheatMeal: false,
  cheatMealDesc: null,
  studied: false,
  studyHours: null,
  ...fields,
});

// n dias seguidos a partir de start; fields(i) define os campos de cada dia.
const days = (start, n, fields = () => ({})) =>
  Array.from({ length: n }, (_, i) => entry(addDays(start, i), fields(i, addDays(start, i))));

// "Hoje" bem depois dos dados: a tendência das últimas semanas fica sem amostra.
const FAR = '2027-12-31';

test('bestStreak sem registros', () => {
  assert.deepEqual(bestStreak([]), { length: 0, start: null, end: null });
  assert.deepEqual(bestStreak([entry('2026-01-01', { diet: false })]), { length: 0, start: null, end: null });
});

test('bestStreak para em dia sem dieta e em dia sem registro', () => {
  const entries = [
    entry('2026-01-01'),
    entry('2026-01-02'),
    entry('2026-01-03', { diet: false }),
    entry('2026-01-04'),
    entry('2026-01-05'),
    entry('2026-01-06'),
    // 07 sem registro
    entry('2026-01-08'),
    entry('2026-01-09'),
  ];
  assert.deepEqual(bestStreak(entries), { length: 3, start: '2026-01-04', end: '2026-01-06' });
});

test('bestStreak aceita registros fora de ordem e atravessa meses e anos', () => {
  const entries = days('2025-12-29', 6).reverse();
  assert.deepEqual(bestStreak(entries), { length: 6, start: '2025-12-29', end: '2026-01-03' });
});

test('bestStreak fica com a sequência mais recente em caso de empate', () => {
  const entries = [...days('2026-02-01', 3), entry('2026-02-04', { diet: false }), ...days('2026-02-05', 3)];
  assert.deepEqual(bestStreak(entries), { length: 3, start: '2026-02-05', end: '2026-02-07' });
});

test('weekdayPattern calcula o percentual de cada dia da semana', () => {
  // 2026-03-01 é domingo.
  const pattern = weekdayPattern([
    entry('2026-03-01'),
    entry('2026-03-08', { diet: false }),
    entry('2026-03-15'),
    entry('2026-03-07', { diet: false }),
  ]);
  assert.equal(pattern.length, 7);
  assert.deepEqual(pattern[0], { weekday: 0, name: 'domingo', total: 3, dietDays: 2, rate: 67 });
  assert.equal(pattern[6].rate, 0);
  assert.equal(pattern[1].rate, null);
});

test('formatDayRange', () => {
  const today = '2026-12-20';
  assert.equal(formatDayRange('2026-10-03', '2026-10-16', today), '3 a 16 de outubro');
  assert.equal(formatDayRange('2026-09-28', '2026-10-05', today), '28 de setembro a 5 de outubro');
  assert.equal(formatDayRange('2026-10-12', '2026-10-12', today), '12 de outubro');
  assert.equal(formatDayRange('2025-10-03', '2025-10-16', today), '3 a 16 de outubro de 2025');
  assert.equal(formatDayRange('2025-12-28', '2026-01-03', today), '28 de dezembro de 2025 a 3 de janeiro de 2026');
});

test('buildInsights compara a dieta nos dias com e sem exercício', () => {
  // 10 dias com exercício (9 na dieta) e 10 sem (5 na dieta).
  const entries = days('2026-03-01', 20, (i) => ({
    exerciseMinutes: i % 2 === 0 ? 45 : 0,
    exercise: i % 2 === 0 ? 'Caminhada' : null,
    diet: i % 2 === 0 ? i !== 0 : i % 4 === 1,
  }));
  const insights = buildInsights(entries, FAR);
  assert.deepEqual(
    insights.map((i) => i.text),
    ['Nos dias com exercício você cumpre a dieta 90% das vezes, contra 50% sem.'],
  );
  assert.equal(insights[0].id, 'exercise');
  assert.equal(insights[0].tone, 'positive');
  assert.equal(insights[0].score, 40);
});

test('buildInsights conta como dia de exercício o registro com minutos e sem tipo', () => {
  const entries = days('2026-03-01', 20, (i) => ({
    exerciseMinutes: i % 2 === 0 ? 45 : 0,
    exercise: i % 2 === 0 ? '' : null,
    diet: i % 2 === 0 ? i !== 0 : i % 4 === 1,
  }));
  assert.deepEqual(
    buildInsights(entries, FAR).map((i) => i.text),
    ['Nos dias com exercício você cumpre a dieta 90% das vezes, contra 50% sem.'],
  );
});

test('buildInsights exige amostra mínima em cada grupo', () => {
  // Só 4 dias com exercício.
  const entries = days('2026-03-01', 20, (i) => ({ exerciseMinutes: i < 4 ? 30 : 0, diet: i >= 4 && i % 2 === 0 }));
  assert.deepEqual(buildInsights(entries, FAR), []);
});

test('buildInsights ignora diferenças pequenas', () => {
  // Com estudo: 8 de 10 (80%); sem: 9 de 10 (90%). A diferença de 10 pontos já conta.
  const enough = days('2026-03-01', 20, (i) => ({ studied: i < 10, diet: i < 10 ? i < 8 : i < 19 }));
  assert.equal(buildInsights(enough, FAR).length, 1);
  // Com estudo: 9 de 10 (90%); sem: 9 de 11 (82%). Só 8 pontos.
  const tiny = days('2026-03-01', 21, (i) => ({ studied: i < 10, diet: i < 10 ? i < 9 : i < 19 }));
  assert.deepEqual(buildInsights(tiny, FAR), []);
});

test('buildInsights explica o sono da noite anterior e ignora sono não informado', () => {
  const entries = days('2026-03-01', 21, (i) => {
    if (i < 10) return { sleepCategory: '6-8h', sleepOk: true, diet: i < 9 };
    if (i < 15) return { sleepCategory: '<6h', sleepOk: false, diet: i < 12 };
    return { sleepCategory: '', sleepOk: false, diet: false }; // não entram na conta
  });
  const [insight, ...rest] = buildInsights(entries, FAR);
  assert.deepEqual(rest, []);
  assert.equal(insight.id, 'sleep');
  assert.equal(
    insight.text,
    'Depois de uma noite bem dormida (6h ou mais), você cumpre a dieta 90% das vezes, contra 40% após noites curtas.',
  );
});

test('buildInsights descreve com cuidado quando o hábito coincide com menos dieta', () => {
  const entries = days('2026-03-01', 20, (i) => ({
    studied: i < 10,
    studyHours: i < 10 ? '2-4h' : null,
    diet: i < 10 ? i < 5 : true,
  }));
  const [insight] = buildInsights(entries, FAR);
  assert.equal(insight.tone, 'attention');
  assert.match(insight.text, /^Nos dias de estudo a dieta fica em 50%, contra 100% nos outros\./);
});

test('buildInsights aponta o melhor e o pior dia da semana', () => {
  // 5 semanas a partir de um domingo; aos sábados a dieta falha 3 de 5 vezes, às terças nunca.
  const entries = days('2026-03-01', 35, (i, date) => {
    const weekday = new Date(`${date}T12:00:00`).getDay();
    return { diet: weekday === 6 ? i > 20 : weekday === 2 ? true : i % 3 !== 0 };
  });
  const weekday = buildInsights(entries, FAR).find((i) => i.id === 'weekday');
  assert.ok(weekday);
  assert.equal(weekday.best, 2);
  assert.equal(weekday.worst, 6);
  assert.match(
    weekday.text,
    /^Terça é o seu melhor dia, com 100% de dieta cumprida; sábado é o mais desafiador, com 40%\.$/,
  );
});

test('buildInsights compara as últimas 2 semanas com as 2 anteriores', () => {
  const today = '2026-04-28';
  // 14 dias anteriores com metade na dieta; últimos 14 (até hoje) com 13 na dieta.
  const previous = days(addDays(today, -27), 14, (i) => ({ diet: i % 2 === 0 }));
  const recent = days(addDays(today, -13), 14, (i) => ({ diet: i !== 3 }));
  const up = buildInsights([...previous, ...recent], today).find((i) => i.id === 'trend');
  assert.equal(up.direction, 'up');
  assert.equal(
    up.text,
    'Nas últimas 2 semanas você cumpriu a dieta em 93% dos dias, contra 50% nas 2 anteriores. Continue assim!',
  );

  const down = buildInsights(
    [...days(addDays(today, -27), 14), ...days(addDays(today, -13), 14, (i) => ({ diet: i < 7 }))],
    today,
  ).find((i) => i.id === 'trend');
  assert.equal(down.direction, 'down');
  assert.match(down.text, /a dieta ficou em 50% dos dias, contra 100% nas 2 anteriores/);

  // Com hoje distante, as janelas ficam vazias e não há tendência.
  assert.equal(
    buildInsights([...previous, ...recent], FAR).find((i) => i.id === 'trend'),
    undefined,
  );
});

test('buildInsights ordena pela diferença e mostra no máximo 4', () => {
  const today = '2026-04-28';
  // 28 dias: exercício nos pares, estudo nos múltiplos de 3, sono bom até o dia 20.
  const entries = days(addDays(today, -27), 28, (i) => ({
    exerciseMinutes: i % 2 === 0 ? 30 : 0,
    studied: i % 3 === 0,
    sleepCategory: i < 20 ? '6-8h' : '<6h',
    sleepOk: i < 20,
    diet: i < 14 ? i % 2 === 0 && i % 3 !== 0 : i % 5 !== 0,
  }));
  const insights = buildInsights(entries, today);
  assert.ok(insights.length <= MAX_INSIGHTS);
  for (let i = 1; i < insights.length; i++) assert.ok(insights[i - 1].score >= insights[i].score);
  assert.equal(new Set(insights.map((i) => i.id)).size, insights.length);
});

test('buildInsights sem dados suficientes devolve lista vazia', () => {
  assert.deepEqual(buildInsights([], FAR), []);
  assert.deepEqual(buildInsights(days('2026-03-01', 6), FAR), []);
});

// Passos por dia: `count(i)` define os passos do i-ésimo dia a partir de start.
const stepsFor = (start, n, count) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [addDays(start, i), { count: count(i) }]));

test('passos: compara a dieta nos dias com e sem a meta de passos', () => {
  // 6 dias na meta (todos na dieta) e 6 abaixo (metade na dieta).
  const entries = days('2026-05-01', 12, (i) => ({ diet: i < 6 || i % 2 === 0 }));
  const steps = stepsFor('2026-05-01', 12, (i) => (i < 6 ? 9000 + i : 3000));
  const insight = buildInsights(entries, FAR, { steps, stepGoal: 8000 }).find((x) => x.id === 'steps');
  assert.deepEqual(insight, {
    id: 'steps',
    tone: 'positive',
    text: 'Nos dias em que você bate a meta de passos, cumpre a dieta 100% das vezes, contra 50% nos outros.',
    score: 50,
  });

  // Ao contrário: a dieta vai melhor nos dias abaixo da meta.
  const reversed = stepsFor('2026-05-01', 12, (i) => (i < 6 ? 3000 : 9000));
  const attention = buildInsights(entries, FAR, { steps: reversed, stepGoal: 8000 }).find((x) => x.id === 'steps');
  assert.equal(attention.tone, 'attention');
  assert.equal(
    attention.text,
    'Mesmo nos dias abaixo da meta de passos você cumpre a dieta 100% das vezes, contra 50% quando bate a meta.',
  );
});

test('passos: só com amostra suficiente, diferença relevante e meta definida', () => {
  const entries = days('2026-05-01', 12, (i) => ({ diet: i < 6 || i % 2 === 0 }));
  const has = (steps, stepGoal = 8000, list = entries) =>
    buildInsights(list, FAR, { steps, stepGoal }).some((x) => x.id === 'steps');

  assert.equal(has(stepsFor('2026-05-01', 12, (i) => (i < 6 ? 9000 : 3000))), true);
  // Sem passos, sem meta ou sem o argumento: nada muda nos destaques de antes.
  assert.equal(has({}), false);
  assert.equal(
    has(
      stepsFor('2026-05-01', 12, (i) => (i < 6 ? 9000 : 3000)),
      0,
    ),
    false,
  );
  assert.equal(
    buildInsights(entries, FAR).some((x) => x.id === 'steps'),
    false,
  );
  // Só 4 dias com passos abaixo da meta: amostra pequena.
  assert.equal(has(stepsFor('2026-05-01', 10, (i) => (i < 6 ? 9000 : 3000))), false);
  // Dias sem registro não contam, mesmo com passos.
  assert.equal(
    has(
      stepsFor('2026-05-01', 12, (i) => (i < 6 ? 9000 : 3000)),
      8000,
      entries.slice(0, 9),
    ),
    false,
  );
  // Diferença pequena (todos na dieta).
  const allDiet = days('2026-05-01', 12);
  assert.equal(
    has(
      stepsFor('2026-05-01', 12, (i) => (i < 6 ? 9000 : 3000)),
      8000,
      allDiet,
    ),
    false,
  );
});
