import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from './dates.js';
import { buildNutritionReport, defaultPdfRange, nutritionFileName } from './nutrition-report.js';
import { buildNutritionPages } from './pdf/nutrition-pages.js';
import { PAGE_HEIGHT, PAGE_WIDTH } from './pdf/page.js';
import { textWidth } from './pdf/text.js';

const TODAY = '2026-12-25'; // sexta
const SETTINGS = { cheatLimitPerWeek: 2, stepGoal: 8000, weightGoal: { target: 78 } };

const entry = (date, fields = {}) => ({
  id: date,
  date,
  diet: true,
  exercise: 'Caminhada',
  exerciseMinutes: 45,
  sleepCategory: '6-8h',
  sleepOk: true,
  cheatMeal: false,
  studied: false,
  ...fields,
});

const isSaturday = (date) => new Date(`${date}T12:00:00`).getDay() === 6;

// `count` dias até hoje; os sábados saem da dieta, com sono curto, sem exercício e uma refeição livre.
const history = (count, extra = () => ({})) =>
  Array.from({ length: count }, (_, i) => {
    const date = addDays(TODAY, i - count + 1);
    const slip = {
      diet: false,
      cheatMeal: true,
      cheatMealDesc: 'Pizza e cerveja',
      sleepCategory: '<6h',
      exercise: null,
      exerciseMinutes: null,
      note: 'Muita ansiedade hoje',
    };
    return entry(date, { ...(isSaturday(date) ? slip : {}), ...extra(date, i) });
  });

const build = (entries, options = {}) =>
  buildNutritionReport({ entries, settings: SETTINGS, range: 60, today: TODAY, ...options });
const textsOf = (pages) => pages.flatMap((page) => page.ops.filter((op) => op.type === 'text').map((op) => op.text));

test('defaultPdfRange: o menor período com registros suficientes, a partir de 30 dias', () => {
  assert.equal(defaultPdfRange(history(40), TODAY), 30);
  assert.equal(defaultPdfRange([], TODAY), 'all');
  assert.equal(defaultPdfRange(history(5), TODAY), 'all');
  const old = Array.from({ length: 10 }, (_, i) => entry(addDays(TODAY, -45 - i)));
  assert.equal(defaultPdfRange(old, TODAY), 60);
});

test('aponta o dia mais difícil da semana, o que veio junto e o tema das anotações', () => {
  const report = build(history(60));
  assert.equal(report.stats.recorded, 60);
  assert.equal(report.worstWeekday.name, 'sábado');
  assert.equal(report.worstWeekday.missedRate, 100);
  const sleep = report.companions.find((c) => c.key === 'sleep');
  assert.deepEqual([sleep.offRate, sleep.keptRate], [100, 0]);
  assert.deepEqual(
    report.themes.map(({ key, count, offDiet }) => [key, count, offDiet]),
    [['stress', 8, 8]],
  );
  assert.deepEqual(report.cheats.foods, [
    { label: 'Cerveja', count: 8 },
    { label: 'Pizza', count: 8 },
  ]);
  assert.match(report.slips[0], /^8 dias fora da dieta, em 60 com registro\./);
  assert.ok(report.slips.some((text) => text.includes('8 de 8 sábados')));
  assert.ok(report.slips.length <= 4 && report.wins.length <= 4);
  assert.match(report.wins[0], /^Dieta cumprida em 52 de 60 dias com registro\./);
  assert.deepEqual(
    report.misses.map((row) => row.key),
    ['diet', 'sleep', 'exercise'],
  );
});

test('com poucos registros, não tira conclusão', () => {
  const report = build([entry('2026-12-24', { diet: false }), entry('2026-12-25')], { range: 'all' });
  assert.equal(report.worstWeekday, null);
  assert.deepEqual(report.companions, []);
  assert.deepEqual(report.themes, []);
  assert.deepEqual(report.wins, []);
  assert.equal(report.change, null);
  assert.ok(buildNutritionPages(report).length >= 1);
});

test('tudo certo no período: a coluna do que escapou diz isso', () => {
  const report = build(
    Array.from({ length: 30 }, (_, i) => entry(addDays(TODAY, -i))),
    { range: 30 },
  );
  assert.deepEqual(report.slips, []);
  assert.deepEqual(report.misses, []);
  assert.ok(textsOf(buildNutritionPages(report)).includes('Nada fora do combinado no período.'));
});

test('sem anotações: nada do que a pessoa escreveu no dia entra, mas os números não mudam', () => {
  const entries = history(60, (date, i) => (i % 9 === 0 ? { note: 'ZARABATANA com fome' } : {}));
  const notes = build(entries);
  const plain = build(entries, { includeNotes: false });
  assert.match(JSON.stringify(notes), /ZARABATANA/);
  assert.doesNotMatch(JSON.stringify(plain), /ZARABATANA|ansiedade/i);
  assert.deepEqual(plain.stats, notes.stats);
  assert.deepEqual([plain.notes, plain.themes], [[], []]);
  assert.doesNotMatch(textsOf(buildNutritionPages(plain)).join(' '), /ZARABATANA|ansiedade/i);
});

test('estudo e hábitos personalizados não entram no PDF', () => {
  const entries = history(30, () => ({ studied: true, studyHours: '>4h', habits: { hzarabat1: 7 } }));
  const report = build(entries, {
    range: 30,
    settings: { ...SETTINGS, habits: { hzarabat1: { name: 'Zarabatana', type: 'check', order: 1 } } },
  });
  assert.doesNotMatch(textsOf(buildNutritionPages(report)).join(' '), /estud|zarabat/i);
});

test('períodos longos trocam a tabela dos dias pela dos meses', () => {
  const short = build(history(100), { range: 90 });
  assert.equal(short.rows.length, 90);
  assert.equal(short.months, null);
  assert.equal(short.evolution.unit, 'week');
  const long = build(history(400), { range: 'all' });
  assert.equal(long.rows, null);
  assert.equal(long.months.length, 14);
  assert.equal(long.evolution.unit, 'month');
  assert.ok(long.calendar.length <= 53);
  assert.ok(long.cheats.shown.length <= 16);
});

test('batimentos, peso e medidas entram quando existem', () => {
  const entries = history(30, (date, i) =>
    i % 7 === 0 ? { weight: 82 - i / 10, measures: { waist: 94 - i / 10 } } : {},
  );
  const heart = {
    [TODAY]: {
      avg: 72,
      min: 50,
      max: 138,
      maxAt: '18:42',
      workouts: [{ type: 'walking', at: '18:20', minutes: 40, avg: 110, max: 138, maxAt: '18:42' }],
    },
    [addDays(TODAY, -1)]: { avg: 70, min: 48, max: 160, maxAt: '07:10' },
  };
  const report = build(entries, { range: 30, heart });
  const texts = textsOf(buildNutritionPages(report));
  assert.ok(texts.includes('Batimentos'));
  assert.ok(texts.includes('24/12 às 07:10'));
  assert.ok(texts.includes('Pico médio: Caminhada'));
  assert.ok(texts.includes('1 vez, até 138'));
  assert.ok(texts.includes('Cintura'));
  assert.ok(report.wins.some((text) => text.includes('mais perto da meta de 78,0 kg')));
  const without = textsOf(buildNutritionPages(build(history(30), { range: 30 })));
  for (const label of ['Batimentos', 'Cintura', 'Peso', 'Passos']) assert.ok(!without.includes(label), label);
});

test('nada sai das margens da página, mesmo com textos enormes', () => {
  const huge = 'palavra '.repeat(80);
  const entries = history(90, (date, i) => ({
    note: i % 3 ? huge : 'x'.repeat(280),
    ...(i % 5 === 0 ? { cheatMeal: true, cheatMealDesc: huge } : {}),
    ...(i % 4 === 0 ? { exercise: `Treino ${huge}` } : {}),
    weight: 82,
  }));
  for (const range of [14, 90, 'all']) {
    const pages = buildNutritionPages(build(entries, { range }));
    pages.forEach((page, n) => {
      for (const op of page.ops) {
        if (op.type !== 'text') continue;
        const right = op.x + textWidth(op.text, op.size, op.weight, op.spacing);
        assert.ok(
          op.x >= 30 && right <= PAGE_WIDTH - 30,
          `página ${n + 1}: "${op.text.slice(0, 40)}" ${op.x} ${right}`,
        );
        assert.ok(op.y > 0 && op.y < PAGE_HEIGHT - 10);
        if (op.y > PAGE_HEIGHT - 44) assert.equal(Math.round(op.y), PAGE_HEIGHT - 26, op.text); // só o rodapé
      }
    });
    assert.ok(textsOf(pages).includes(`${pages.length} de ${pages.length}`));
  }
});

test('o nome do arquivo diz o período', () => {
  assert.equal(nutritionFileName(build(history(60), { range: 30 })), 'aureo-nutricionista-2026-11-26-a-2026-12-25.pdf');
});
