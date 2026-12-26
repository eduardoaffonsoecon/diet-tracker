import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  HEART_DETAIL_DAYS,
  HEART_KEY,
  HEART_UNSENT_KEY,
  createHeartStore,
  heartAxis,
  heartChartData,
  peakPattern,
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

const fakeNative = (days, fail, details = {}) => ({
  calls: [],
  detailCalls: [],
  async readHeartDetails(dates) {
    this.detailCalls.push(dates.join(' '));
    if (details instanceof Error) throw details;
    return Object.fromEntries(dates.filter((date) => details[date]).map((date) => [date, details[date]]));
  },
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
  assert.deepEqual(normalizeHeartDay({ ...day(72), maxAt: '18:42' }), { ...day(72), maxAt: '18:42' });
  assert.deepEqual(normalizeHeartDay({ ...day(72), maxAt: '25:00' }), day(72));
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

// As 24 horas com medida só em algumas: hoursText({ 7: '60/55/70' }).
const hoursText = (hours) => Array.from({ length: 24 }, (_, hour) => hours[hour] ?? '').join(',');
const WALK = { type: 'walking', at: '18:20', minutes: 40, avg: 110, max: 128, maxAt: '18:42' };

test('o detalhe do dia: lido uma vez nos dias passados, e sempre em hoje e ontem, que ainda mudam', async () => {
  firebase.heart = { '2026-12-10': day(72) };
  const store = open();
  const days = { '2026-12-10': beats(72), '2026-12-20': beats(68) };
  const details = {
    '2026-12-10': { maxAt: '07:10', hours: hoursText({ 7: '72/52/132' }) },
    '2026-12-20': { maxAt: '18:42', hours: hoursText({ 18: '68/48/128' }), workouts: [WALK] },
  };
  const native = fakeNative(days, null, details);
  const sync = () => syncHeart({ store, native, allowed: true, today: '2026-12-20' });
  // O dia antigo, gravado sem o detalhe, também ganha o dele.
  assert.deepEqual((await sync()).changed, ['2026-12-10', '2026-12-20']);
  assert.deepEqual(firebase.heart['2026-12-20'], {
    ...beats(68),
    ...details['2026-12-20'],
    updatedAt: NOW.toISOString(),
  });
  assert.equal(firebase.heart['2026-12-10'].maxAt, '07:10');
  assert.deepEqual(native.detailCalls, ['2026-12-20 2026-12-10']);

  // Nada mudou: só hoje é lido de novo, e nada é gravado.
  assert.deepEqual((await sync()).changed, []);
  assert.deepEqual(native.detailCalls.slice(1), ['2026-12-20']);

  // Uma hora nova, com a média do dia igual, também conta como mudança.
  details['2026-12-20'].hours = hoursText({ 18: '68/48/128', 19: '68/60/80' });
  assert.deepEqual((await sync()).changed, ['2026-12-20']);

  // Um dia passado que mudou de números é lido outra vez.
  days['2026-12-10'] = beats(75, 48, 150);
  details['2026-12-10'] = { maxAt: '20:05', hours: hoursText({ 20: '75/48/150' }) };
  await sync();
  assert.deepEqual(native.detailCalls.at(-1), '2026-12-20 2026-12-10');
  assert.equal(firebase.heart['2026-12-10'].maxAt, '20:05');

  // Sem a permissão dos exercícios, os que já se sabem ficam.
  delete details['2026-12-20'].workouts;
  await sync();
  assert.deepEqual(store.get()['2026-12-20'].workouts, [WALK]);
});

test('sem o detalhe, os números valem: não se pergunta de novo à toa, mas um erro é tentado outra vez', async () => {
  const days = { '2026-12-10': beats(68) };
  const store = open();
  const silent = fakeNative(days);
  for (let i = 0; i < 2; i++) await syncHeart({ store, native: silent, allowed: true, today: '2026-12-20' });
  assert.deepEqual(silent.detailCalls, ['2026-12-10']);
  assert.equal('hours' in firebase.heart['2026-12-10'], false);

  const other = open();
  const failing = fakeNative(days, null, new Error('limite de consultas'));
  for (let i = 0; i < 2; i++) await syncHeart({ store: other, native: failing, allowed: true, today: '2026-12-20' });
  assert.equal(failing.detailCalls.length, 2);
  assert.equal(other.get()['2026-12-10'].avg, 68);
});

test('um dia que ainda estava aberto na última leitura é lido de novo, mesmo com os números iguais', async () => {
  const details = { '2026-12-17': { hours: hoursText({ 8: '70/50/130' }) } };
  const native = fakeNative({ '2026-12-17': beats(70) }, null, details);
  await syncHeart({ store: open(new Date('2026-12-17T22:00:00.000Z')), native, allowed: true, today: '2026-12-17' });
  // A noite do dia 17 chegou depois, sem mudar a média, a mínima nem a máxima.
  details['2026-12-17'] = { hours: hoursText({ 8: '70/50/130', 21: '70/60/90' }), workouts: [WALK] };
  const store = open();
  await syncHeart({ store, native, allowed: true, today: '2026-12-20' });
  assert.deepEqual(store.get()['2026-12-17'].workouts, [WALK]);
  assert.match(store.get()['2026-12-17'].hours, /70\/60\/90/);
});

test('uma leitura do detalhe que falha fica devendo, sem apagar o que se tinha, mesmo depois de reabrir', async () => {
  const days = { '2026-12-12': beats(70) };
  const first = { '2026-12-12': { maxAt: '08:00', hours: hoursText({ 8: '70/50/130' }) } };
  await syncHeart({ store: open(), native: fakeNative(days, null, first), allowed: true, today: '2026-12-20' });
  days['2026-12-12'] = beats(72, 50, 130);
  await syncHeart({
    store: open(),
    native: fakeNative(days, null, new Error('limite')),
    allowed: true,
    today: '2026-12-20',
  });
  assert.deepEqual([firebase.heart['2026-12-12'].avg, firebase.heart['2026-12-12'].maxAt], [72, '08:00']);
  assert.equal(firebase.heart['2026-12-12'].hours, first['2026-12-12'].hours);
  const later = { '2026-12-12': { maxAt: '08:00', hours: hoursText({ 8: '72/50/130' }) } };
  const native = fakeNative(days, null, later);
  const store = open();
  await syncHeart({ store, native, allowed: true, today: '2026-12-20' });
  assert.equal(store.get()['2026-12-12'].hours, later['2026-12-12'].hours);
  await syncHeart({ store, native, allowed: true, today: '2026-12-20' });
  assert.deepEqual(native.detailCalls, ['2026-12-12']);
});

test('um exercício apagado no Samsung Health some daqui também', async () => {
  const hours = hoursText({ 18: '70/50/130' });
  const details = { '2026-12-20': { hours, workouts: [WALK] } };
  const native = fakeNative({ '2026-12-20': beats(70) }, null, details);
  const store = open();
  await syncHeart({ store, native, allowed: true, today: '2026-12-20' });
  assert.equal(store.get()['2026-12-20'].workouts.length, 1);
  details['2026-12-20'] = { hours, workouts: [] };
  await syncHeart({ store, native, allowed: true, today: '2026-12-20' });
  assert.equal('workouts' in store.get()['2026-12-20'], false);
});

test('celular novo sem conexão na primeira vez: nada é gravado por cima do que está na nuvem', async () => {
  const full = { ...day(72, 50, 140), hours: hoursText({ 8: '72/50/140' }) };
  firebase.heart = { '2026-12-19': full };
  firebase.online = false;
  const store = open();
  const native = fakeNative({ '2026-12-19': beats(95, 80, 110) });
  await syncHeart({ store, native, allowed: true, today: '2026-12-20' });
  firebase.online = true;
  await syncHeart({ store, native, allowed: true, today: '2026-12-20' });
  assert.deepEqual(firebase.heart['2026-12-19'], full);
  assert.deepEqual(writes(), []);
});

test('o detalhe do mês chega aos poucos, do dia mais novo para o mais antigo', async () => {
  const dates = Array.from({ length: 15 }, (_, i) => `2026-12-${String(i + 6).padStart(2, '0')}`);
  const details = Object.fromEntries(dates.map((date) => [date, { hours: hoursText({ 8: '70/50/130' }) }]));
  const native = fakeNative(Object.fromEntries(dates.map((date) => [date, beats(70)])), null, details);
  const store = open();
  const sync = () => syncHeart({ store, native, allowed: true, today: '2026-12-20' });
  await sync();
  assert.equal(native.detailCalls[0].split(' ').length, HEART_DETAIL_DAYS);
  assert.equal(native.detailCalls[0].split(' ')[0], '2026-12-20');
  await sync();
  assert.ok(Object.values(store.get()).every(({ hours }) => hours));
});

test('meses sem abrir o app: a leitura seguinte começa onde a última parou', async () => {
  const native = fakeNative({});
  await syncHeart({ store: open(new Date('2026-09-10T15:00:00.000Z')), native, allowed: true, today: '2026-09-10' });
  await syncHeart({ store: open(), native, allowed: true, today: '2026-12-20' });
  await syncHeart({ store: open(), native, allowed: true, today: '2026-12-20' });
  assert.deepEqual(native.calls, ['2026-08-12 2026-09-10', '2026-09-09 2026-12-20', '2026-11-21 2026-12-20']);
});

test('peakPattern diz em que parte do dia o pico mais acontece, com dias suficientes', () => {
  const at = (...times) =>
    Object.fromEntries(times.map((maxAt, i) => [`2026-12-${String(i + 1).padStart(2, '0')}`, { ...day(70), maxAt }]));
  const pattern = (heart) => peakPattern(heart, null, '2026-12-20');
  assert.deepEqual(pattern(at('18:00', '19:30', '23:59', '07:00', '20:10')), { label: 'à noite', count: 4, days: 5 });
  assert.equal(pattern(at('05:00', '06:00', '11:59', '12:00', '04:59')).label, 'de manhã');
  assert.equal(pattern(at('18:00', '19:30', '20:10', '21:00')), null); // só 4 dias
  assert.equal(pattern(at('18:00', '19:30', '07:00', '08:00', '13:00', '14:00')), null); // sem maioria
  assert.equal(pattern({ ...at('18:00', '19:30', '20:10', '21:00'), '2026-12-10': day(70) }), null); // um sem hora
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
  const native = fakeNative({ '2026-12-20': beats(68) });
  const store = open();
  await store.load(); // a nuvem já respondeu uma vez neste aparelho
  firebase.online = false;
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
  // Um backup de antes da hora do pico não a apaga; um com a hora a traz.
  const timed = { ...day(70), maxAt: '18:42' };
  assert.deepEqual(planHeartImport({ '2026-12-17': day(70) }, { '2026-12-17': timed }).replaced, []);
  assert.deepEqual(planHeartImport({ '2026-12-17': timed }, { '2026-12-17': day(70) }).writes, { '2026-12-17': timed });
  // O mesmo com as 24 horas e os exercícios.
  const full = { ...timed, hours: hoursText({ 18: '70/50/130' }), workouts: [WALK] };
  assert.deepEqual(planHeartImport({ '2026-12-17': timed }, { '2026-12-17': full }).replaced, []);
  assert.deepEqual(planHeartImport({ '2026-12-17': full }, { '2026-12-17': timed }).writes, { '2026-12-17': full });
});

test('summarizeHeart: a média das médias diárias e os dias de menor e maior média', () => {
  const heart = { '2026-12-01': day(90), '2026-12-17': day(70), '2026-12-18': day(75), '2026-12-20': day(68) };
  assert.deepEqual(summarizeHeart(heart, '2026-12-14', '2026-12-20'), {
    days: 3,
    average: 71,
    lowest: { date: '2026-12-20', avg: 68 },
    highest: { date: '2026-12-18', avg: 75 },
    peak: { date: '2026-12-18', max: 135, at: null },
  });
  // O maior pico do período é uma medida: nem sempre é do dia de maior média.
  const calm = { ...heart, '2026-12-17': { ...day(70, 50, 171), maxAt: '18:42' } };
  assert.deepEqual(summarizeHeart(calm, '2026-12-14', '2026-12-20').peak, {
    date: '2026-12-17',
    max: 171,
    at: '18:42',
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
