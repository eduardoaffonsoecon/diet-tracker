import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  HEALTH_TYPES,
  normalizeDaySummary,
  normalizeHealthPermissions,
  normalizeLogPlan,
  normalizePlan,
  normalizeTime,
  sanitizeDailyHeart,
  sanitizeHeartPeaks,
  sanitizeDailySteps,
  sanitizeDietDays,
  sanitizeHealthTypes,
  sanitizeLoggedDays,
  toDateRange,
  toLocalDay,
} from './plan.js';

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

test('normalizeLogPlan: ligado exige horário válido; desligado usa 21:00; pesagem no domingo', () => {
  const off = { enabled: false, time: '21:00', weighInDay: 0, photosFrom: null };
  assert.deepEqual(normalizeLogPlan({ enabled: true, time: '9:05' }), { ...off, enabled: true, time: '09:05' });
  assert.deepEqual(normalizeLogPlan({ enabled: false, time: 'x' }), off);
  assert.deepEqual(normalizeLogPlan(), off);
  assert.equal(normalizeLogPlan({ photosFrom: '2027-01-10' }).photosFrom, '2027-01-10');
  for (const bad of ['10/01', '', 5, undefined]) assert.equal(normalizeLogPlan({ photosFrom: bad }).photosFrom, null);
  assert.equal(normalizeLogPlan({ enabled: true, time: '21:00', weighInDay: 3 }).weighInDay, 3);
  for (const day of [7, -1, 1.5, '3', null]) assert.equal(normalizeLogPlan({ weighInDay: day }).weighInDay, 0);
  assert.throws(() => normalizeLogPlan({ enabled: true, time: '24:00' }), TypeError);
});

test('sanitizeLoggedDays mantém datas válidas, sem repetição, em ordem e no máximo 31', () => {
  assert.deepEqual(sanitizeLoggedDays(['2026-12-21', '2026-12-20', 'x', '2026-02-30', '2026-12-21', 5]), [
    '2026-12-20',
    '2026-12-21',
  ]);
  assert.deepEqual(sanitizeLoggedDays(null), []);
  const many = Array.from({ length: 40 }, (_, i) => `2026-11-${String((i % 30) + 1).padStart(2, '0')}`);
  assert.equal(sanitizeLoggedDays(many).length, 30);
  const longer = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10));
  assert.deepEqual(sanitizeLoggedDays(longer), longer.slice(-31));
});

test('sanitizeDietDays mantém só datas válidas com valor booleano, em ordem e no máximo 31', () => {
  const days = { '2026-12-21': false, '2026-12-20': true, x: true, '2026-02-30': true, '2026-12-19': 'sim' };
  assert.deepEqual(sanitizeDietDays(days), { '2026-12-20': true, '2026-12-21': false });
  assert.deepEqual(Object.keys(sanitizeDietDays(days)), ['2026-12-20', '2026-12-21']);
  for (const invalid of [null, undefined, 'x', 5, ['2026-12-20']]) assert.deepEqual(sanitizeDietDays(invalid), {});
  const many = Object.fromEntries(
    Array.from({ length: 40 }, (_, i) => [new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10), i % 2 === 0]),
  );
  const kept = Object.keys(sanitizeDietDays(many));
  assert.equal(kept.length, 31);
  assert.equal(kept[0], '2026-01-10');
  assert.equal(kept.at(-1), '2026-02-09');
});

test('normalizeHealthPermissions e sanitizeHealthTypes aceitam só os tipos conhecidos', () => {
  assert.deepEqual(normalizeHealthPermissions({ steps: true, sleep: 'sim', weight: true, extra: true }), {
    steps: true,
    sleep: false,
    exercise: false,
    weight: true,
    heart: false,
  });
  assert.deepEqual(normalizeHealthPermissions(null), {
    steps: false,
    sleep: false,
    exercise: false,
    weight: false,
    heart: false,
  });
  assert.deepEqual(sanitizeHealthTypes(['heart', 'weight', 'sleep', 'outro', 'sleep']), ['sleep', 'weight', 'heart']);
  assert.deepEqual(sanitizeHealthTypes('sleep'), []);
  assert.deepEqual(HEALTH_TYPES, ['steps', 'sleep', 'exercise', 'weight', 'heart']);
});

test('sanitizeHeartPeaks só deixa datas e horários válidos', () => {
  assert.deepEqual(
    sanitizeHeartPeaks({ '2026-12-20': '18:42', '2026-12-19': '7:05', ontem: '10:00', '2026-12-18': 9 }),
    {
      '2026-12-20': '18:42',
      '2026-12-19': '07:05',
    },
  );
  assert.deepEqual(sanitizeHeartPeaks(null), {});
});

test('sanitizeDailyHeart só deixa datas e batimentos válidos; dia sem medida não vira zero', () => {
  assert.deepEqual(
    sanitizeDailyHeart({
      '2026-12-18': { avg: 71.6, min: 50, max: 140 },
      '2026-12-19': { avg: 0, min: 0, max: 0 },
      '2026-12-20': { avg: 72, min: null, max: 140 },
      '2026-02-30': { avg: 72, min: 50, max: 140 },
    }),
    { '2026-12-18': { avg: 72, min: 50, max: 140 } },
  );
  assert.deepEqual(sanitizeDailyHeart(undefined), {});
});

test('normalizeDaySummary descarta minutos e pesos inválidos', () => {
  assert.deepEqual(
    normalizeDaySummary({
      sleepMinutes: 432.4,
      exercises: [
        { type: 'walking', minutes: 35 },
        { type: '', minutes: '20' },
        { type: 'running', minutes: 0 },
        { type: 'biking', minutes: 2000 },
        null,
      ],
      weightKg: 82.44,
    }),
    {
      sleepMinutes: 432,
      exercises: [
        { type: 'walking', minutes: 35 },
        { type: 'other', minutes: 20 },
      ],
      weightKg: 82.44,
    },
  );
  assert.deepEqual(normalizeDaySummary(undefined), { sleepMinutes: null, exercises: [], weightKg: null });
  assert.deepEqual(normalizeDaySummary({ sleepMinutes: -5, exercises: 'x', weightKg: 'abc' }), {
    sleepMinutes: null,
    exercises: [],
    weightKg: null,
  });
  assert.equal(normalizeDaySummary({ weightKg: null }).weightKg, null);
});
