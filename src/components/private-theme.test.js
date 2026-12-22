import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_PRIVATE_ICON, PRIVATE_ICONS } from '../lib/private-prefs.js';
import { PRIVATE_ICON_SET, PRIVATE_TONE, privateIcon } from './private-theme.js';
import { SURFACE } from './theme.js';

// Mesmas regras de theme.test.js, aplicadas à cor do registro privado.
const SRC = new URL('..', import.meta.url).pathname;
const css = ['palette.css', 'theme.css'].map((f) => readFileSync(join(SRC, f), 'utf8')).join('\n');
const TOKENS = Object.fromEntries(
  [...css.matchAll(/--color-([a-z]+(?:-[a-z]+)*?(?:-\d+)?):\s*(#[0-9a-f]{6})\b/g)].map(([, name, hex]) => [name, hex]),
);

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const toHex = (channels) =>
  `#${channels
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
const over = (hex, alpha, background) => toHex(rgb(hex).map((c, i) => c * alpha + rgb(background)[i] * (1 - alpha)));

function classColor(classes, prefix) {
  const match = classes.split(/\s+/).find((c) => c.startsWith(`${prefix}-`) && !c.includes(':'));
  assert.ok(match, `sem classe ${prefix}-* em "${classes}"`);
  const [token, alpha] = match.slice(prefix.length + 1).split('/');
  assert.ok(TOKENS[token], `${match}: a cor ${token} não está em palette.css nem em theme.css`);
  return { hex: TOKENS[token], alpha: alpha ? Number(alpha) / 100 : 1 };
}

test('a cor do registro privado usa só tons fixados em palette.css e theme.css', () => {
  assert.equal(PRIVATE_TONE.hex, TOKENS['pearl-300']);
  assert.deepEqual(PRIVATE_TONE.gradient, [TOKENS['pearl-100'], TOKENS['pearl-400']]);
});

test('textos e etiqueta têm contraste ≥ 4,5:1 sobre o cartão e sobre as superfícies elevadas', () => {
  for (const key of ['text', 'light']) {
    const { hex } = classColor(PRIVATE_TONE[key], 'text');
    for (const surface of [SURFACE.card, SURFACE.raised, SURFACE.page]) {
      const ratio = contrast(hex, surface);
      assert.ok(ratio >= 4.5, `${key} ${hex} sobre ${surface}: ${ratio.toFixed(2)}:1`);
    }
  }
  const text = classColor(PRIVATE_TONE.badge, 'text').hex;
  const background = classColor(PRIVATE_TONE.badge, 'bg');
  for (const surface of [SURFACE.card, SURFACE.raised]) {
    const ratio = contrast(text, over(background.hex, background.alpha, surface));
    assert.ok(ratio >= 4.5, `badge sobre ${surface}: ${ratio.toFixed(2)}:1`);
  }
});

test('o que está marcado leva texto escuro com contraste ≥ 4,5:1 em todo o degradê', () => {
  for (const prefix of ['from', 'via', 'to']) {
    const { hex } = classColor(PRIVATE_TONE.solid, prefix);
    const ratio = contrast(TOKENS['zinc-950'], hex);
    assert.ok(ratio >= 4.5, `${prefix} ${hex}: ${ratio.toFixed(2)}:1`);
  }
});

test('barras e marcas se destacam do cartão e das células do calendário (≥ 3:1)', () => {
  for (const hex of [PRIVATE_TONE.hex, ...PRIVATE_TONE.gradient]) {
    assert.ok(contrast(hex, SURFACE.card) >= 3, hex);
    assert.ok(contrast(hex, SURFACE.raised) >= 3, hex);
  }
  // Marca do calendário (pearl-200) sobre as células: dieta cumprida, não cumprida e sem registro.
  const mark = TOKENS['pearl-200'];
  const cells = [
    over(TOKENS['gold-400'], 0.25, SURFACE.card),
    over(TOKENS['rose-400'], 0.3, SURFACE.card),
    over('#ffffff', 0.05, SURFACE.card),
  ];
  for (const cell of cells)
    assert.ok(contrast(mark, cell) >= 3, `${mark} sobre ${cell}: ${contrast(mark, cell).toFixed(2)}:1`);
});

test('cada ícone que pode ser escolhido tem desenho e nome', () => {
  assert.deepEqual(Object.keys(PRIVATE_ICON_SET), [...PRIVATE_ICONS]);
  for (const key of PRIVATE_ICONS) {
    assert.ok(PRIVATE_ICON_SET[key].Icon, key);
    assert.match(PRIVATE_ICON_SET[key].name, /^\p{Lu}\p{L}+$/u, key);
    assert.equal(privateIcon(key), PRIVATE_ICON_SET[key].Icon);
  }
  // Uma chave desconhecida cai no ícone padrão.
  assert.equal(privateIcon('dragão'), PRIVATE_ICON_SET[DEFAULT_PRIVATE_ICON].Icon);
  assert.equal(privateIcon(undefined), PRIVATE_ICON_SET[DEFAULT_PRIVATE_ICON].Icon);
});
