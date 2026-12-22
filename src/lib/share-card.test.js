import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HABITS } from '../components/theme.js';
import { buildReportSummary } from './report-summary.js';
import { CARD_COLORS, CARD_HEIGHT, CARD_WIDTH, cardTiles, drawShareCard, wrapText } from './share-card.js';

// Contexto 2D falso: registra as chamadas e mede o texto como ~0,55 × o tamanho da fonte por letra.
function fakeContext() {
  const calls = [];
  const texts = [];
  const gradient = () => ({
    stops: [],
    addColorStop(offset, color) {
      this.stops.push([offset, color]);
    },
  });
  const state = { font: '10px sans-serif', fillStyle: '#000', strokeStyle: '#000', letterSpacing: '0px' };
  const size = () => Number(/(\d+(?:\.\d+)?)px/.exec(state.font)?.[1] ?? 10);
  const methods = {
    measureText: (text) => ({ width: String(text).length * size() * 0.55 }),
    fillText: (text, x, y) => texts.push({ text, x, y, font: state.font, fillStyle: state.fillStyle }),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    createConicGradient: gradient,
  };
  return new Proxy(state, {
    get(target, key) {
      if (key === 'calls') return calls;
      if (key === 'texts') return texts;
      if (key in methods) {
        return (...args) => {
          calls.push(key);
          return methods[key](...args);
        };
      }
      if (key in target) return target[key];
      return (...args) => calls.push(key, ...args.filter(() => false));
    },
    has: (target, key) => key in target,
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
}

const entry = (date, fields = {}) => ({
  id: date,
  date,
  diet: true,
  exercise: 'Caminhada',
  exerciseMinutes: 40,
  sleepCategory: '6-8h',
  sleepOk: true,
  cheatMeal: false,
  studied: true,
  studyHours: '<2h',
  ...fields,
});

const TODAY = '2026-12-20';
const entries = [
  entry('2026-12-14', { diet: false, cheatMeal: true, cheatMealDesc: 'Pizza', weight: 82.4 }),
  entry('2026-12-15'),
  entry('2026-12-16', { exercise: null, exerciseMinutes: 0, studied: false, studyHours: null }),
  entry('2026-12-17'),
  entry('2026-12-18'),
  entry('2026-12-19', { weight: 81.6 }),
];
const steps = { '2026-12-18': { count: 12_345 }, '2026-12-19': { count: 6_000 } };
const summary = buildReportSummary({
  entries,
  steps,
  settings: { cheatLimitPerWeek: 2, stepGoal: 8000 },
  range: 7,
  today: TODAY,
});

test('drawShareCard desenha os números principais com a fonte do app', () => {
  const ctx = fakeContext();
  drawShareCard(ctx, summary);
  const all = ctx.texts.map((t) => t.text).join(' | ');
  for (const expected of [
    'DIET TRACKER',
    'Resumo · ',
    '14 a 20 de dezembro',
    '6 de 7 dias registrados',
    '83', // dieta: 5 de 6 dias
    '9.173', // média de passos
    '−0,8', // variação do peso
    '5', // sequência atual
    'Diet Tracker',
    'Gerado em 20/12/2026',
  ]) {
    assert.ok(
      ctx.texts.some((t) => t.text === expected),
      `"${expected}" não foi desenhado em: ${all}`,
    );
  }
  assert.ok(ctx.texts.every((t) => t.font.includes('Plus Jakarta Sans')));
  // Tudo dentro da imagem.
  assert.ok(ctx.texts.every((t) => t.x >= 0 && t.x <= CARD_WIDTH && t.y > 0 && t.y < CARD_HEIGHT));
  // Fundo, anéis (arc) e o par save/restore equilibrado.
  assert.ok(ctx.calls.includes('fillRect'));
  assert.ok(ctx.calls.includes('arc'));
  assert.equal(ctx.calls.filter((c) => c === 'save').length, ctx.calls.filter((c) => c === 'restore').length);
});

test('drawShareCard funciona sem createConicGradient e sem letterSpacing', () => {
  const ctx = fakeContext();
  delete ctx.letterSpacing;
  ctx.createConicGradient = undefined;
  assert.doesNotThrow(() => drawShareCard(ctx, summary));
});

test('números grandes em branco e unidades em dourado', () => {
  const ctx = fakeContext();
  drawShareCard(ctx, summary);
  const steps = ctx.texts.find((t) => t.text === '9.173');
  assert.equal(steps.fillStyle, CARD_COLORS.white);
  const unit = ctx.texts.find((t) => t.text === '/dia');
  assert.match(unit.fillStyle, /^rgba\(246, 218, 142, 0\.7\)$/); // gold-200/70
  const dietPercent = ctx.texts.filter((t) => t.text === '83');
  assert.ok(dietPercent.some((t) => t.fillStyle === HABITS.diet.gradient[0]));
});

test('cardTiles: passos e peso só com dados; a grade se completa com os de reserva', () => {
  assert.deepEqual(
    cardTiles(summary).map((t) => t.key),
    ['streak', 'cheats', 'exercise', 'steps', 'weight', 'recorded'],
  );
  const bare = { ...summary, steps: null, weight: null };
  assert.deepEqual(
    cardTiles(bare).map((t) => t.key),
    ['streak', 'cheats', 'exercise', 'recorded', 'study'],
  );
  const weight = cardTiles(summary).find((t) => t.key === 'weight');
  assert.equal(weight.hint, '82,4 → 81,6 kg · 2 pesagens');
});

test('wrapText quebra nos " · " e corta com reticências', () => {
  const ctx = fakeContext();
  ctx.font = '20px x'; // 11 px por letra
  assert.deepEqual(wrapText(ctx, 'limite 2/sem · 3 no período', 200, 2), ['limite 2/sem', '3 no período']);
  assert.deepEqual(wrapText(ctx, 'curto', 200, 2), ['curto']);
  const lines = wrapText(ctx, 'uma frase bem longa que não cabe de jeito nenhum em duas linhas', 120, 2);
  assert.equal(lines.length, 2);
  assert.ok(lines[1].endsWith('…'));
  assert.ok(lines.every((line) => ctx.measureText(line).width <= 120));
});

test('as cores da imagem são tokens do tema (theme.css e palette.css)', () => {
  const css = ['../palette.css', '../theme.css']
    .map((f) => readFileSync(new URL(f, import.meta.url), 'utf8'))
    .join('\n');
  const tokens = new Set([...css.matchAll(/--color-[a-z0-9-]+:\s*(#[0-9a-f]{6})/g)].map(([, hex]) => hex));
  for (const [name, hex] of Object.entries(CARD_COLORS)) {
    assert.ok(tokens.has(hex), `${name} (${hex}) não é um token do tema`);
  }
});

test('com dois destaques longos, nada invade o rodapé', () => {
  const long = 'Nos dias em que você bate a meta de passos, cumpre a dieta 94% das vezes, contra 40% nos outros dias.';
  const ctx = fakeContext();
  drawShareCard(ctx, { ...summary, highlights: [long, long] });
  const footer = ctx.texts.filter((t) => t.text === 'Diet Tracker' || t.text.startsWith('Gerado em'));
  const ruleTop = Math.min(...footer.map((t) => t.y)) - 60;
  const body = ctx.texts.filter((t) => !footer.includes(t));
  assert.ok(Math.max(...body.map((t) => t.y)) < ruleTop, 'texto do conteúdo sobre o fio do rodapé');
  assert.equal(ctx.texts.filter((t) => t.text.endsWith('…')).length, 0);
});
