import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizePlan, normalizeTime, sanitizeDailySteps, toDateRange, toLocalDay } from './plan.js';

test('toLocalDay aceita AAAA-MM-DD, ISO completo e Date, e recusa datas inválidas', () => {
  assert.equal(toLocalDay('2026-12-20'), '2026-12-20');
  assert.equal(toLocalDay(' 2026-12-20T23:59:00-03:00 '), '2026-12-20');
  assert.equal(toLocalDay(new Date(2026, 11, 20, 23, 30)), '2026-12-20');
  assert.equal(toLocalDay('2026-02-30'), null);
  assert.equal(toLocalDay('20/12/2026'), null);
  assert.equal(toLocalDay(new Date('x')), null);
  assert.equal(toLocalDay(undefined), null);
});

test('toDateRange exige início antes (ou igual) ao fim', () => {
  assert.deepEqual(toDateRange('2026-12-01', '2026-12-20'), { start: '2026-12-01', end: '2026-12-20' });
  assert.deepEqual(toDateRange('2026-12-20', '2026-12-20'), { start: '2026-12-20', end: '2026-12-20' });
  assert.equal(toDateRange('2026-12-21', '2026-12-20'), null);
  assert.equal(toDateRange('2026-12-01', 'ontem'), null);
});

test('sanitizeDailySteps mantém só datas válidas com contagens não negativas', () => {
  assert.deepEqual(
    sanitizeDailySteps({ '2026-12-19': 8123, '2026-12-20': '3240', x: 5, '2026-12-18': -1, '2026-12-17': 'abc' }),
    { '2026-12-19': 8123, '2026-12-20': 3240 },
  );
  assert.deepEqual(sanitizeDailySteps(null), {});
  assert.deepEqual(sanitizeDailySteps('nada'), {});
});

test('normalizeTime completa a hora com zero e recusa horários impossíveis', () => {
  assert.equal(normalizeTime('7:05'), '07:05');
  assert.equal(normalizeTime('18:30'), '18:30');
  assert.equal(normalizeTime('24:00'), null);
  assert.equal(normalizeTime('18:7'), null);
  assert.equal(normalizeTime(1830), null);
});

test('normalizePlan limpa dias, horário e meta', () => {
  assert.deepEqual(
    normalizePlan({
      enabled: true,
      days: [5, 1, 1, 7, -1, 2.5, '3', 0],
      time: '7:05',
      onlyIfBelowGoal: 1,
      stepGoal: '8000',
    }),
    { enabled: true, days: [0, 1, 5], time: '07:05', onlyIfBelowGoal: true, stepGoal: 8000 },
  );
  assert.deepEqual(normalizePlan({ enabled: false, days: [1], time: '' }), {
    enabled: false,
    days: [1],
    time: '18:00',
    onlyIfBelowGoal: false,
    stepGoal: 0,
  });
  assert.deepEqual(normalizePlan(), { enabled: false, days: [], time: '18:00', onlyIfBelowGoal: false, stepGoal: 0 });
  assert.equal(normalizePlan({ enabled: true, days: [1], time: '18:00', stepGoal: -5 }).stepGoal, 0);
});

test('normalizePlan recusa horário inválido só quando há lembretes para agendar', () => {
  assert.throws(() => normalizePlan({ enabled: true, days: [1], time: '25:00' }), TypeError);
  assert.doesNotThrow(() => normalizePlan({ enabled: true, days: [], time: '25:00' }));
  assert.doesNotThrow(() => normalizePlan({ enabled: false, days: [1], time: '25:00' }));
});
