import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from './dates.js';
import {
  buildPrintRows,
  buildReportSummary,
  formatSummaryText,
  reportPeriod,
  summaryAltText,
  summaryFileName,
  summaryParts,
} from './report-summary.js';
import { filterByRange, summarize } from './stats.js';

const TODAY = '2026-12-20'; // domingo

const entry = (date, fields = {}) => ({
  id: date,
  date,
  diet: true,
  exercise: null,
  exerciseMinutes: 0,
  sleepCategory: '6-8h',
  sleepOk: true,
  cheatMeal: false,
  cheatMealDesc: null,
  studied: false,
  studyHours: null,
  ...fields,
});

// 14 dias até ontem, com um buraco (dia 10), três dias fora da dieta e pesagens só aos domingos.
function fixture() {
  const entries = [];
  for (let i = 13; i >= 1; i--) {
    const date = addDays(TODAY, -i);
    if (date === '2026-12-10') continue;
    entries.push(
      entry(date, {
        diet: !['2026-12-08', '2026-12-12', '2026-12-16'].includes(date),
        exercise: i % 2 ? 'Caminhada' : null,
        exerciseMinutes: i % 2 ? 30 : 0,
        sleepCategory: i % 4 === 0 ? '<6h' : '6-8h',
        sleepOk: i % 4 !== 0,
        studied: i % 3 === 0,
        studyHours: i % 3 === 0 ? '2-4h' : null,
        cheatMeal: date === '2026-12-12' || date === '2026-12-16',
        cheatMealDesc: date === '2026-12-12' ? 'Pizza' : null,
      }),
    );
  }
  // Pesagem semanal (domingos), e uma anterior ao período para a média móvel.
  for (const e of entries) {
    if (e.date === '2026-12-13') e.weight = 83.4;
    if (e.date === '2026-12-19') e.note = 'Aniversário da Ana.\nSegurei no doce.';
  }
  entries.push(entry('2026-11-29', { weight: 84.1 }));
  entries.find((e) => e.date === '2026-12-07').weight = 84;
  // Fotos de progresso ficam só no aparelho: nunca entram no que é compartilhado.
  entries.find((e) => e.date === '2026-12-19').photos = { front: 'local://frente.jpg' };
  const steps = {
    '2026-12-18': { count: 9100 },
    '2026-12-19': { count: 6400 },
    '2026-12-20': { count: 8000 },
    '2026-11-01': { count: 20000 }, // fora do período
  };
  return { entries, steps };
}

const settings = { cheatLimitPerWeek: 1, stepGoal: 8000 };

test('reportPeriod: últimos N dias até hoje ou, em "Tudo", desde o primeiro registro', () => {
  const { entries } = fixture();
  assert.deepEqual(reportPeriod(entries, 14, TODAY), {
    from: '2026-12-07',
    to: TODAY,
    days: 14,
    label: '7 a 20 de dezembro',
    fullLabel: '7 a 20 de dezembro de 2026',
  });
  const all = reportPeriod(entries, 'all', TODAY);
  assert.equal(all.from, '2026-11-29');
  assert.equal(all.days, 22);
  assert.equal(all.label, '29 de novembro a 20 de dezembro');
  // Período que atravessa o ano: o rótulo já traz os anos.
  assert.equal(reportPeriod([], 7, '2027-01-03').fullLabel, '28 de dezembro de 2026 a 3 de janeiro de 2027');
});

test('buildReportSummary reaproveita as contas do relatório', () => {
  const { entries, steps } = fixture();
  const summary = buildReportSummary({ entries, steps, settings, range: 14, today: TODAY });
  const stats = summarize(filterByRange(entries, 14, TODAY));

  assert.equal(summary.recorded, 12);
  assert.equal(summary.recorded, stats.total);
  assert.deepEqual(
    summary.adherence.map((h) => [h.key, h.days, h.percent]),
    [
      ['diet', stats.dietDays, 75],
      ['sleep', stats.sleepOkDays, Math.round((stats.sleepOkDays / 12) * 100)],
      ['exercise', stats.exerciseDays, Math.round((stats.exerciseDays / 12) * 100)],
      ['study', stats.studyDays, Math.round((stats.studyDays / 12) * 100)],
    ],
  );
  // Sequência: 17 a 19 de dezembro (hoje sem registro conta a partir de ontem).
  assert.deepEqual(summary.streak, { current: 3, record: 3, recordLabel: '17 a 19 de dezembro' });
  assert.equal(summary.cheats.total, 2);
  assert.equal(summary.cheats.limit, 1);
  assert.equal(summary.cheats.weeks, 2);
  assert.equal(summary.cheats.weeksOk, 2);
  assert.equal(summary.exercise.days, stats.exerciseDays);
  assert.equal(summary.exercise.minutes, stats.exerciseDays * 30);
  assert.deepEqual(summary.steps, { days: 3, average: 7833, atGoal: 2, best: 9100, goal: 8000 });
  // Pesagens semanais: primeira e última do período, com a contagem.
  assert.deepEqual(summary.weight, { count: 2, first: 84, current: 83.4, change: -0.6 });
  assert.ok(summary.highlights.length <= 2);
});

test('sem passos nem pesagens no período, essas partes ficam de fora', () => {
  const { entries } = fixture();
  const plain = entries.map(({ weight, ...e }) => e); // eslint-disable-line no-unused-vars
  const summary = buildReportSummary({ entries: plain, steps: {}, settings, range: 7, today: TODAY });
  assert.equal(summary.steps, null);
  assert.equal(summary.weight, null);
  const text = formatSummaryText(summary);
  assert.doesNotMatch(text, /Passos|Peso/);
});

test('destaques: padrões automáticos primeiro; sem eles, fatos do período', () => {
  const { entries, steps } = fixture();
  const fourteen = buildReportSummary({ entries, steps, settings, range: 14, today: TODAY });
  assert.deepEqual(fourteen.insights, ['Nos dias com exercício você cumpre a dieta 100% das vezes, contra 40% sem.']);
  assert.deepEqual(fourteen.highlights, [
    fourteen.insights[0],
    'Recorde de 3 dias seguidos na dieta, de 17 a 19 de dezembro.',
  ]);

  // Em 7 dias não há amostra para comparar: os dois destaques são fatos.
  const seven = buildReportSummary({ entries, steps, settings, range: 7, today: TODAY });
  assert.deepEqual(seven.insights, []);
  assert.deepEqual(seven.highlights, [
    'Recorde de 3 dias seguidos na dieta, de 17 a 19 de dezembro.',
    '1 de 1 semana dentro do limite de 1 refeição livre por semana.',
  ]);
});

test('formatSummaryText: texto curto para o WhatsApp, com números em pt-BR', () => {
  const { entries, steps } = fixture();
  const summary = buildReportSummary({ entries, steps, settings, range: 14, today: TODAY });
  const text = formatSummaryText(summary);
  const lines = text.split('\n');
  assert.equal(lines[0], '*Resumo · 7 a 20 de dezembro*');
  assert.equal(lines[1], 'Áureo · 12 de 14 dias registrados');
  assert.ok(lines.includes('✅ Dieta: 75% (9 de 12 dias)'));
  assert.ok(lines.includes('🔥 Sequência: 3 dias seguidos na dieta (recorde: 3 dias)'));
  assert.ok(lines.includes('🍕 Refeições livres: 2 no período · média de 1 por semana (limite: 1 por semana)'));
  assert.ok(lines.includes('👟 Passos: média de 7.833 por dia · meta de 8.000 batida em 2 de 3 dias'));
  assert.ok(lines.includes('⚖️ Peso: 84,0 → 83,4 kg (−0,6 kg em 2 pesagens)'));
  assert.ok(lines.includes('💡 *Destaques*'));
  // Sem tabelas nem cabeçalhos de markdown; anotações e fotos ficam de fora.
  assert.doesNotMatch(text, /\||^#/m);
  assert.doesNotMatch(text, /Aniversário|frente\.jpg/);
});

test('medidas corporais: a última do período e a variação desde a primeira dele, no texto', () => {
  const { entries, steps } = fixture();
  // Sem medidas, o resumo e o texto ficam como sempre.
  const without = buildReportSummary({ entries, steps, settings, range: 14, today: TODAY });
  assert.equal(without.measures, null);
  assert.equal(summaryParts(without).measures, null);
  assert.doesNotMatch(formatSummaryText(without), /Medidas/);

  entries.find((e) => e.date === '2026-11-29').measures = { waist: 95, hip: 106 }; // antes do período
  entries.find((e) => e.date === '2026-12-07').measures = { waist: 93, hip: 104.5, arm: 35.5 };
  entries.find((e) => e.date === '2026-12-13').measures = { waist: 91.5, hip: 104.5 };
  const summary = buildReportSummary({ entries, steps, settings, range: 14, today: TODAY });
  assert.deepEqual(summary.measures, [
    { key: 'waist', label: 'Cintura', value: 91.5, date: '2026-12-13', change: -1.5, since: '2026-12-07', count: 2 },
    { key: 'hip', label: 'Quadril', value: 104.5, date: '2026-12-13', change: 0, since: '2026-12-07', count: 2 },
    { key: 'arm', label: 'Braço', value: 35.5, date: '2026-12-07', change: null, since: null, count: 1 },
  ]);
  const text = formatSummaryText(summary);
  const lines = text.split('\n');
  const line = '📏 Medidas: cintura 91,5 cm (−1,5) · quadril 104,5 cm (0,0) · braço 35,5 cm';
  assert.ok(lines.includes(line), text);
  // Logo depois do peso e antes dos destaques.
  assert.equal(lines.indexOf(line), lines.findIndex((l) => l.startsWith('⚖️ Peso')) + 1);
  // A imagem não mostra as medidas, então a descrição dela também não.
  assert.doesNotMatch(summaryAltText(summary), /cintura/i);
});

test('summaryAltText descreve os números da imagem', () => {
  const { entries, steps } = fixture();
  const summary = buildReportSummary({ entries, steps, settings, range: 14, today: TODAY });
  const alt = summaryAltText(summary);
  for (const part of ['7 a 20 de dezembro', 'dieta 75%', 'recorde de 3 dias', '7.833', '−0,6 kg', '2 pesagens']) {
    assert.ok(alt.includes(part), `${part} em: ${alt}`);
  }
  assert.ok(alt.endsWith('.'));
  assert.doesNotMatch(alt, /\.\./);
});

test('summaryFileName usa o período', () => {
  const { entries } = fixture();
  const summary = buildReportSummary({ entries, range: 7, today: TODAY });
  assert.equal(summaryFileName(summary), 'resumo-diet-tracker-2026-12-14-a-2026-12-20.png');
});

test('buildPrintRows: um dia por linha, inclusive os sem registro', () => {
  const { entries, steps } = fixture();
  const period = reportPeriod(entries, 14, TODAY);
  const rows = buildPrintRows(entries, steps, period);
  assert.equal(rows.length, 14);
  assert.equal(rows[0].date, '2026-12-07');
  assert.equal(rows.at(-1).date, TODAY);

  const gap = rows.find((r) => r.date === '2026-12-10');
  assert.equal(gap.recorded, false);
  assert.equal(gap.diet, null);
  assert.equal(gap.label, 'qui., 10/12');

  const today = rows.at(-1);
  assert.equal(today.recorded, false);
  assert.equal(today.steps, '8.000'); // passos sem registro no dia

  const pizza = rows.find((r) => r.date === '2026-12-12');
  assert.equal(pizza.diet, false);
  assert.equal(pizza.cheat, 'Pizza');
  assert.equal(rows.find((r) => r.date === '2026-12-16').cheat, 'Sim'); // sem descrição

  const walk = rows.find((r) => r.date === '2026-12-07');
  assert.equal(walk.exercise, 'Caminhada · 30 min');
  assert.equal(walk.weight, '84,0');
  assert.equal(walk.sleep, '6–8 h');
  assert.equal(walk.study, 'Não');
  assert.equal(rows.find((r) => r.date === '2026-12-08').exercise, '');
  assert.equal(rows.find((r) => r.date === '2026-12-11').study, '2–4 h');

  // Peso só nos dias com pesagem; a anotação vem do registro e nada além dos campos conhecidos.
  assert.equal(rows.filter((r) => r.weight).length, 2);
  const noted = rows.find((r) => r.date === '2026-12-19');
  assert.equal(noted.note, 'Aniversário da Ana.\nSegurei no doce.');
  assert.deepEqual(Object.keys(noted).sort(), [
    'cheat',
    'date',
    'diet',
    'exercise',
    'label',
    'note',
    'recorded',
    'sleep',
    'steps',
    'study',
    'weight',
  ]);
});

test('batimentos: uma linha no texto e a média nos números, só com dado no período', () => {
  const { entries, steps } = fixture();
  const heart = {
    [TODAY]: { avg: 74, min: 50, max: 130 },
    '2025-01-01': { avg: 90, min: 60, max: 150 },
  };
  const summary = buildReportSummary({ entries, steps, heart, settings, range: 14, today: TODAY });
  assert.equal(summary.heart.average, 74);
  const lines = formatSummaryText(summary).split('\n');
  assert.ok(lines.includes('Batimentos: média de 74 bpm em 1 dia, medida pelo relógio'));

  const without = buildReportSummary({ entries, steps, settings, range: 14, today: TODAY });
  assert.equal(without.heart, null);
  assert.doesNotMatch(formatSummaryText(without), /Batimentos/);
});
