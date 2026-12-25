import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { PRIVATE_TONE } from './private-theme.js';
import {
  BODY,
  BRAND,
  CHART,
  EXERCISE_TONES,
  HABITS,
  HEART,
  MISSED,
  SLEEP_TONES,
  STEP_TONES,
  STUDY_TONES,
  SURFACE,
} from './theme.js';

// Tokens de cor definidos para o Tailwind (palette.css e theme.css): 'gold-400' → '#e1b446'.
const SRC = new URL('..', import.meta.url).pathname;
const css = ['palette.css', 'theme.css'].map((f) => readFileSync(join(SRC, f), 'utf8')).join('\n');
const TOKENS = Object.fromEntries(
  [...css.matchAll(/--color-([a-z]+(?:-[a-z]+)*?(?:-\d+)?):\s*(#[0-9a-f]{3,6})\b/g)].map(([, name, hex]) => [
    name,
    hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex,
  ]),
);

// ---- Cor: contraste WCAG, simulação de deuteranopia e distância perceptual (OKLab) ----
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const toHex = (channels) =>
  '#' +
  channels
    .map((c) =>
      Math.round(Math.min(1, Math.max(0, c)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const unlin = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// Cor com transparência sobre um fundo, como o navegador compõe.
const over = (hex, alpha, background) => toHex(rgb(hex).map((c, i) => c * alpha + rgb(background)[i] * (1 - alpha)));
// Machado, Oliveira e Fernandes (2009), severidade 1, aplicada em RGB linear.
const DEUTAN = [
  [0.367322, 0.860646, -0.227968],
  [0.280085, 0.672501, 0.047413],
  [-0.01182, 0.04294, 0.968881],
];
const deutan = (hex) => {
  const c = rgb(hex).map(lin);
  return toHex(DEUTAN.map((row) => unlin(Math.min(1, Math.max(0, row[0] * c[0] + row[1] * c[1] + row[2] * c[2])))));
};
const oklab = (hex) => {
  const [r, g, b] = rgb(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
// ΔE em OKLab × 100: abaixo de ~2 as cores são iguais a olho nu; acima de 10, claramente distintas.
const distance = (a, b) => {
  const [p, q] = [oklab(a), oklab(b)];
  return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

// 'text-gold-300' → '#f0c967'; 'bg-gold-400/15' → { hex, alpha: 0.15 }.
function classColor(classes, prefix) {
  const match = classes.split(/\s+/).find((c) => c.startsWith(`${prefix}-`) && !c.includes(':'));
  assert.ok(match, `sem classe ${prefix}-* em "${classes}"`);
  const [token, alpha] = match.slice(prefix.length + 1).split('/');
  assert.ok(TOKENS[token], `${match}: a cor ${token} não está em palette.css nem em theme.css`);
  return { hex: TOKENS[token], alpha: alpha ? Number(alpha) / 100 : 1 };
}

const ALL = { ...HABITS, missed: MISSED, body: BODY, heart: HEART };

test('BRAND e SURFACE repetem os tokens de theme.css', () => {
  assert.equal(BRAND.gold, TOKENS['gold-400']);
  assert.equal(BRAND.goldLight, TOKENS['gold-300']);
  assert.equal(BRAND.goldDark, TOKENS['gold-600']);
  assert.equal(SURFACE.page, '#000000');
  assert.equal(TOKENS.ink, '#000000');
  assert.equal(SURFACE.card, TOKENS.surface);
  assert.equal(SURFACE.raised, TOKENS['surface-raised']);
  assert.equal(CHART.empty, 'var(--chart-empty)');
  assert.match(
    readFileSync(join(SRC, 'light.css'), 'utf8'),
    new RegExp(`:root,[^}]*--chart-empty: ${TOKENS['zinc-700']}`),
  );
});

test('a dieta é o dourado da marca', () => {
  assert.equal(HABITS.diet.hex, BRAND.gold);
  assert.equal(classColor(HABITS.diet.text, 'text').hex, TOKENS['gold-400']);
});

test('texto dourado e textos dos hábitos têm contraste ≥ 4,5:1 nos cartões', () => {
  for (const token of ['gold-200', 'gold-300', 'gold-400', 'gold-500']) {
    assert.ok(contrast(TOKENS[token], SURFACE.card) >= 4.5, token);
  }
  for (const [name, habit] of Object.entries(ALL)) {
    for (const key of ['text', 'light']) {
      const { hex } = classColor(habit[key], 'text');
      for (const surface of [SURFACE.card, SURFACE.raised]) {
        const ratio = contrast(hex, surface);
        assert.ok(ratio >= 4.5, `${name}.${key} ${hex} sobre ${surface}: ${ratio.toFixed(2)}:1`);
      }
    }
    // Etiqueta: texto sobre o fundo translúcido do hábito, composto sobre o cartão.
    const text = classColor(habit.badge, 'text').hex;
    const background = classColor(habit.badge, 'bg');
    const ratio = contrast(text, over(background.hex, background.alpha, SURFACE.card));
    assert.ok(ratio >= 4.5, `${name}.badge: ${ratio.toFixed(2)}:1`);
  }
});

test('botões escolhidos e o botão principal: texto escuro com contraste ≥ 4,5:1', () => {
  for (const [name, habit] of Object.entries(ALL)) {
    if (!habit.solid) continue;
    const background = habit.solid.includes('bg-linear')
      ? [classColor(habit.solid, 'from'), classColor(habit.solid, 'via'), classColor(habit.solid, 'to')]
      : [classColor(habit.solid, 'bg')];
    for (const { hex } of background) {
      const ratio = contrast(TOKENS['zinc-950'], hex);
      assert.ok(ratio >= 4.5, `${name}.solid ${hex}: ${ratio.toFixed(2)}:1`);
    }
  }
  // btn-primary: texto preto do gold-200 ao gold-600 (o texto fica no meio, sobre o gold-400).
  for (const token of ['gold-200', 'gold-400', 'gold-600']) assert.ok(contrast('#000000', TOKENS[token]) >= 4.5, token);
});

test('cores de gráfico e anéis se destacam do cartão (≥ 3:1)', () => {
  const marks = [
    ...Object.values(ALL).map((h) => h.hex),
    ...Object.values(SLEEP_TONES).map((t) => t.hex),
    ...Object.values(STUDY_TONES).map((t) => t.hex),
    ...Object.values(EXERCISE_TONES),
    ...Object.values(STEP_TONES),
  ];
  for (const hex of marks) assert.ok(contrast(hex, SURFACE.card) >= 3, `${hex}: ${contrast(hex, SURFACE.card)}`);
});

test('passos: os dois tons usam a família sky e se distinguem também com deuteranopia', () => {
  assert.equal(STEP_TONES.reached, TOKENS['sky-300']);
  assert.equal(STEP_TONES.below, TOKENS['sky-600']);
  const gap = distance(deutan(STEP_TONES.reached), deutan(STEP_TONES.below));
  assert.ok(gap >= 10, `ΔE ${gap.toFixed(1)}`);
});

test('as quatro metas dos anéis continuam distintas com deuteranopia', () => {
  const rings = ['diet', 'sleep', 'exercise', 'study'];
  for (let i = 0; i < rings.length; i++) {
    for (let j = i + 1; j < rings.length; j++) {
      const [a, b] = [HABITS[rings[i]].hex, HABITS[rings[j]].hex];
      const pair = `${rings[i]} × ${rings[j]}`;
      assert.ok(distance(a, b) >= 10, `${pair}: ΔE ${distance(a, b).toFixed(1)}`);
      assert.ok(distance(deutan(a), deutan(b)) >= 10, `${pair} (deuteranopia): ΔE ${distance(deutan(a), deutan(b))}`);
    }
  }
});

test('refeição livre não se confunde com o dourado nem com o rosa de "não cumprida"', () => {
  const cheat = HABITS.cheat.hex;
  for (const [name, other] of [
    ['dieta', HABITS.diet.hex],
    ['não cumprida', MISSED.hex],
  ]) {
    assert.ok(distance(cheat, other) >= 9, `${name}: ΔE ${distance(cheat, other).toFixed(1)}`);
    // Com deuteranopia a diferença cai; o ponto (calendário) e o ✕ (não cumprida) completam.
    assert.ok(distance(deutan(cheat), deutan(other)) >= 6, `${name} (deuteranopia)`);
  }
  // O dourado (dieta) e o rosa (não cumprida) também se separam com deuteranopia.
  assert.ok(distance(deutan(HABITS.diet.hex), deutan(MISSED.hex)) >= 10);
});

test('batimentos não se confundem com o alerta nem com o registro privado, e se destacam no tema claro', () => {
  assert.equal(HEART.hex, TOKENS['slate-400']);
  for (const [name, other] of [
    ['não cumprida', MISSED.hex],
    ['registro privado', PRIVATE_TONE.hex],
  ]) {
    assert.ok(distance(HEART.hex, other) >= 15, `${name}: ΔE ${distance(HEART.hex, other).toFixed(1)}`);
    const gap = distance(deutan(HEART.hex), deutan(other));
    assert.ok(gap >= 9, `${name} (deuteranopia): ΔE ${gap.toFixed(1)}`);
  }
  assert.ok(contrast(LIGHT[`tone-${HEART.hex.slice(1)}`], LIGHT['color-surface']) >= 3);
});

test('faixas de sono e de estudo se distinguem também pela luminância', () => {
  for (const tones of [SLEEP_TONES, STUDY_TONES]) {
    const hexes = Object.values(tones).map((t) => t.hex);
    for (let i = 0; i < hexes.length; i++) {
      for (let j = i + 1; j < hexes.length; j++) {
        const gap = distance(deutan(hexes[i]), deutan(hexes[j]));
        assert.ok(gap >= 10, `${hexes[i]} × ${hexes[j]} (deuteranopia): ΔE ${gap.toFixed(1)}`);
      }
    }
  }
});

test('o código só usa famílias de cor fixadas em palette.css ou theme.css', () => {
  const families = new Set(Object.keys(TOKENS).map((t) => t.replace(/-\d+$/, '')));
  const files = readdirSync(SRC, { recursive: true }).filter((f) => /\.jsx?$/.test(f) && !f.endsWith('.test.js'));
  const used = new Set();
  for (const file of files) {
    const source = readFileSync(join(SRC, file), 'utf8');
    for (const [, family] of source.matchAll(
      /\b(?:bg|text|border|ring|from|via|to|shadow|outline|fill|stroke|divide|placeholder|decoration|caret|accent)-([a-z]+)-\d{2,3}\b/g,
    )) {
      used.add(family);
    }
  }
  const missing = [...used].filter((family) => !families.has(family));
  assert.deepEqual(missing, [], `famílias sem valores fixados: ${missing.join(', ')}`);
  assert.ok(used.has('gold'));
});

// ---- Tema claro (light.css) ----
const lightCss = readFileSync(join(SRC, 'light.css'), 'utf8');
const lightBlock = lightCss.match(/html\[data-theme='light'\] \{([^}]*)\}/)[1];
const darkBlock = lightCss.match(/html\[data-theme='light'\] \[data-dark\] \{([^}]*)\}/)[1];
const readTokens = (block) =>
  Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v]));
const LIGHT = readTokens(lightBlock);
const DARK = readTokens(darkBlock);

test('tema claro: todo texto passa de 4,5:1 no fundo da página e nos cartões', () => {
  // zinc-600 e zinc-700 são os tons de item desativado e de dia futuro, sem exigência de contraste.
  const texts = Object.entries(LIGHT).filter(([name]) => /^text-color-(?!zinc-[67]00)/.test(name));
  assert.ok(texts.length > 25);
  for (const [name, hex] of texts) {
    for (const surface of [LIGHT['color-ink'], LIGHT['color-surface']]) {
      assert.ok(contrast(hex, surface) >= 4.5, `${name} ${hex} sobre ${surface}: ${contrast(hex, surface).toFixed(2)}`);
    }
  }
});

test('tema claro: cada cor de texto usada nas telas tem a sua versão', () => {
  const files = readdirSync(SRC, { recursive: true }).filter((f) => /\.jsx?$/.test(f) && !f.includes('.test.'));
  const source = files.map((f) => readFileSync(join(SRC, f), 'utf8')).join('\n');
  const used = new Set(
    [...source.matchAll(/\btext-((?:zinc|gold|coral|pearl|rose|orange|sky|slate|teal|violet)-\d+)/g)].map((m) => m[1]),
  );
  // Já escuros nos dois temas: texto sobre fundo dourado, relatório em papel branco e estudo > 4 h.
  const dark = /^(zinc-(?:800|9[05]0)|gold-[78]00|rose-700|teal-600)$/;
  for (const name of used)
    assert.ok(dark.test(name) || LIGHT[`text-color-${name}`], `falta --text-color-${name} em light.css`);
});

test('[data-dark] devolve ao escuro tudo o que o tema claro troca', () => {
  for (const name of Object.keys(LIGHT).filter((n) => n !== 'glow'))
    assert.ok(DARK[name], `falta ${name} em [data-dark]`);
  for (const [name, value] of Object.entries(DARK)) {
    const token = TOKENS[name.replace(/^text-color-|^color-/, '')];
    if (/^(text-)?color-/.test(name) && token) assert.equal(value, token, name);
  }
});
