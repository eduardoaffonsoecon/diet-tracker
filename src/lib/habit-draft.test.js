import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HABIT_DRAFT_DAYS, HABIT_DRAFT_KEY, clearHabitDraft, readHabitDraft, writeHabitDraft } from './habit-draft.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

test('o rascunho guarda os toques do dia e some quando fica vazio', () => {
  const storage = memoryStorage();
  assert.equal(readHabitDraft('2026-03-10', storage), null);
  writeHabitDraft('2026-03-10', { hagua0001: 3, hmedita02: true }, storage);
  assert.deepEqual(readHabitDraft('2026-03-10', storage), { hagua0001: 3, hmedita02: true });
  assert.equal(readHabitDraft('2026-03-11', storage), null);
  // Outro "aparelho aberto de novo": o que foi gravado continua lá.
  assert.deepEqual(JSON.parse(storage.getItem(HABIT_DRAFT_KEY)), { '2026-03-10': { hagua0001: 3, hmedita02: true } });

  writeHabitDraft('2026-03-10', { hagua0001: 4 }, storage);
  assert.deepEqual(readHabitDraft('2026-03-10', storage), { hagua0001: 4 });
  writeHabitDraft('2026-03-10', {}, storage);
  assert.equal(readHabitDraft('2026-03-10', storage), null);
  assert.equal(storage.getItem(HABIT_DRAFT_KEY), null);
});

test('clearHabitDraft apaga só o dia pedido e não grava à toa', () => {
  const storage = memoryStorage();
  clearHabitDraft('2026-03-10', storage);
  assert.equal(storage.data.size, 0);
  writeHabitDraft('2026-03-09', { hagua0001: 1 }, storage);
  writeHabitDraft('2026-03-10', { hagua0001: 2 }, storage);
  clearHabitDraft('2026-03-10', storage);
  assert.equal(readHabitDraft('2026-03-10', storage), null);
  assert.deepEqual(readHabitDraft('2026-03-09', storage), { hagua0001: 1 });
});

test('só os dias mais recentes ficam guardados', () => {
  const storage = memoryStorage();
  for (let day = 1; day <= HABIT_DRAFT_DAYS + 3; day++) {
    writeHabitDraft(`2026-03-${String(day).padStart(2, '0')}`, { hagua0001: day }, storage);
  }
  const kept = Object.keys(JSON.parse(storage.getItem(HABIT_DRAFT_KEY)));
  assert.equal(kept.length, HABIT_DRAFT_DAYS);
  assert.equal(kept[0], '2026-03-04');
  assert.equal(readHabitDraft('2026-03-01', storage), null);
  assert.deepEqual(readHabitDraft('2026-03-10', storage), { hagua0001: 10 });
});

test('texto estragado, valores inválidos e armazenamento bloqueado não quebram nada', () => {
  assert.equal(readHabitDraft('2026-03-10', memoryStorage({ [HABIT_DRAFT_KEY]: '{quebrado' })), null);
  assert.equal(readHabitDraft('2026-03-10', memoryStorage({ [HABIT_DRAFT_KEY]: '[1,2]' })), null);
  const dirty = memoryStorage({
    [HABIT_DRAFT_KEY]: JSON.stringify({
      '2026-03-10': { hagua0001: 'três', hmedita02: true, 'id ruim': 2 },
      'não é data': { hagua0001: 1 },
      '2026-03-11': 'lixo',
    }),
  });
  assert.deepEqual(readHabitDraft('2026-03-10', dirty), { hmedita02: true });
  assert.equal(readHabitDraft('2026-03-11', dirty), null);
  // Data inválida não grava.
  writeHabitDraft('amanhã', { hagua0001: 1 }, dirty);
  assert.equal(Object.keys(JSON.parse(dirty.getItem(HABIT_DRAFT_KEY))).includes('amanhã'), false);

  const blocked = {
    getItem() {
      throw new Error('bloqueado');
    },
    setItem() {
      throw new Error('bloqueado');
    },
    removeItem() {
      throw new Error('bloqueado');
    },
  };
  assert.equal(readHabitDraft('2026-03-10', blocked), null);
  assert.doesNotThrow(() => writeHabitDraft('2026-03-10', { hagua0001: 1 }, blocked));
  assert.doesNotThrow(() => clearHabitDraft('2026-03-10', blocked));
  assert.equal(readHabitDraft('2026-03-10', null), null);
  assert.doesNotThrow(() => writeHabitDraft('2026-03-10', { hagua0001: 1 }, null));
});
