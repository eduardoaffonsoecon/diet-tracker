import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MEAL_CARD_ASPECT,
  MEAL_CARD_WIDTH,
  coverArea,
  drawMealCard,
  fitText,
  mealCardColumns,
  mealCardFileName,
  mealCardLayout,
} from './meals-share.js';

// A imagem de "Compartilhar o dia": a grade, os textos e o recorte das fotos.

// Contexto 2D falso: registra o que foi desenhado e mede o texto como ~0,55 × o tamanho da fonte.
function fakeContext() {
  const texts = [];
  const images = [];
  const rects = [];
  const gradient = () => ({ addColorStop() {} });
  const state = { font: '10px sans-serif', fillStyle: '#000', strokeStyle: '#000', letterSpacing: '0px' };
  const size = () => Number(/(\d+(?:\.\d+)?)px/.exec(state.font)?.[1] ?? 10);
  const methods = {
    measureText: (text) => ({ width: String(text).length * size() * 0.55 }),
    fillText: (text, x, y) => texts.push({ text, x, y, font: state.font, align: state.textAlign }),
    fillRect: (x, y, w, h) => rects.push({ x, y, w, h }),
    drawImage: (image, sx, sy, sw, sh, x, y, w, h) => images.push({ image, sx, sy, sw, sh, x, y, w, h }),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
  };
  return new Proxy(state, {
    get(target, key) {
      if (key === 'texts') return texts;
      if (key === 'images') return images;
      if (key === 'rects') return rects;
      if (key in methods) return methods[key];
      if (key in target) return target[key];
      return () => {};
    },
    has: (target, key) => key in target,
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
}

const meal = (label, fields = {}) => ({ image: { width: 960, height: 1280 }, label, caption: '', ...fields });
const day = (meals) => ({
  heading: 'Diário de refeições',
  title: 'Sexta, 25 de dezembro de 2026',
  footer: `${meals.length} refeições`,
  meals,
});

test('a grade cresce com o número de fotos e nunca passa da largura', () => {
  assert.deepEqual([1, 2, 4, 5, 8, 9, 10, 16].map(mealCardColumns), [1, 2, 2, 3, 3, 3, 4, 4]);
  for (const count of [1, 2, 3, 4, 5, 8, 9, 12]) {
    const layout = mealCardLayout(count);
    assert.equal(layout.rows, Math.ceil(count / layout.columns));
    assert.ok(Math.abs(layout.width / layout.height - MEAL_CARD_ASPECT) < 0.01);
    const last = layout.cell(count - 1);
    assert.ok(last.x + layout.width <= MEAL_CARD_WIDTH - 56 + 1, `a foto ${count} sai da margem`);
    assert.ok(last.y + layout.rowHeight <= layout.cardHeight - 100, 'a última linha cabe acima do rodapé');
    assert.ok(layout.cardHeight <= 2400, `alta demais com ${count} fotos: ${layout.cardHeight}`);
  }
  // Oito fotos (o limite de um dia): três colunas, três linhas.
  assert.deepEqual([mealCardLayout(8).columns, mealCardLayout(8).rows], [3, 3]);
  // Com legenda, cada linha ganha espaço para ela.
  assert.ok(mealCardLayout(4, { captions: true }).rowHeight > mealCardLayout(4).rowHeight);
  assert.equal(mealCardLayout(0).rows, 1);
});

test('a foto preenche o quadro sem deformar: a do app entra inteira, a deitada é cortada dos lados', () => {
  assert.deepEqual(coverArea(960, 1280), { x: 0, y: 0, width: 960, height: 1280 });
  assert.deepEqual(coverArea(1280, 960), { x: 280, y: 0, width: 720, height: 960 });
  assert.deepEqual(coverArea(900, 1600), { x: 0, y: 200, width: 900, height: 1200 });
});

test('o texto que não cabe ganha reticências', () => {
  const ctx = fakeContext();
  ctx.font = '700 20px x';
  assert.equal(fitText(ctx, 'Almoço', 400), 'Almoço');
  const cut = fitText(ctx, 'arroz, feijão, bife acebolado e salada de tomate', 200);
  assert.ok(cut.endsWith('…') && cut.length < 20, cut);
  assert.ok(ctx.measureText(cut).width <= 200);
});

test('a imagem leva o dia, cada foto com a hora, o tipo e a legenda, e a marca no rodapé', () => {
  const ctx = fakeContext();
  const meals = [
    meal('07:20 · Café'),
    meal('12:30 · Almoço', { caption: 'arroz, feijão e frango' }),
    meal('20:10 · Jantar', { image: null }), // uma foto que não pôde ser lida: o quadro fica vazio
  ];
  const layout = drawMealCard(ctx, day(meals));
  assert.equal(layout.columns, 2);
  const texts = ctx.texts.map((item) => item.text);
  assert.deepEqual(texts, [
    'DIÁRIO DE REFEIÇÕES',
    'Sexta, 25 de dezembro de 2026',
    '07:20 · Café',
    '12:30 · Almoço',
    'arroz, feijão e frango',
    '20:10 · Jantar',
    'Áureo',
    '3 refeições',
  ]);
  // Duas fotos desenhadas, cada uma no seu quadro, inteiras.
  assert.equal(ctx.images.length, 2);
  assert.deepEqual(
    ctx.images.map(({ x, y, w, h, sw, sh }) => [x, y, w, h, sw, sh]),
    [0, 1].map((index) => [layout.cell(index).x, layout.cell(index).y, layout.width, layout.height, 960, 1280]),
  );
  // O fundo cobre a imagem inteira.
  assert.deepEqual(ctx.rects[0], { x: 0, y: 0, w: MEAL_CARD_WIDTH, h: layout.cardHeight });
  // Nada é escrito fora das margens.
  for (const item of ctx.texts) {
    assert.ok(item.x >= 56 && item.x <= MEAL_CARD_WIDTH - 56, item.text);
    assert.ok(item.y > 0 && item.y < layout.cardHeight, item.text);
  }
  assert.equal(ctx.texts.at(-1).align, 'right');
});

test('legenda e título compridos são encurtados para caber', () => {
  const ctx = fakeContext();
  const long = 'um prato enorme com muita coisa que não cabe numa linha só de jeito nenhum';
  const layout = drawMealCard(ctx, {
    ...day(Array.from({ length: 8 }, (_, i) => meal(`1${i}:00 · Lanche`, { caption: long }))),
    title: 'Um título comprido demais para caber na largura da imagem mesmo depois de diminuir a letra toda',
  });
  assert.equal(layout.columns, 3);
  const captions = ctx.texts.filter((item) => item.text.startsWith('um prato'));
  assert.equal(captions.length, 8);
  for (const item of captions) assert.ok(item.text.endsWith('…'));
  assert.ok(ctx.texts[1].text.endsWith('…'));
});

test('o nome do arquivo leva o dia', () => {
  assert.equal(mealCardFileName('2026-12-25'), 'refeicoes-2026-12-25.jpg');
});
