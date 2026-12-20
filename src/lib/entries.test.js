import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeEntries, normalizeEntry } from './entries.js';

const valid = {
  id: '2026-01-10',
  date: '2026-01-10',
  diet: true,
  exercise: 'Musculação',
  exerciseMinutes: 60,
  sleepCategory: '6-8h',
  sleepOk: true,
  cheatMeal: true,
  cheatMealDesc: 'Pizza',
  studied: false,
  studyHours: null,
  weight: 82.4,
  note: 'Treino bom',
  updatedAt: '2026-01-10T22:00:00.000Z',
};

test('normalizeEntry não muda um registro bem formado (nem os null)', () => {
  assert.deepEqual(normalizeEntry(valid), valid);
  assert.notEqual(normalizeEntry(valid), valid); // devolve uma cópia
  assert.deepEqual(normalizeEntry({ ...valid, versaoNova: { a: 1 } }).versaoNova, { a: 1 });
});

test('normalizeEntry descarta anotação e peso inválidos', () => {
  for (const note of [42, true, [], {}, null]) {
    assert.equal('note' in normalizeEntry({ ...valid, note }), false, JSON.stringify(note));
  }
  for (const weight of ['82,4', '82.4', 0, 29.9, 300.1, -80, NaN, Infinity, {}, null]) {
    assert.equal('weight' in normalizeEntry({ ...valid, weight }), false, String(weight));
  }
  assert.equal(normalizeEntry({ ...valid, weight: 30 }).weight, 30);
  assert.equal(normalizeEntry({ ...valid, note: '' }).note, '');
});

test('normalizeEntry dá tipos seguros aos campos existentes', () => {
  const entry = normalizeEntry({
    ...valid,
    diet: 1,
    cheatMeal: 'sim',
    studied: 0,
    sleepOk: null,
    exercise: ['Caminhada'],
    cheatMealDesc: { nome: 'Pizza' },
    sleepCategory: 7,
    studyHours: false,
    updatedAt: 1736546400000,
    exerciseMinutes: '45',
  });
  assert.equal(entry.diet, true);
  assert.equal(entry.cheatMeal, true);
  assert.equal(entry.studied, false);
  assert.equal(entry.sleepOk, null);
  for (const field of ['exercise', 'cheatMealDesc', 'sleepCategory', 'studyHours', 'updatedAt']) {
    assert.equal(field in entry, false, field);
  }
  assert.equal(entry.exerciseMinutes, 45);
  for (const exerciseMinutes of ['muito', -30, {}, Infinity]) {
    assert.equal('exerciseMinutes' in normalizeEntry({ ...valid, exerciseMinutes }), false);
  }
});

test('normalizeEntry recusa o que não é registro e usa o id recebido', () => {
  for (const raw of [null, 'texto', 42, [], { ...valid, date: '2026-02-30' }, { ...valid, date: 20260110 }]) {
    assert.equal(normalizeEntry(raw), null, JSON.stringify(raw));
  }
  assert.equal(normalizeEntry({ ...valid, id: undefined }), null);
  assert.equal(normalizeEntry({ ...valid, id: 'interno' }, 'chave').id, 'chave');
  assert.deepEqual(normalizeEntries('lixo'), []);
  assert.deepEqual(
    normalizeEntries([valid, 'lixo', { date: 'x' }]).map((e) => e.id),
    [valid.id],
  );
});
