import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  HEART_KEY,
  HEART_UNSENT_KEY,
  createHeartStore,
  heartAxis,
  heartChartData,
  normalizeHeart,
  normalizeHeartDay,
  planHeartImport,
  readCachedHeart,
  summarizeHeart,
  syncHeart,
} from './heart.js';

const BASE = 'https://fake.firebaseio.test';
const PATH = '/users/eu/heart';
const NOW = new Date('2026-12-20T15:02:00.000Z');

// Firebase falso em memória para /users/eu/heart, com interruptor de conexão e status forçado.
function fakeFirebase() {
  const fake = {
    heart: {},
    calls: [],
    online: true,
    status: 200,
    async fetch(url, { method = 'GET', body } = {}) {
      const path = url.replace(BASE, '');
      fake.calls.push(`${method} ${path}`);
      if (!fake.online) throw new TypeError('Failed to fetch');
      if (fake.status !== 200 && method !== 'GET') return { ok: false, status: fake.status, json: async () => null };
      if (method === 'GET') return { ok: true, status: 200, json: async () => structuredClone(fake.heart) };
      fake.heart[path.slice(PATH.length + 1, -'.json'.length)] = JSON.parse(body);
      return { ok: true, status: 200, json: async () => null };
    },
  };
  return fake;
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

const fakeNative = (days, fail) => ({
  calls: [],
  async readDailyHeartRate(start, end) {
    this.calls.push(`${start} ${end}`);
    if (fail) throw fail;
    return Object.fromEntries(Object.entries(days).filter(([date]) => date >= start && date <= end));
  },
});

let firebase;
let storage;
const open = (now = NOW) =>
  createHeartStore({ baseUrl: BASE, userId: 'eu', storage, fetchImpl: firebase.fetch, now: () => now });
const beats = (avg, min = avg - 20, max = avg + 60) => ({ avg, min, max });
const day = (avg, min, max, updatedAt = '2026-12-19T23:00:00.000Z') => ({ ...beats(avg, min, max), updatedAt });
const writes = () => firebase.calls.filter((call) => !call.startsWith('GET'));

beforeEach(() => {
  firebase = fakeFirebase();
  storage = memoryStorage();
});

test('normalizeHeartDay aceita de 30 a 230 bpm, com mínima <= média <= máxima', () => {
  assert.deepEqual(normalizeHeartDay(day(72)), day(72));
  assert.deepEqual(normalizeHeartDay({ avg: 71.6, min: 30, max: 230, extra: 1, updatedAt: 3 }), beats(72, 30, 230));
  assert.deepEqual(normalizeHeartDay(beats(64, 64, 64)), beats(64, 64, 64));
  for (const bad of [
    null,
    72,
    [],
    {},
    { avg: 72 },
    beats(72, 29),
    beats(72, 52, 231),
    beats(50, 51, 90),
    beats(91, 51, 90),
    beats(0, 0, 0),
    { avg: '72', min: 50, max: 90 },
    { avg: NaN, min: 50, max: 90 },
  ]) {
    assert.equal(normalizeHeartDay(bad), null, JSON.stringify(bad));
  }
});

test('normalizeHeart fica só com datas e dias válidos; a cópia local corrompida vira vazia', () => {
  assert.deepEqual(normalizeHeart(null), {});
  assert.deepEqual(normalizeHeart([day(72)]), {});
  assert.deepEqual(normalizeHeart({ '2026-12-19': day(72), '2026-02-30': day(70), hoje: day(70), '2026-12-18': 70 }), {
    '2026-12-19': day(72),
  });
  storage.setItem(HEART_KEY, '{quebrado');
  assert.deepEqual(readCachedHeart(storage), {});
  assert.deepEqual(open().get(), {});
});

test('sem permissão e sem dado, nenhuma requisição e nenhuma leitura', async () => {
  const native = fakeNative({ '2026-12-20': beats(70) });
  assert.deepEqual(await syncHeart({ store: open(), native, today: '2026-12-20' }), { changed: [] });
  assert.deepEqual(firebase.calls, []);
  assert.deepEqual(native.calls, []);
});

test('sem permissão, mas com dias já guardados aqui (o site), só baixa da nuvem', async () => {
  firebase.heart = { '2026-12-19': day(72) };
  await open().load();
  firebase.heart['2026-12-20'] = day(75);
  firebase.calls.length = 0;
  const store = open();
  const native = fakeNative({});
  await syncHeart({ store, native, today: '2026-12-20' });
  assert.deepEqual(firebase.calls, [`GET ${PATH}.json`]);
  assert.deepEqual(native.calls, []);
  assert.deepEqual(Object.keys(store.get()), ['2026-12-19', '2026-12-20']);
});

test('com a permissão, lê os últimos 30 dias e grava só os que mudaram', async () => {
  firebase.heart = { '2026-12-18': day(72), '2026-12-19': day(75) };
  const store = open();
  const native = fakeNative({
    '2026-11-20': beats(60),
    '2026-12-18': beats(72),
    '2026-12-19': beats(76, 55, 135),
    '2026-12-20': beats(68),
  });
  const result = await syncHeart({ store, native, allowed: true, today: '2026-12-20' });
  assert.deepEqual(native.calls, ['2026-11-21 2026-12-20']);
  assert.deepEqual(result.changed, ['2026-12-19', '2026-12-20']);
  assert.deepEqual(writes(), [`PUT ${PATH}/2026-12-19.json`, `PUT ${PATH}/2026-12-20.json`]);
  assert.deepEqual(firebase.heart['2026-12-20'], { ...beats(68), updatedAt: NOW.toISOString() });

  // A mesma leitura de novo só baixa, não grava nada.
  firebase.calls.length = 0;
  await syncHeart({ store, native, allowed: true, today: '2026-12-20' });
  assert.deepEqual(firebase.calls, [`GET ${PATH}.json`]);
});

test('um dia sem medida nunca vira zero nem apaga o que já existe', async () => {
  firebase.heart = { '2026-12-19': day(75) };
  const store = open();
  const native = fakeNative({ '2026-12-18': { avg: 0, min: 0, max: 0 }, '2026-12-17': null });
  assert.deepEqual((await syncHeart({ store, native, allowed: true, today: '2026-12-20' })).changed, []);
  assert.deepEqual(writes(), []);
  assert.deepEqual(store.get(), { '2026-12-19': day(75) });
});

test('erro do Health Connect: devolve o erro e fica com o que há', async () => {
  firebase.heart = { '2026-12-19': day(75) };
  const store = open();
  const error = new Error('limite de consultas');
  const result = await syncHeart({ store, native: fakeNative({}, error), allowed: true, today: '2026-12-20' });
  assert.deepEqual(result, { changed: [], error });
  assert.deepEqual(store.get(), { '2026-12-19': day(75) });
});

test('offline: o dia lido aparece na hora, fica na fila e sobe depois', async () => {
  firebase.online = false;
  const native = fakeNative({ '2026-12-20': beats(68) });
  const store = open();
  await syncHeart({ store, native, allowed: true, today: '2026-12-20' });
  assert.equal(store.get()['2026-12-20'].avg, 68);
  assert.deepEqual(JSON.parse(storage.getItem(HEART_UNSENT_KEY)), ['2026-12-20']);

  firebase.online = true;
  firebase.calls.length = 0;
  const reopened = open();
  assert.equal(reopened.pendingCount(), 1);
  await reopened.load();
  assert.deepEqual(firebase.calls, [`PUT ${PATH}/2026-12-20.json`, `GET ${PATH}.json`]);
  assert.equal(reopened.pendingCount(), 0);
});

test('banco apagado: os dias daqui ficam e voltam para a nuvem', async () => {
  firebase.heart = { '2026-12-18': day(72), '2026-12-19': day(75) };
  await open().load();
  firebase.heart = {};
  const reopened = open();
  await syncHeart({ store: reopened, native: fakeNative({}), today: '2026-12-20' });
  assert.deepEqual(firebase.heart, { '2026-12-18': day(72), '2026-12-19': day(75) });
  assert.equal(reopened.pendingCount(), 0);
});

test('celular novo: uma leitura parcial não troca o dia que o antigo gravou', async () => {
  firebase.heart = { '2026-12-19': day(72, 50, 140) };
  const store = open();
  await store.load();
  // Só um pedaço do dia: a mínima ou a máxima já gravada não está nele.
  assert.deepEqual((await store.saveReadings({ '2026-12-19': beats(95, 80, 110) })).changed, []);
  assert.deepEqual((await store.saveReadings({ '2026-12-19': beats(66, 50, 110) })).changed, []);
  // O dia inteiro (a faixa abrange a gravada) vale, e uma correção daqui para menos também.
  assert.deepEqual((await store.saveReadings({ '2026-12-19': beats(74, 49, 140) })).changed, ['2026-12-19']);
  assert.deepEqual((await store.saveReadings({ '2026-12-19': beats(73, 52, 138) })).changed, ['2026-12-19']);
});

test('planHeartImport compara pela data e não volta no tempo', () => {
  const later = (d) => ({ ...d, updatedAt: '2026-12-20T10:00:00.000Z' });
  const here = { '2026-12-17': day(70), '2026-12-18': day(72), '2026-12-19': later(day(75)) };
  const file = {
    '2026-12-16': day(66),
    '2026-12-17': day(70),
    '2026-12-18': later(day(73)),
    '2026-12-19': day(60),
    '2026-12-20': beats(20),
  };
  const plan = planHeartImport(file, here);
  assert.deepEqual(
    [plan.added, plan.replaced, plan.same],
    [['2026-12-16'], ['2026-12-18'], ['2026-12-17', '2026-12-19']],
  );
  assert.equal(plan.total, 4);
  assert.deepEqual(plan.writes, { '2026-12-16': day(66), '2026-12-18': later(day(73)) });
});

test('summarizeHeart: a média das médias diárias e os dias de menor e maior média', () => {
  const heart = { '2026-12-01': day(90), '2026-12-17': day(70), '2026-12-18': day(75), '2026-12-20': day(68) };
  assert.deepEqual(summarizeHeart(heart, '2026-12-14', '2026-12-20'), {
    days: 3,
    average: 71,
    lowest: { date: '2026-12-20', avg: 68 },
    highest: { date: '2026-12-18', avg: 75 },
  });
  assert.equal(summarizeHeart(heart, null, '2026-12-20').days, 4);
  assert.equal(summarizeHeart(heart, '2026-12-02', '2026-12-16'), null);
  assert.equal(summarizeHeart({}, null, '2026-12-20'), null);
});

test('heartChartData interrompe a linha nos dias sem medida e marca o dia sem vizinho', () => {
  const heart = { '2026-12-14': day(70), '2026-12-15': day(72), '2026-12-17': day(75, 50, 140) };
  const points = heartChartData(heart, '2026-12-10', '2026-12-20');
  assert.deepEqual(
    points.map(({ date, avg, alone }) => [date, avg, alone]),
    [
      ['2026-12-14', 70, false],
      ['2026-12-15', 72, false],
      ['2026-12-16', null, false],
      ['2026-12-17', 75, true],
    ],
  );
  assert.deepEqual([points[3].min, points[3].max], [50, 140]);
  assert.deepEqual(heartChartData(heart, '2026-12-18', '2026-12-20'), []);
});

test('heartAxis usa marcas redondas que cobrem os valores, com no máximo 5 intervalos', () => {
  const axis = (...values) => heartAxis([...values.map((avg) => ({ avg })), { avg: null }]);
  assert.deepEqual(axis(68, 76), { domain: [65, 80], ticks: [65, 70, 75, 80] });
  assert.deepEqual(axis(72), { domain: [70, 75], ticks: [70, 75] });
  assert.deepEqual(axis(55, 110).domain, [40, 120]);
  for (const range of [axis(68, 76), axis(55, 110), axis(30, 230)]) assert.ok(range.ticks.length <= 6);
});
