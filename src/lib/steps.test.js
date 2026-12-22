import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  STEPS_CHECKED_KEY,
  STEPS_KEY,
  STEPS_UNSENT_KEY,
  createStepsStore,
  formatSteps,
  normalizeStepDay,
  normalizeSteps,
  planStepsImport,
  readCachedSteps,
  stepsChartData,
  summarizeSteps,
  syncHealthSteps,
  updatedLabel,
} from './steps.js';

const BASE = 'https://fake.firebaseio.test';
const PATH = '/users/eu/steps';
const NOW = new Date('2026-12-20T15:02:00.000Z');

// Firebase falso em memória para /users/eu/steps, com interruptor de conexão e status forçado.
function fakeFirebase(initial = {}) {
  const fake = {
    steps: structuredClone(initial),
    calls: [],
    online: true,
    status: 200,
    async fetch(url, { method = 'GET', body } = {}) {
      const path = url.replace(BASE, '');
      fake.calls.push(`${method} ${path}`);
      if (!fake.online) throw new TypeError('Failed to fetch');
      if (fake.status !== 200 && method !== 'GET') return { ok: false, status: fake.status, json: async () => null };
      if (method === 'GET') return { ok: true, status: 200, json: async () => structuredClone(fake.steps) };
      const date = decodeURIComponent(path.slice(PATH.length + 1, -'.json'.length));
      if (method === 'PUT') fake.steps[date] = JSON.parse(body);
      return { ok: true, status: 200, json: async () => null };
    },
  };
  return fake;
}

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

// Funções nativas falsas (mesmo contrato de src/native/index.js), com registro das chamadas.
function fakeNative({ native = true, health = 'granted', days = {}, fail = null } = {}) {
  const fake = {
    calls: [],
    days,
    health,
    isNativeApp: () => native,
    async getHealthStatus() {
      fake.calls.push('getHealthStatus');
      return fake.health;
    },
    async readDailySteps(start, end) {
      fake.calls.push(`readDailySteps ${start} ${end}`);
      if (fail) throw fail;
      return Object.fromEntries(Object.entries(fake.days).filter(([date]) => date >= start && date <= end));
    },
  };
  return fake;
}

let firebase;
let storage;
const open = () =>
  createStepsStore({ baseUrl: BASE, userId: 'eu', storage, fetchImpl: firebase.fetch, now: () => NOW });
const day = (count, updatedAt = '2026-12-19T23:00:00.000Z') => ({ count, source: 'health-connect', updatedAt });
const writes = () => firebase.calls.filter((call) => !call.startsWith('GET'));

beforeEach(() => {
  firebase = fakeFirebase();
  storage = memoryStorage();
});

test('normalizeStepDay aceita o formato gravado e descarta valores inválidos', () => {
  assert.deepEqual(normalizeStepDay(day(8240)), day(8240));
  assert.deepEqual(normalizeStepDay({ count: '5120.6', source: 3, extra: 1 }), { count: 5121 });
  assert.deepEqual(normalizeStepDay(4200), { count: 4200 });
  assert.deepEqual(normalizeStepDay({ count: 0 }), { count: 0 });
  for (const bad of [null, 'muitos', { count: -1 }, { count: Infinity }, { count: 1e7 }, { count: '' }, [], {}]) {
    assert.equal(normalizeStepDay(bad), null, JSON.stringify(bad));
  }
});

test('normalizeSteps fica só com datas válidas', () => {
  assert.deepEqual(normalizeSteps(null), {});
  assert.deepEqual(normalizeSteps([1, 2]), {});
  assert.deepEqual(
    normalizeSteps({ '2026-12-19': day(9000), '2026-02-30': day(1), ontem: day(2), '2026-12-18': { count: 'x' } }),
    { '2026-12-19': day(9000) },
  );
});

test('load baixa os passos da nuvem, valida e guarda a cópia local', async () => {
  firebase.steps = { '2026-12-19': day(9120), '2026-12-18': { count: -5 } };
  const store = open();
  assert.deepEqual(store.get(), {});
  const { days, status } = await store.load();
  assert.equal(status, 'synced');
  assert.deepEqual(days, { '2026-12-19': day(9120) });
  assert.deepEqual(JSON.parse(storage.getItem(STEPS_KEY)), { '2026-12-19': day(9120) });
  assert.deepEqual(firebase.calls, [`GET ${PATH}.json`]);
  assert.deepEqual(readCachedSteps(storage), { '2026-12-19': day(9120) });

  // Sem conexão, vale a cópia local (também ao reabrir).
  firebase.online = false;
  const offline = open();
  assert.deepEqual(offline.get(), { '2026-12-19': day(9120) });
  assert.equal((await offline.load()).status, 'offline');
});

test('banco apagado: os passos daqui ficam e voltam para a nuvem', async () => {
  firebase.steps = { '2026-12-18': day(7000), '2026-12-19': day(9120) };
  await open().load();
  firebase.steps = {};
  firebase.calls.length = 0;
  const reopened = open();
  const { days, status } = await reopened.load();
  assert.equal(status, 'synced');
  assert.deepEqual(days, { '2026-12-18': day(7000), '2026-12-19': day(9120) });
  assert.deepEqual(writes(), [`PUT ${PATH}/2026-12-18.json`, `PUT ${PATH}/2026-12-19.json`]);
  assert.equal(reopened.pendingCount(), 0);
});

test('cópia local corrompida começa vazia', () => {
  storage.setItem(STEPS_KEY, '{quebrado');
  storage.setItem(STEPS_UNSENT_KEY, '"lixo"');
  const store = open();
  assert.deepEqual(store.get(), {});
  assert.equal(store.pendingCount(), 0);
  assert.deepEqual(readCachedSteps(storage), {});
});

test('saveReadings grava só os dias que mudaram, com fonte e horário', async () => {
  firebase.steps = { '2026-12-18': day(7400), '2026-12-19': day(9120) };
  const store = open();
  await store.load();

  const result = await store.saveReadings({ '2026-12-18': 7400, '2026-12-19': 9500, '2026-12-20': 2310 });
  assert.deepEqual(result.changed, ['2026-12-19', '2026-12-20']);
  assert.equal(result.synced, true);
  assert.deepEqual(writes(), [`PUT ${PATH}/2026-12-19.json`, `PUT ${PATH}/2026-12-20.json`]);
  const fresh = { count: 9500, source: 'health-connect', updatedAt: NOW.toISOString() };
  assert.deepEqual(firebase.steps['2026-12-19'], fresh);
  assert.deepEqual(store.get()['2026-12-19'], fresh);
  assert.deepEqual(store.get()['2026-12-18'], day(7400)); // intacto
  assert.equal(store.checkedAt(), NOW.toISOString());
  assert.equal(storage.getItem(STEPS_CHECKED_KEY), NOW.toISOString());

  // A mesma leitura de novo não grava nada, mas atualiza a hora da leitura.
  const calls = firebase.calls.length;
  assert.deepEqual((await store.saveReadings({ '2026-12-19': 9500, '2026-12-20': 2310 })).changed, []);
  assert.equal(firebase.calls.length, calls);
});

test('saveReadings ignora dias com 0 passos que ainda não existem e valores inválidos', async () => {
  const store = open();
  await store.load();
  const result = await store.saveReadings({ '2026-12-17': 0, '2026-12-18': -3, ruim: 5, '2026-12-19': 1e9 });
  assert.deepEqual(result.changed, []);
  assert.deepEqual(writes(), []);

  // Já existindo, uma correção para 0 é gravada.
  await store.saveReadings({ '2026-12-16': 120 });
  assert.deepEqual((await store.saveReadings({ '2026-12-16': 0 })).changed, ['2026-12-16']);
  assert.equal(firebase.steps['2026-12-16'].count, 0);
});

test('offline: os dias lidos ficam pendentes, aparecem na hora e sobem no próximo load', async () => {
  firebase.steps = { '2026-12-19': day(9120) };
  const store = open();
  await store.load();
  firebase.online = false;

  const result = await store.saveReadings({ '2026-12-19': 9300, '2026-12-20': 1800 });
  assert.equal(result.synced, false);
  assert.equal(store.pendingCount(), 2);
  assert.equal(store.get()['2026-12-20'].count, 1800);
  assert.deepEqual(JSON.parse(storage.getItem(STEPS_UNSENT_KEY)).sort(), ['2026-12-19', '2026-12-20']);

  // App fechado e aberto de novo, ainda sem conexão: continua tudo no aparelho.
  const reopened = open();
  assert.equal(reopened.pendingCount(), 2);
  assert.equal((await reopened.load()).status, 'offline');
  assert.equal(reopened.get()['2026-12-20'].count, 1800);

  // Com a conexão de volta, os pendentes sobem antes do download e valem sobre a nuvem.
  firebase.online = true;
  firebase.steps['2026-12-19'] = day(9200); // valor antigo na nuvem
  const before = firebase.calls.length;
  const { status, days } = await reopened.load();
  assert.equal(status, 'synced');
  assert.deepEqual(firebase.calls.slice(before), [
    `PUT ${PATH}/2026-12-19.json`,
    `PUT ${PATH}/2026-12-20.json`,
    `GET ${PATH}.json`,
  ]);
  assert.equal(days['2026-12-19'].count, 9300);
  assert.equal(firebase.steps['2026-12-19'].count, 9300);
  assert.equal(reopened.pendingCount(), 0);
  assert.equal(storage.getItem(STEPS_UNSENT_KEY), null);
});

test('envio recusado (4xx) sai da fila; 5xx continua pendente', async () => {
  const store = open();
  await store.load();
  firebase.status = 503;
  const unavailable = await store.saveReadings({ '2026-12-20': 1000 });
  assert.equal(unavailable.synced, false);
  assert.equal(store.pendingCount(), 1);

  firebase.status = 403;
  const refused = await store.saveReadings({ '2026-12-20': 1500 });
  assert.equal(refused.synced, true);
  assert.equal(refused.rejected, 1);
  assert.equal(store.pendingCount(), 0);
});

test('load e leituras são feitos um de cada vez, na ordem', async () => {
  firebase.steps = { '2026-12-19': day(9120) };
  const store = open();
  // A leitura chega antes do fim do load: só compara depois dele, e não regrava o dia igual.
  const loading = store.load();
  const reading = store.saveReadings({ '2026-12-19': 9120 });
  await loading;
  assert.deepEqual((await reading).changed, []);
  assert.deepEqual(writes(), []);
});

test('syncHealthSteps lê os últimos 30 dias e grava só o que mudou', async () => {
  firebase.steps = { '2026-11-20': day(5000), '2026-12-19': day(9120) };
  const store = open();
  await store.load();
  const native = fakeNative({
    days: { '2026-11-20': 6000, '2026-11-21': 4000, '2026-12-19': 9120, '2026-12-20': 3200 },
  });

  const result = await syncHealthSteps({ store, native, today: '2026-12-20' });
  assert.equal(result.health, 'granted');
  assert.deepEqual(native.calls, ['getHealthStatus', 'readDailySteps 2026-11-21 2026-12-20']);
  assert.deepEqual(result.changed, ['2026-11-21', '2026-12-20']);
  assert.deepEqual(writes(), [`PUT ${PATH}/2026-11-21.json`, `PUT ${PATH}/2026-12-20.json`]);
  assert.equal(firebase.steps['2026-11-20'].count, 5000); // fora da janela: intacto
});

test('syncHealthSteps não lê nada fora do app ou sem permissão', async () => {
  const store = open();
  for (const health of ['needs_permission', 'not_installed', 'needs_update', 'unavailable']) {
    const native = fakeNative({ health, days: { '2026-12-20': 3000 } });
    assert.deepEqual(await syncHealthSteps({ store, native, today: '2026-12-20' }), { health, changed: [] });
    assert.deepEqual(native.calls, ['getHealthStatus']);
  }
  const web = fakeNative({ native: false });
  assert.deepEqual(await syncHealthSteps({ store, native: web, today: '2026-12-20' }), {
    health: 'unavailable',
    changed: [],
  });
  assert.deepEqual(web.calls, []);
  assert.deepEqual(firebase.calls, []);
});

test('syncHealthSteps devolve o erro do Health Connect sem gravar nada', async () => {
  const store = open();
  const error = new Error('limite de consultas');
  const result = await syncHealthSteps({ store, native: fakeNative({ fail: error }), today: '2026-12-20' });
  assert.deepEqual(result, { health: 'granted', changed: [], error });
  assert.deepEqual(firebase.calls, []);
  assert.equal(store.checkedAt(), null);
});

test('planStepsImport compara pela data; saveMany grava só o que mudou', async () => {
  const current = { '2026-12-18': day(7400), '2026-12-19': day(9120) };
  const incoming = { '2026-12-17': day(6100), '2026-12-18': day(7400), '2026-12-19': day(9999), ruim: 1 };
  const plan = planStepsImport(incoming, current);
  assert.deepEqual(plan.added, ['2026-12-17']);
  assert.deepEqual(plan.replaced, ['2026-12-19']);
  assert.deepEqual(plan.same, ['2026-12-18']);
  assert.equal(plan.total, 3);
  assert.deepEqual(Object.keys(plan.writes), ['2026-12-17', '2026-12-19']);

  firebase.steps = current;
  const store = open();
  await store.load();
  const result = await store.saveMany(plan.writes);
  assert.deepEqual(result.changed, ['2026-12-17', '2026-12-19']);
  assert.deepEqual(firebase.steps['2026-12-19'], day(9999));
  assert.deepEqual(writes().sort(), [`PUT ${PATH}/2026-12-17.json`, `PUT ${PATH}/2026-12-19.json`]);
});

test('summarizeSteps: média dos dias com dado e dias na meta', () => {
  const steps = { '2026-12-10': day(4000), '2026-12-18': day(8000), '2026-12-19': day(9500), '2026-12-20': day(2500) };
  assert.deepEqual(summarizeSteps(steps, '2026-12-14', '2026-12-20', 8000), {
    days: 3,
    average: 6667,
    atGoal: 2,
    best: 9500,
  });
  assert.deepEqual(summarizeSteps(steps, null, '2026-12-20', 8000).days, 4);
  assert.deepEqual(summarizeSteps({}, '2026-12-14', '2026-12-20', 8000), { days: 0, average: 0, atGoal: 0, best: 0 });
});

test('stepsChartData preenche os dias sem dado entre o primeiro e o último', () => {
  const steps = { '2026-12-01': day(9000), '2026-12-17': day(8000), '2026-12-19': day(7999) };
  assert.deepEqual(stepsChartData(steps, '2026-12-14', '2026-12-20', 8000), [
    { date: '2026-12-17', recorded: true, steps: 8000, reached: true },
    { date: '2026-12-18', recorded: false, steps: null, reached: false },
    { date: '2026-12-19', recorded: true, steps: 7999, reached: false },
  ]);
  assert.deepEqual(stepsChartData(steps, '2026-12-20', '2026-12-20', 8000), []);
});

test('formatSteps usa o separador de milhar brasileiro', () => {
  assert.equal(formatSteps(8240), '8.240');
  assert.equal(formatSteps(12_345.4), '12.345');
  assert.equal(formatSteps(0), '0');
});

test('updatedLabel mostra a hora local, com "ontem" e a data nos dias anteriores', () => {
  const local = (day, h, m) => new Date(2026, 11, day, h, m).toISOString();
  assert.equal(updatedLabel(local(20, 15, 2), '2026-12-20'), 'Atualizado às 15:02');
  assert.equal(updatedLabel(local(19, 22, 10), '2026-12-20'), 'Atualizado ontem às 22:10');
  assert.equal(updatedLabel(local(18, 7, 5), '2026-12-20'), 'Atualizado em 18/12 às 07:05');
  assert.equal(updatedLabel('quando?', '2026-12-20'), null);
  assert.equal(updatedLabel(undefined, '2026-12-20'), null);
});

test('celular novo: a leitura parcial não diminui os passos que o antigo já gravou', async () => {
  firebase.steps = { '2026-12-19': { count: 8000, source: 'health-connect', updatedAt: '2026-12-19T20:00:00.000Z' } };
  const store = open();
  await store.load();
  assert.deepEqual((await store.saveReadings({ '2026-12-19': 640 })).changed, []);
  assert.deepEqual((await store.saveReadings({ '2026-12-19': 700 })).changed, []);
  assert.equal(store.get()['2026-12-19'].count, 8000);
  // Passou do total antigo: vale a leitura daqui, e uma correção dela também.
  assert.deepEqual((await store.saveReadings({ '2026-12-19': 8100 })).changed, ['2026-12-19']);
  assert.deepEqual((await store.saveReadings({ '2026-12-19': 8050 })).changed, ['2026-12-19']);
});

test('planStepsImport: um total lido depois do backup não volta atrás', () => {
  const file = { '2026-11-30': { count: 3100, source: 'health-connect', updatedAt: '2026-11-30T12:00:00.000Z' } };
  const here = { '2026-11-30': { count: 9800, source: 'health-connect', updatedAt: '2026-11-30T23:00:00.000Z' } };
  assert.deepEqual(planStepsImport(file, here).replaced, []);
  assert.deepEqual(planStepsImport(here, file).replaced, ['2026-11-30']);
});
