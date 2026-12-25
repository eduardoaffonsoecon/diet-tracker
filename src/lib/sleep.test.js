import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createSleepStore,
  heartAsleep,
  normalizeSleep,
  planSleepImport,
  readCachedSleep,
  sleepAndHeart,
  sleepStages,
  summarizeSleep,
  syncSleep,
} from './sleep.js';

const night = (minutes, from = '23:40', to = '07:05', extra = {}) => ({ minutes, from, to, ...extra });
const hoursText = (value) => Array.from({ length: 24 }, (_, hour) => value(hour)).join(',');

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

function open(cloud = {}) {
  const calls = [];
  const storage = memoryStorage();
  const fetchImpl = async (url, { method = 'GET', body } = {}) => {
    calls.push(`${method} ${url.replace('https://x.test/users/eu/', '')}`);
    if (method === 'GET') return { ok: true, status: 200, json: async () => structuredClone(cloud) };
    cloud[url.split('/').at(-1).replace('.json', '')] = JSON.parse(body);
    return { ok: true, status: 200, json: async () => null };
  };
  const store = createSleepStore({ baseUrl: 'https://x.test', userId: 'eu', storage, fetchImpl });
  return { store, calls, cloud, storage };
}

test('normalizeSleep: só noites com minutos e horários válidos', () => {
  assert.deepEqual(
    normalizeSleep({
      '2026-12-20': { ...night(430), deep: 80.4, rem: 0, extra: 1, updatedAt: 'x' },
      '2026-12-19': night(0),
      '2026-12-18': night(400, '25:00'),
      ontem: night(400),
      '2026-12-17': null,
    }),
    { '2026-12-20': { ...night(430), deep: 80, updatedAt: 'x' } },
  );
  assert.deepEqual(normalizeSleep([night(400)]), {});
  assert.deepEqual(readCachedSleep(memoryStorage()), {});
});

test('syncSleep: com a permissão, grava só as noites que mudaram; sem ela e sem dado, nada', async () => {
  const { store, calls, cloud, storage } = open({ '2026-12-19': night(400) });
  const nights = { '2026-12-19': night(400), '2026-12-20': night(430, '23:10', '06:40', { deep: 70 }) };
  const native = { readSleepNights: async (start, end) => (calls.push(`lê ${start} ${end}`), nights) };
  assert.deepEqual(await syncSleep({ store, native, today: '2026-12-20' }), { changed: [] });
  assert.deepEqual(calls, []);
  assert.deepEqual((await syncSleep({ store, native, allowed: true, today: '2026-12-20' })).changed, ['2026-12-20']);
  assert.deepEqual(calls, ['GET sleep.json', 'lê 2026-11-21 2026-12-20', 'PUT sleep/2026-12-20.json']);
  assert.equal(cloud['2026-12-20'].deep, 70);
  assert.equal(Object.keys(readCachedSleep(storage)).length, 2);
  const failing = {
    readSleepNights: async () => {
      throw new Error('limite');
    },
  };
  assert.equal(
    (await syncSleep({ store, native: failing, allowed: true, today: '2026-12-20' })).error.message,
    'limite',
  );
  assert.equal(Object.keys(store.get()).length, 2);
});

test('planSleepImport: pela data, sem trocar o que é igual', () => {
  const plan = planSleepImport(
    { '2026-12-19': night(400), '2026-12-20': night(430) },
    { '2026-12-19': { ...night(400), updatedAt: '2026-12-19T12:00:00.000Z' } },
  );
  assert.deepEqual([plan.added, plan.same], [['2026-12-20'], ['2026-12-19']]);
});

test('summarizeSleep: médias, com a hora de dormir dos dois lados da meia-noite', () => {
  const sleep = {
    '2026-12-18': night(420, '23:30', '07:00'),
    '2026-12-19': night(330, '00:30', '06:30'),
    '2026-12-20': night(450, '00:00', '07:45'),
  };
  assert.deepEqual(summarizeSleep(sleep, '2026-12-14', '2026-12-20'), {
    nights: 3,
    average: 400,
    bed: '00:00',
    wake: '07:05',
    drift: 20,
    short: 1,
    last: { date: '2026-12-20', ...night(450, '00:00', '07:45') },
  });
  assert.equal(summarizeSleep(sleep, '2026-12-20', '2026-12-20').drift, null);
  assert.equal(summarizeSleep(sleep, '2026-12-21', '2026-12-22'), null);
});

test('sleepStages: só as fases que o relógio registrou', () => {
  assert.deepEqual(sleepStages(night(400, '23:00', '06:00', { deep: 70, light: 250, awake: 20 })), [
    { key: 'deep', label: 'Profundo', minutes: 70 },
    { key: 'light', label: 'Leve', minutes: 250 },
  ]);
  assert.deepEqual(sleepStages(night(400)), []);
});

test('heartAsleep: as horas inteiras do dia dentro do sono', () => {
  const day = { hours: hoursText((hour) => (hour < 7 ? '52/48/60' : '80/70/99')) };
  assert.equal(heartAsleep(night(430), day), 52);
  // Dormiu depois da meia-noite: conta da primeira hora inteira em diante.
  assert.equal(heartAsleep(night(300, '02:30', '08:10'), day), 58); // 3h a 6h dormindo, 7h já mais alta
  assert.equal(heartAsleep(night(60, '05:40', '07:05'), day), null);
  assert.equal(heartAsleep(night(430), { avg: 70 }), null);
  assert.equal(heartAsleep(undefined, day), null);
});

test('sleepAndHeart: dormindo, e depois de noites curtas, com noites suficientes', () => {
  const dates = ['15', '16', '17', '18', '19', '20'].map((d) => `2026-12-${d}`);
  const hours = hoursText((hour) => (hour < 7 ? '54/48/60' : '80/70/99'));
  const sleep = Object.fromEntries(dates.map((date, i) => [date, night(i % 2 ? 330 : 430)]));
  const heart = Object.fromEntries(dates.map((date, i) => [date, { avg: i % 2 ? 78 : 73, hours }]));
  assert.deepEqual(sleepAndHeart(sleep, heart, null, '2026-12-20'), { asleep: 54, shortDiff: 5 });
  assert.deepEqual(sleepAndHeart(sleep, heart, '2026-12-19', '2026-12-20'), { asleep: null, shortDiff: null });
  assert.deepEqual(sleepAndHeart(sleep, {}, null, '2026-12-20'), { asleep: null, shortDiff: null });
});
