import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addMonths,
  clampDay,
  dayLabel,
  dayStatus,
  keyTarget,
  monthBounds,
  monthGrid,
  monthSummary,
  shiftMonth,
} from './calendar.js';

const entry = (date, fields = {}) => ({
  id: date,
  date,
  diet: true,
  exercise: null,
  exerciseMinutes: 0,
  sleepCategory: '',
  cheatMeal: false,
  cheatMealDesc: null,
  studied: false,
  studyHours: null,
  ...fields,
});

test('addMonths atravessa anos', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(addMonths('2026-03', -14), '2025-01');
});

test('monthGrid começa no domingo e completa as semanas', () => {
  // Outubro de 2026 começa numa quinta-feira e tem 31 dias.
  const weeks = monthGrid('2026-10');
  assert.equal(weeks.length, 5);
  assert.deepEqual(weeks[0], [null, null, null, null, '2026-10-01', '2026-10-02', '2026-10-03']);
  assert.deepEqual(weeks[4], [
    '2026-10-25',
    '2026-10-26',
    '2026-10-27',
    '2026-10-28',
    '2026-10-29',
    '2026-10-30',
    '2026-10-31',
  ]);
  // Fevereiro de 2026 começa num domingo: 4 semanas exatas.
  assert.equal(monthGrid('2026-02').length, 4);
  // Agosto de 2026 começa num sábado: 6 semanas.
  assert.equal(monthGrid('2026-08').length, 6);
});

test('monthBounds vai do mês do primeiro registro ao mês atual', () => {
  const entries = [entry('2026-11-03'), entry('2026-09-15'), entry('2026-12-01')];
  assert.deepEqual(monthBounds(entries, '2026-12-20'), { min: '2026-09', max: '2026-12' });
  assert.deepEqual(monthBounds([], '2026-12-20'), { min: '2026-12', max: '2026-12' });
});

test('clampDay não passa de hoje nem do primeiro mês', () => {
  const bounds = { min: '2026-09', max: '2026-12' };
  assert.equal(clampDay('2026-12-25', bounds, '2026-12-20'), '2026-12-20');
  assert.equal(clampDay('2026-08-30', bounds, '2026-12-20'), '2026-09-01');
  assert.equal(clampDay('2026-10-10', bounds, '2026-12-20'), '2026-10-10');
});

test('shiftMonth ajusta o dia ao tamanho do mês', () => {
  assert.equal(shiftMonth('2026-01-31', 1), '2026-02-28');
  assert.equal(shiftMonth('2026-03-15', -1), '2026-02-15');
});

test('keyTarget segue o padrão de grade de datas', () => {
  // 2026-10-14 é quarta-feira.
  assert.equal(keyTarget('ArrowLeft', '2026-10-01'), '2026-09-30');
  assert.equal(keyTarget('ArrowRight', '2026-10-31'), '2026-11-01');
  assert.equal(keyTarget('ArrowUp', '2026-10-14'), '2026-10-07');
  assert.equal(keyTarget('ArrowDown', '2026-10-14'), '2026-10-21');
  assert.equal(keyTarget('Home', '2026-10-14'), '2026-10-11');
  assert.equal(keyTarget('End', '2026-10-14'), '2026-10-17');
  assert.equal(keyTarget('PageUp', '2026-10-31'), '2026-09-30');
  assert.equal(keyTarget('PageDown', '2026-10-14'), '2026-11-14');
  assert.equal(keyTarget('a', '2026-10-14'), null);
});

test('dayStatus', () => {
  const today = '2026-10-20';
  assert.equal(dayStatus('2026-10-21', undefined, today), 'future');
  assert.equal(dayStatus('2026-10-19', undefined, today), 'empty');
  assert.equal(dayStatus('2026-10-19', entry('2026-10-19'), today), 'diet');
  assert.equal(dayStatus('2026-10-19', entry('2026-10-19', { diet: false }), today), 'missed');
});

test('dayLabel descreve o dia por extenso', () => {
  const today = '2026-10-20';
  assert.equal(
    dayLabel(
      '2026-10-12',
      entry('2026-10-12', { exercise: 'Musculação', exerciseMinutes: 45, sleepCategory: '6-8h' }),
      today,
    ),
    '12 de outubro: dieta cumprida, exercício 45 min, sono 6–8h',
  );
  assert.equal(
    dayLabel(
      '2026-10-13',
      entry('2026-10-13', {
        diet: false,
        sleepCategory: '<6h',
        studied: true,
        studyHours: '>4h',
        cheatMeal: true,
        cheatMealDesc: 'Pizza',
      }),
      today,
    ),
    '13 de outubro: dieta não cumprida, sono menos de 6h, estudo mais de 4h, refeição livre: Pizza',
  );
  // Exercício sem tipo também conta (pelos minutos).
  assert.equal(
    dayLabel('2026-10-14', entry('2026-10-14', { exercise: '', exerciseMinutes: 45 }), today),
    '14 de outubro: dieta cumprida, exercício 45 min',
  );
  assert.equal(dayLabel('2026-10-20', undefined, today), '20 de outubro, hoje: sem registro');
  assert.equal(dayLabel('2026-10-25', undefined, today), '25 de outubro: dia futuro');
  assert.equal(dayLabel('2025-10-12', undefined, today), '12 de outubro de 2025: sem registro');
});

test('monthSummary conta só os registros do mês', () => {
  const summary = monthSummary(
    [
      entry('2026-09-30'),
      entry('2026-10-01'),
      entry('2026-10-02', { diet: false, cheatMeal: true }),
      entry('2026-10-03', { cheatMeal: true }),
    ],
    '2026-10',
  );
  assert.deepEqual(summary, { recorded: 3, dietDays: 2, missedDays: 1, cheatDays: 2 });
});
