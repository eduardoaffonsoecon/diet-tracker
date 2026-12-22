import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOGGED_DAYS_WINDOW, loggedDays, nextLogReminder } from './log-reminder.js';

const entry = (date, extra = {}) => ({ id: date, date, diet: true, ...extra });

test('loggedDays: datas com registro de hoje e dos 13 dias anteriores, sem repetição', () => {
  const entries = [
    entry('2026-12-22'),
    entry('2026-12-20'),
    { id: '2026-12-20-1700000000000', date: '2026-12-20' }, // registro antigo no mesmo dia
    entry('2026-12-09'), // primeiro dia da janela
    entry('2026-12-08'), // fora da janela
    entry('2026-12-23'), // futuro
    { id: 'x', date: 'ontem' },
    null,
  ];
  assert.equal(LOGGED_DAYS_WINDOW, 14);
  assert.deepEqual(loggedDays(entries, '2026-12-22'), ['2026-12-09', '2026-12-20', '2026-12-22']);
  assert.deepEqual(loggedDays(entries, '2026-12-22', 3), ['2026-12-20', '2026-12-22']);
  assert.deepEqual(loggedDays([], '2026-12-22'), []);
  assert.deepEqual(loggedDays(entries, 'hoje'), []);
  assert.deepEqual(loggedDays(undefined, '2026-12-22'), []);
});

test('nextLogReminder: hoje no horário, ou amanhã se já passou ou se hoje já tem registro', () => {
  const plan = { enabled: true, time: '21:00' };
  const morning = new Date(2026, 11, 22, 9, 30);
  assert.deepEqual(nextLogReminder(plan, morning), new Date(2026, 11, 22, 21, 0));
  assert.deepEqual(nextLogReminder(plan, morning, { loggedToday: true }), new Date(2026, 11, 23, 21, 0));
  // No horário exato (o lembrete acabou de tocar) e depois dele: amanhã.
  assert.deepEqual(nextLogReminder(plan, new Date(2026, 11, 22, 21, 0)), new Date(2026, 11, 23, 21, 0));
  assert.deepEqual(nextLogReminder(plan, new Date(2026, 11, 22, 23, 59)), new Date(2026, 11, 23, 21, 0));
  // Virada do mês e do ano.
  assert.deepEqual(
    nextLogReminder({ enabled: true, time: '7:05' }, new Date(2026, 11, 31, 8, 0)),
    new Date(2027, 0, 1, 7, 5),
  );
  assert.equal(nextLogReminder({ enabled: false, time: '21:00' }, morning), null);
  assert.equal(nextLogReminder({ enabled: true, time: '25:00' }, morning), null);
  assert.equal(nextLogReminder(undefined, morning), null);
});
