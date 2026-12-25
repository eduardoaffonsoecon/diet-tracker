import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { switchTheme } from './theme-switch.js';

const fakeDoc = (startViewTransition) => ({ documentElement: { dataset: {} }, startViewTransition });
const motion = (reduce) => {
  globalThis.matchMedia = () => ({ matches: reduce });
};

afterEach(() => {
  delete globalThis.matchMedia;
});

test('sem View Transitions, o tema troca na hora', () => {
  let applied = 0;
  const doc = fakeDoc(undefined);
  switchTheme(() => (applied += 1), doc);
  assert.equal(applied, 1);
  assert.equal('themeSwitch' in doc.documentElement.dataset, false);
});

test('com "reduzir movimento", o tema troca na hora, sem a transição', () => {
  motion(true);
  let applied = 0;
  let started = 0;
  switchTheme(
    () => (applied += 1),
    fakeDoc(() => (started += 1)),
  );
  assert.equal(applied, 1);
  assert.equal(started, 0);
});

test('com View Transitions, o tema troca dentro da transição e a marca sai no fim', async () => {
  motion(false);
  let applied = 0;
  let finish;
  const doc = fakeDoc((callback) => {
    callback();
    return { finished: new Promise((resolve) => (finish = resolve)) };
  });
  switchTheme(() => (applied += 1), doc);
  assert.equal(applied, 1);
  assert.equal(doc.documentElement.dataset.themeSwitch, '');
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal('themeSwitch' in doc.documentElement.dataset, false);
});

test('se a transição falhar ao começar, o tema troca assim mesmo, uma vez só', () => {
  motion(false);
  let applied = 0;
  const doc = fakeDoc(() => {
    throw new Error('sem transição');
  });
  switchTheme(() => (applied += 1), doc);
  assert.equal(applied, 1);
  assert.equal('themeSwitch' in doc.documentElement.dataset, false);
});
