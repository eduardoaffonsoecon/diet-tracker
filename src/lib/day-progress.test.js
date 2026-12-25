import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayPhrase, dayProgress } from './day-progress.js';

const arcs = (...done) => done.map((d, i) => ({ key: `h${i}`, hex: '#000000', done: d === true, missed: d === 'x' }));

test('conta só os hábitos cumpridos; o respondido mas não cumprido aparece e não conta', () => {
  assert.deepEqual(dayProgress(arcs(true, false, true, false)), { done: 2, total: 4, complete: false });
  assert.deepEqual(dayProgress(arcs('x', true, true, true)), { done: 3, total: 4, complete: false });
  assert.deepEqual(dayProgress(arcs(true, true, true, true)), { done: 4, total: 4, complete: true });
});

test('sem nenhum hábito, o dia nunca está completo', () => {
  assert.deepEqual(dayProgress([]), { done: 0, total: 0, complete: false });
});

test('a frase diz quantos de quantos, com "hoje" só no dia de hoje', () => {
  assert.equal(dayPhrase(dayProgress(arcs(true, true, true, false)), true), '3 de 4 hábitos hoje');
  assert.equal(dayPhrase(dayProgress(arcs(true, false, false, false)), false), '1 de 4 hábitos');
  assert.equal(dayPhrase(dayProgress(arcs(false)), true), '0 de 1 hábito hoje');
});

test('com tudo cumprido, a frase é "Dia completo" em qualquer dia', () => {
  const all = dayProgress(arcs(true, true, true, true, true));
  assert.equal(dayPhrase(all, true), 'Dia completo');
  assert.equal(dayPhrase(all, false), 'Dia completo');
});
