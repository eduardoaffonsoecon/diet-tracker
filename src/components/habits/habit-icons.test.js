import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_HABIT_ICON, HABIT_ICONS, HABIT_SUGGESTIONS } from '../../lib/habits.js';
import { HABIT_ICON_SET, habitIcon } from './habit-icons.js';

test('todo ícone que pode ser gravado tem um desenho e um nome', () => {
  assert.deepEqual(Object.keys(HABIT_ICON_SET).sort(), [...HABIT_ICONS].sort());
  for (const key of HABIT_ICONS) {
    assert.ok(HABIT_ICON_SET[key].Icon, key);
    assert.equal(typeof HABIT_ICON_SET[key].name, 'string', key);
  }
  const names = Object.values(HABIT_ICON_SET).map((icon) => icon.name);
  assert.equal(new Set(names).size, names.length);
  const drawings = Object.values(HABIT_ICON_SET).map((icon) => icon.Icon);
  assert.equal(new Set(drawings).size, drawings.length);
});

test('uma chave desconhecida cai no ícone padrão', () => {
  assert.equal(habitIcon('foguete'), HABIT_ICON_SET[DEFAULT_HABIT_ICON].Icon);
  assert.equal(habitIcon(undefined), HABIT_ICON_SET[DEFAULT_HABIT_ICON].Icon);
  for (const suggestion of HABIT_SUGGESTIONS)
    assert.equal(habitIcon(suggestion.icon), HABIT_ICON_SET[suggestion.icon].Icon);
});
