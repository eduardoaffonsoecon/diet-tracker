import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WALK_WEEKDAYS, describeDays, describeReminder, nextReminder } from './walk.js';

// 2026-12-20 é um domingo. Datas no fuso local, como no app.
const at = (day, hours, minutes = 0) => new Date(2026, 11, day, hours, minutes);
const plan = (fields = {}) => ({ enabled: true, days: [1, 3, 5], time: '18:00', onlyIfBelowGoal: true, ...fields });

test('dias da semana do plano começam no domingo, com nome completo para o leitor de tela', () => {
  assert.deepEqual(
    WALK_WEEKDAYS.map((d) => d.initial),
    ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'],
  );
  assert.equal(WALK_WEEKDAYS[3].name, 'quarta-feira');
  assert.equal(at(20, 12).getDay(), 0);
});

test('nextReminder: o próximo dia escolhido, no horário do plano', () => {
  // Domingo 12h → segunda 18h.
  assert.deepEqual(nextReminder(plan(), at(20, 12)), at(21, 18));
  // Segunda antes do horário → hoje; depois (ou no minuto exato) → quarta.
  assert.deepEqual(nextReminder(plan(), at(21, 17, 59)), at(21, 18));
  assert.deepEqual(nextReminder(plan(), at(21, 18)), at(23, 18));
  assert.deepEqual(nextReminder(plan(), at(21, 19)), at(23, 18));
  // Sexta à noite → segunda, atravessando o fim de semana (e o ano).
  assert.deepEqual(nextReminder(plan(), at(25, 20)), at(28, 18));
  assert.deepEqual(nextReminder(plan({ days: [5] }), at(25, 20)), new Date(2027, 0, 1, 18));
  // Horário com um dígito na hora.
  assert.deepEqual(nextReminder(plan({ time: '7:05' }), at(21, 6)), at(21, 7, 5));
});

test('nextReminder: só o mesmo dia da semana, já passado hoje → daqui a 7 dias', () => {
  assert.deepEqual(nextReminder(plan({ days: [1] }), at(21, 19)), at(28, 18));
});

test('nextReminder: skipToday pula o lembrete de hoje (meta já batida)', () => {
  assert.deepEqual(nextReminder(plan(), at(21, 10), { skipToday: true }), at(23, 18));
  assert.deepEqual(nextReminder(plan({ days: [1] }), at(21, 10), { skipToday: true }), at(28, 18));
  // Sem lembrete hoje, nada muda.
  assert.deepEqual(nextReminder(plan(), at(20, 10), { skipToday: true }), at(21, 18));
});

test('nextReminder: plano desligado, sem dias ou com horário inválido não tem lembrete', () => {
  assert.equal(nextReminder(plan({ enabled: false }), at(20, 12)), null);
  assert.equal(nextReminder(plan({ days: [] }), at(20, 12)), null);
  assert.equal(nextReminder(plan({ time: '25:00' }), at(20, 12)), null);
  assert.equal(nextReminder(null, at(20, 12)), null);
});

test('describeReminder: hoje, amanhã, dia da semana e "que vem"', () => {
  assert.deepEqual(describeReminder(at(21, 18), at(21, 9)), { label: 'hoje, 18:00', spoken: 'hoje às 18:00' });
  assert.deepEqual(describeReminder(at(21, 18), at(20, 23, 30)), {
    label: 'amanhã, 18:00',
    spoken: 'amanhã às 18:00',
  });
  assert.deepEqual(describeReminder(at(23, 18), at(20, 12)), {
    label: 'quarta, 18:00',
    spoken: 'quarta-feira às 18:00',
  });
  assert.deepEqual(describeReminder(at(28, 7, 5), at(21, 19)), {
    label: 'segunda que vem, 07:05',
    spoken: 'segunda-feira que vem às 07:05',
  });
});

test('describeDays resume os dias escolhidos', () => {
  assert.equal(describeDays([5, 1, 3]), 'segunda, quarta e sexta');
  assert.equal(describeDays([2]), 'terça');
  assert.equal(describeDays([1, 2, 3, 4, 5]), 'de segunda a sexta');
  assert.equal(describeDays([6, 0]), 'nos fins de semana');
  assert.equal(describeDays([0, 1, 2, 3, 4, 5, 6]), 'todos os dias');
  assert.equal(describeDays([]), '');
});
