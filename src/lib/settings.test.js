import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  SETTINGS_PENDING_KEY,
  createSettingsStore,
  normalizeSettings,
} from './settings.js';

const BASE = 'https://fake.firebaseio.test';
const PATH = '/users/eu/settings.json';

// Firebase falso em memória para um único nó, com interruptor de conexão e atraso opcional.
function fakeFirebase(initial = null) {
  const fake = {
    value: initial,
    calls: [],
    online: true,
    delay: 0,
    async fetch(url, { method = 'GET', body } = {}) {
      fake.calls.push(`${method} ${url.replace(BASE, '')}`);
      if (!fake.online) throw new TypeError('Failed to fetch');
      if (fake.delay) await new Promise((resolve) => setTimeout(resolve, fake.delay));
      if (method === 'PUT') fake.value = JSON.parse(body);
      return { ok: true, status: 200, json: async () => fake.value };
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

let firebase;
let storage;
const NOW = new Date('2026-03-01T12:00:00.000Z');
const open = () =>
  createSettingsStore({ baseUrl: BASE, userId: 'eu', storage, fetchImpl: firebase.fetch, now: () => NOW });

beforeEach(() => {
  firebase = fakeFirebase();
  storage = memoryStorage();
});

test('normalizeSettings completa com os padrões e limita os valores', () => {
  assert.deepEqual(normalizeSettings(undefined), { cheatLimitPerWeek: 2, exerciseDaysPerWeek: 0 });
  assert.deepEqual(normalizeSettings('lixo'), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings([3]), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings({ cheatLimitPerWeek: 12, exerciseDaysPerWeek: -3 }), {
    cheatLimitPerWeek: 7,
    exerciseDaysPerWeek: 0,
  });
  assert.deepEqual(normalizeSettings({ cheatLimitPerWeek: 2.6, exerciseDaysPerWeek: '4' }), {
    cheatLimitPerWeek: 3,
    exerciseDaysPerWeek: 4,
  });
  assert.deepEqual(normalizeSettings({ cheatLimitPerWeek: 'abc', exerciseDaysPerWeek: true, extra: 1 }), {
    cheatLimitPerWeek: 2,
    exerciseDaysPerWeek: 0,
  });
  assert.deepEqual(normalizeSettings({ cheatLimitPerWeek: null, exerciseDaysPerWeek: Infinity }), DEFAULT_SETTINGS);
});

test('sem ajustes salvos usa os padrões e não grava nada', async () => {
  const store = open();
  assert.deepEqual(store.get(), DEFAULT_SETTINGS);
  const { settings, status } = await store.load();
  assert.deepEqual(settings, DEFAULT_SETTINGS);
  assert.equal(status, 'synced');
  assert.deepEqual(firebase.calls, [`GET ${PATH}`]);
});

test('load baixa os ajustes da nuvem, valida e guarda a cópia local', async () => {
  firebase.value = { cheatLimitPerWeek: 3, exerciseDaysPerWeek: 99, updatedAt: '2026-02-01T00:00:00.000Z' };
  const { settings } = await open().load();
  assert.deepEqual(settings, { cheatLimitPerWeek: 3, exerciseDaysPerWeek: 7 });
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_KEY)), {
    cheatLimitPerWeek: 3,
    exerciseDaysPerWeek: 7,
    updatedAt: '2026-02-01T00:00:00.000Z',
  });

  // Ao reabrir, a cópia local já vale antes de qualquer requisição.
  firebase.online = false;
  const reopened = open();
  assert.deepEqual(reopened.get(), { cheatLimitPerWeek: 3, exerciseDaysPerWeek: 7 });
  const offline = await reopened.load();
  assert.equal(offline.status, 'offline');
  assert.deepEqual(offline.settings, { cheatLimitPerWeek: 3, exerciseDaysPerWeek: 7 });
});

test('cópia local corrompida volta aos padrões', () => {
  storage.setItem(SETTINGS_KEY, '{quebrado');
  assert.deepEqual(open().get(), DEFAULT_SETTINGS);
});

test('save muda na hora e grava o nó de ajustes inteiro, já validado', async () => {
  const store = open();
  await store.load();
  const saving = store.save({ cheatLimitPerWeek: 9 });
  assert.equal(store.get().cheatLimitPerWeek, 7); // antes de a rede responder
  const { settings, synced } = await saving;
  assert.equal(synced, true);
  assert.deepEqual(settings, { cheatLimitPerWeek: 7, exerciseDaysPerWeek: 0 });
  assert.deepEqual(firebase.calls.slice(-1), [`PUT ${PATH}`]);
  assert.deepEqual(firebase.value, {
    cheatLimitPerWeek: 7,
    exerciseDaysPerWeek: 0,
    updatedAt: NOW.toISOString(),
  });
  assert.equal(store.pendingCount(), 0);
});

test('save sem mudança não faz requisição', async () => {
  const store = open();
  await store.load();
  const calls = firebase.calls.length;
  await store.save({ cheatLimitPerWeek: 2 });
  assert.equal(firebase.calls.length, calls);
});

test('sem conexão guarda no aparelho e reenvia na próxima sincronização', async () => {
  const store = open();
  await store.load();
  firebase.online = false;

  const { synced } = await store.save({ exerciseDaysPerWeek: 4 });
  assert.equal(synced, false);
  assert.equal(store.pendingCount(), 1);
  assert.equal(storage.getItem(SETTINGS_PENDING_KEY), '1');
  assert.equal(firebase.value, null);

  // Página recarregada ainda sem conexão: o valor local continua valendo.
  const offline = open();
  assert.equal(offline.get().exerciseDaysPerWeek, 4);
  assert.equal((await offline.load()).status, 'offline');

  // Com a conexão de volta, a versão local vai para a nuvem antes do download.
  firebase.online = true;
  const reopened = open();
  const result = await reopened.load();
  assert.equal(result.status, 'synced');
  assert.equal(result.settings.exerciseDaysPerWeek, 4);
  assert.equal(reopened.pendingCount(), 0);
  assert.equal(storage.getItem(SETTINGS_PENDING_KEY), null);
  assert.equal(firebase.value.exerciseDaysPerWeek, 4);
  assert.deepEqual(firebase.calls.slice(-2), [`PUT ${PATH}`, `GET ${PATH}`]);
});

test('alteração pendente não é sobrescrita pela versão da nuvem', async () => {
  firebase.value = { cheatLimitPerWeek: 5 };
  const store = open();
  await store.load();
  firebase.online = false;
  await store.save({ cheatLimitPerWeek: 1 });
  firebase.online = true;
  const { settings } = await store.load();
  assert.equal(settings.cheatLimitPerWeek, 1);
  assert.equal(firebase.value.cheatLimitPerWeek, 1);
});

test('sem pendências, a versão da nuvem (de outro aparelho) prevalece', async () => {
  const store = open();
  await store.save({ cheatLimitPerWeek: 4 });
  firebase.value = { cheatLimitPerWeek: 1, exerciseDaysPerWeek: 3 };
  const { settings } = await store.load();
  assert.deepEqual(settings, { cheatLimitPerWeek: 1, exerciseDaysPerWeek: 3 });
});

test('toques seguidos: um envio por vez e a nuvem termina com o último valor', async () => {
  const store = open();
  await store.load();
  firebase.delay = 5;
  let inFlight = 0;
  let maxInFlight = 0;
  const original = firebase.fetch;
  firebase.fetch = async (...args) => {
    maxInFlight = Math.max(maxInFlight, ++inFlight);
    try {
      return await original(...args);
    } finally {
      inFlight--;
    }
  };
  const serial = createSettingsStore({ baseUrl: BASE, userId: 'eu', storage, fetchImpl: firebase.fetch });
  const results = await Promise.all([
    serial.save({ cheatLimitPerWeek: 3 }),
    serial.save({ cheatLimitPerWeek: 4 }),
    serial.save({ cheatLimitPerWeek: 5 }),
  ]);
  assert.equal(maxInFlight, 1);
  assert.ok(results.every((r) => r.synced));
  assert.equal(firebase.value.cheatLimitPerWeek, 5);
  assert.equal(serial.pendingCount(), 0);
});
