import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HEALTH_EDITED_KEY, addHealthEdited, loadHealthEdited, saveHealthEdited } from './health-edited.js';

const memoryStorage = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
};

test('os campos mexidos continuam valendo depois de reabrir o app', () => {
  const storage = memoryStorage();
  let edited = addHealthEdited({}, '2026-12-22', ['weight']);
  edited = addHealthEdited(edited, '2026-12-22', ['weight', 'sleep', 'outro']);
  saveHealthEdited(edited, storage);
  assert.deepEqual(loadHealthEdited(storage), { '2026-12-22': ['weight', 'sleep'] });
  assert.equal(addHealthEdited(edited, '2026-12-22', ['sleep']), edited); // nada novo: o mesmo objeto
});

test('os dias antigos saem da lista, e um valor estragado é ignorado', () => {
  const storage = memoryStorage();
  const many = Object.fromEntries(
    Array.from({ length: 60 }, (_, i) => [
      `2026-${i < 30 ? '10' : '11'}-${String((i % 30) + 1).padStart(2, '0')}`,
      ['sleep'],
    ]),
  );
  saveHealthEdited(many, storage);
  const kept = Object.keys(loadHealthEdited(storage));
  assert.equal(kept.length, 45);
  assert.equal(kept.at(-1), '2026-11-30');
  for (const broken of ['{', '[]', '{"2026-12-22":"sleep","ontem":["sleep"]}']) {
    storage.setItem(HEALTH_EDITED_KEY, broken);
    assert.deepEqual(loadHealthEdited(storage), {});
  }
});
