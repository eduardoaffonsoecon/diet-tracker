import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dedupeByDate, exerciseName, hasExercise, isNewer, normalizeEntries, normalizeEntry } from './entries.js';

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

test('dedupeByDate deixa um registro por dia: o de updatedAt mais recente', () => {
  const day = (id, date, updatedAt) => ({ id, date, ...(updatedAt && { updatedAt }) });
  const entries = [
    day('2026-01-02-1', '2026-01-02', '2026-01-02T22:00:00.000Z'),
    day('2026-01-02-2', '2026-01-02', '2026-01-03T08:00:00.000Z'), // editado depois: ganha
    day('2026-01-01', '2026-01-01', '2026-01-01T10:00:00.000Z'),
    day('2026-01-01-9', '2026-01-01'), // sem updatedAt: perde para quem tem
    day('b', '2026-01-03', '2026-01-03T10:00:00Z'),
    day('a', '2026-01-03', '2026-01-03T10:00:00.000Z'), // mesmo instante: vale o id maior
    day('x', '2026-01-04'),
    day('y', '2026-01-04'), // nenhum tem updatedAt: vale o id maior
  ];
  assert.deepEqual(
    dedupeByDate(entries).map((e) => e.id),
    ['2026-01-01', '2026-01-02-2', 'b', 'y'],
  );
  // A ordem de entrada não muda o vencedor.
  assert.deepEqual(dedupeByDate([...entries].reverse()), dedupeByDate(entries));
  assert.equal(isNewer(day('a', 'd', 'lixo'), day('b', 'd')), false); // data inválida conta como ausente
});

test('hasExercise: o que conta são os minutos, com ou sem tipo', () => {
  assert.equal(hasExercise({ exercise: 'Caminhada', exerciseMinutes: 30 }), true);
  assert.equal(hasExercise({ exercise: '', exerciseMinutes: 45 }), true);
  assert.equal(hasExercise({ exercise: null, exerciseMinutes: 45 }), true);
  assert.equal(hasExercise({ exercise: 'Caminhada', exerciseMinutes: 0 }), false);
  assert.equal(hasExercise({ exercise: 'Caminhada' }), false);
  assert.equal(hasExercise({ exerciseMinutes: '45' }), false); // chega como número depois do normalizeEntry
  assert.equal(hasExercise(undefined), false);
});

test('exerciseName usa "Exercício" quando não há tipo', () => {
  assert.equal(exerciseName({ exercise: 'Musculação' }), 'Musculação');
  assert.equal(exerciseName({ exercise: '' }), 'Exercício');
  assert.equal(exerciseName({ exercise: '   ' }), 'Exercício');
  assert.equal(exerciseName({ exercise: null }), 'Exercício');
  assert.equal(exerciseName({}), 'Exercício');
});
