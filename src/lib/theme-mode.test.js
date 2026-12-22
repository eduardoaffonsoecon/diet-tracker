import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { THEME_COLORS, THEME_KEY, createThemeController, themeMode } from './theme-mode.js';

const memoryStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
};
const fakeDoc = () => {
  const meta = { content: '', setAttribute: (_, value) => (meta.content = value) };
  return { meta, documentElement: { dataset: {} }, querySelector: () => meta };
};
const fakeMedia = (matches) => {
  const media = { matches, addEventListener: (_, fn) => (media.fire = fn) };
  return media;
};

test('sem escolha (ou com um valor estranho guardado), o tema é o escuro', () => {
  assert.equal(themeMode(memoryStorage()), 'dark');
  assert.equal(themeMode(memoryStorage({ [THEME_KEY]: 'roxo' })), 'dark');
  const doc = fakeDoc();
  createThemeController({ storage: memoryStorage(), doc, media: fakeMedia(true) }).start();
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  assert.equal(doc.meta.content, THEME_COLORS.dark);
});

test('a escolha vale na hora, fica guardada e chega a quem ajusta as barras do sistema', () => {
  const storage = memoryStorage();
  const doc = fakeDoc();
  const seen = [];
  const theme = createThemeController({ storage, doc, media: fakeMedia(false), onChange: (t) => seen.push(t) });
  theme.start();
  theme.set('light');
  assert.equal(doc.documentElement.dataset.theme, 'light');
  assert.equal(doc.meta.content, THEME_COLORS.light);
  assert.equal(themeMode(storage), 'light');
  assert.deepEqual(seen, ['dark', 'light']);
});

test('automático acompanha o aparelho, inclusive quando ele muda com o app aberto', () => {
  const media = fakeMedia(false);
  const doc = fakeDoc();
  createThemeController({ storage: memoryStorage({ [THEME_KEY]: 'auto' }), doc, media }).start();
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  media.matches = true;
  media.fire();
  assert.equal(doc.documentElement.dataset.theme, 'light');
});

test('sob uma foto em tela cheia, as barras do sistema ficam escuras e o tema não muda', () => {
  const doc = fakeDoc();
  const seen = [];
  const storage = memoryStorage({ 'diet-theme': 'light' });
  const theme = createThemeController({ storage, doc, media: fakeMedia(false), onChange: (t) => seen.push(t) });
  theme.start();
  theme.cover(true);
  theme.cover(true); // uma segunda tela por cima
  assert.equal(doc.documentElement.dataset.theme, 'light');
  theme.cover(false);
  assert.deepEqual(seen, ['light', 'dark', 'light']);
});

test('index.html lê a mesma chave antes da primeira pintura', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.match(html, new RegExp(`localStorage.getItem\\('${THEME_KEY}'\\)`));
});
