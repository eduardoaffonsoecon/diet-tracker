import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  DEFAULT_SETTINGS,
  SETTINGS_FIELDS,
  SETTINGS_KEY,
  SETTINGS_PENDING_KEY,
  createSettingsStore,
  normalizeLogReminder,
  normalizeSettings,
  normalizeWalkPlan,
  pickSettings,
  sameSettings,
} from './settings.js';

const BASE = 'https://fake.firebaseio.test';
const PATH = '/users/eu/settings.json';

// PATCH como o do Firebase: cada chave substitui um filho, e uma chave com '/' ('walkPlan/time')
// altera só aquele caminho. null apaga.
function applyPatch(value, patch) {
  const next = structuredClone(value ?? {});
  for (const [path, child] of Object.entries(patch)) {
    const parts = path.split('/');
    let node = next;
    for (const part of parts.slice(0, -1)) {
      if (node[part] === null || typeof node[part] !== 'object') node[part] = {};
      node = node[part];
    }
    if (child === null) delete node[parts.at(-1)];
    else node[parts.at(-1)] = child;
  }
  return next;
}

// Firebase falso em memória para um único nó, com interruptor de conexão, atraso opcional e
// status de erro forçado (`status`).
function fakeFirebase(initial = null) {
  const fake = {
    value: initial,
    calls: [],
    bodies: [],
    online: true,
    delay: 0,
    status: 200,
    getGate: null, // promessa que segura a resposta do GET (com os dados de quando ele chegou)
    async fetch(url, { method = 'GET', body } = {}) {
      fake.calls.push(`${method} ${url.replace(BASE, '')}`);
      if (body) fake.bodies.push(JSON.parse(body));
      if (!fake.online) throw new TypeError('Failed to fetch');
      if (fake.delay) await new Promise((resolve) => setTimeout(resolve, fake.delay));
      if (fake.status !== 200) return { ok: false, status: fake.status, json: async () => ({ error: 'recusado' }) };
      if (method === 'GET' && fake.getGate) {
        const snapshot = structuredClone(fake.value);
        await fake.getGate;
        return { ok: true, status: 200, json: async () => snapshot };
      }
      if (method === 'PUT') fake.value = JSON.parse(body);
      if (method === 'PATCH') fake.value = applyPatch(fake.value, JSON.parse(body));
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

// Ajustes completos: os padrões com os valores dados.
const withDefaults = (fields) => ({ ...DEFAULT_SETTINGS, ...fields });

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
  assert.deepEqual(normalizeSettings(undefined), {
    cheatLimitPerWeek: 2,
    exerciseDaysPerWeek: 0,
    stepGoal: 8000,
    weighInDay: 0,
    walkPlan: { enabled: false, days: [1, 3, 5], time: '18:00', onlyIfBelowGoal: true },
    logReminder: { enabled: false, time: '21:00' },
    weightGoal: { target: null, date: null, startWeight: null, startDate: null },
    habits: {},
  });
  assert.deepEqual(normalizeSettings('lixo'), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings([3]), DEFAULT_SETTINGS);
  assert.deepEqual(
    normalizeSettings({ cheatLimitPerWeek: 12, exerciseDaysPerWeek: -3 }),
    withDefaults({ cheatLimitPerWeek: 7, exerciseDaysPerWeek: 0 }),
  );
  assert.deepEqual(
    normalizeSettings({ cheatLimitPerWeek: 2.6, exerciseDaysPerWeek: '4' }),
    withDefaults({ cheatLimitPerWeek: 3, exerciseDaysPerWeek: 4 }),
  );
  assert.deepEqual(
    normalizeSettings({ cheatLimitPerWeek: 'abc', exerciseDaysPerWeek: true, extra: 1 }),
    withDefaults({ cheatLimitPerWeek: 2, exerciseDaysPerWeek: 0 }),
  );
  assert.deepEqual(normalizeSettings({ cheatLimitPerWeek: null, exerciseDaysPerWeek: Infinity }), DEFAULT_SETTINGS);
});

test('meta de passos: inteiro de 1.000 a 30.000, padrão 8.000', () => {
  assert.equal(normalizeSettings({ stepGoal: 10_000 }).stepGoal, 10_000);
  assert.equal(normalizeSettings({ stepGoal: '7500' }).stepGoal, 7500);
  assert.equal(normalizeSettings({ stepGoal: 6250.4 }).stepGoal, 6250);
  assert.equal(normalizeSettings({ stepGoal: 100 }).stepGoal, 1000);
  assert.equal(normalizeSettings({ stepGoal: 1e9 }).stepGoal, 30_000);
  assert.equal(normalizeSettings({ stepGoal: 'muito' }).stepGoal, 8000);
  assert.equal(SETTINGS_FIELDS.stepGoal.step, 500);
});

test('dia da pesagem: um dia da semana de 0 (domingo) a 6, padrão domingo', () => {
  assert.equal(DEFAULT_SETTINGS.weighInDay, 0);
  for (let day = 0; day <= 6; day++) assert.equal(normalizeSettings({ weighInDay: day }).weighInDay, day);
  assert.equal(normalizeSettings({ weighInDay: '3' }).weighInDay, 3);
  // É uma escolha, não uma quantidade: fora da faixa ou quebrado volta a domingo, em vez de ir
  // para o dia mais próximo (7 não é "quase sábado").
  for (const invalid of [7, -1, 2.5, 99, 'sábado', '', null, undefined, true, NaN, Infinity, [1], {}]) {
    assert.equal(normalizeSettings({ weighInDay: invalid }).weighInDay, 0, String(invalid));
  }
  // Não tem seletor numérico: sem passo.
  assert.equal(SETTINGS_FIELDS.weighInDay.step, undefined);
  // No backup, entra só quando o arquivo traz o campo.
  assert.deepEqual(pickSettings({ weighInDay: 6 }), { weighInDay: 6 });
  assert.deepEqual(pickSettings({ weighInDay: 8, stepGoal: 9000 }), { weighInDay: 0, stepGoal: 9000 });
  assert.equal(sameSettings(normalizeSettings({ weighInDay: 1 }), normalizeSettings({ weighInDay: 2 })), false);
});

test('normalizeWalkPlan valida dias, horário e opções', () => {
  assert.deepEqual(normalizeWalkPlan(undefined), DEFAULT_SETTINGS.walkPlan);
  assert.deepEqual(normalizeWalkPlan('lixo'), DEFAULT_SETTINGS.walkPlan);
  // O padrão devolvido é uma cópia: alterar a lista não muda o padrão.
  normalizeWalkPlan(null).days.push(6);
  assert.deepEqual(DEFAULT_SETTINGS.walkPlan.days, [1, 3, 5]);

  assert.deepEqual(normalizeWalkPlan({ enabled: true, days: [5, 1, 5, 9, -1, 2.5, '3'], time: '7:05' }), {
    enabled: true,
    days: [1, 3, 5],
    time: '07:05',
    onlyIfBelowGoal: true,
  });
  // Formato do Firebase para listas e lista vazia (que o Firebase não guarda).
  assert.deepEqual(normalizeWalkPlan({ enabled: true, days: { 0: 6, 1: 0 }, time: '06:30' }).days, [0, 6]);
  assert.deepEqual(normalizeWalkPlan({ enabled: false, time: '18:00', onlyIfBelowGoal: false }), {
    enabled: false,
    days: [],
    time: '18:00',
    onlyIfBelowGoal: false,
  });
  // Tipos errados viram valores seguros.
  assert.deepEqual(normalizeWalkPlan({ enabled: 'sim', days: 'seg', time: '25:00', onlyIfBelowGoal: 1 }), {
    enabled: false,
    days: [],
    time: '18:00',
    onlyIfBelowGoal: true,
  });
});

test('normalizeLogReminder: desligado às 21:00 por padrão; parte ausente usa o padrão', () => {
  assert.deepEqual(normalizeLogReminder(undefined), { enabled: false, time: '21:00' });
  assert.deepEqual(normalizeLogReminder([true]), { enabled: false, time: '21:00' });
  assert.deepEqual(normalizeLogReminder({ enabled: true, time: '7:5' }), { enabled: true, time: '21:00' });
  assert.deepEqual(normalizeLogReminder({ enabled: true, time: '22:30' }), { enabled: true, time: '22:30' });
  // Só uma parte na nuvem (PATCH de 'logReminder/time' feito por outro aparelho).
  assert.deepEqual(normalizeLogReminder({ time: '20:15' }), { enabled: false, time: '20:15' });
  assert.deepEqual(normalizeLogReminder({ enabled: 'sim' }), { enabled: false, time: '21:00' });
  assert.deepEqual(DEFAULT_SETTINGS.logReminder, { enabled: false, time: '21:00' });
});

test('pickSettings fica só com os ajustes presentes, já validados', () => {
  assert.equal(pickSettings(null), null);
  assert.equal(pickSettings({}), null);
  assert.equal(pickSettings({ lixo: 1 }), null);
  assert.deepEqual(pickSettings({ cheatLimitPerWeek: 9, exerciseDaysPerWeek: 2 }), {
    cheatLimitPerWeek: 7,
    exerciseDaysPerWeek: 2,
  });
  assert.deepEqual(pickSettings({ stepGoal: 9000, walkPlan: { enabled: true, days: [2], time: '6:00' } }), {
    stepGoal: 9000,
    walkPlan: { enabled: true, days: [2], time: '06:00', onlyIfBelowGoal: true },
  });
  assert.deepEqual(pickSettings({ logReminder: { enabled: true, time: '9:30' } }), {
    logReminder: { enabled: true, time: '09:30' },
  });
});

test('sameSettings compara o plano de caminhada pelo conteúdo', () => {
  const a = normalizeSettings({ walkPlan: { enabled: true, days: [1, 3], time: '18:00' } });
  const b = normalizeSettings({ walkPlan: { enabled: true, days: [3, 1], time: '18:00' } });
  assert.notEqual(a.walkPlan, b.walkPlan);
  assert.equal(sameSettings(a, b), true);
  assert.equal(sameSettings(a, { ...b, walkPlan: { ...b.walkPlan, time: '18:30' } }), false);
  // Só nas chaves pedidas.
  assert.equal(sameSettings(a, { ...a, stepGoal: 9000 }, ['cheatLimitPerWeek', 'walkPlan']), true);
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
  const expected = withDefaults({ cheatLimitPerWeek: 3, exerciseDaysPerWeek: 7 });
  assert.deepEqual(settings, expected);
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_KEY)), {
    ...expected,
    updatedAt: '2026-02-01T00:00:00.000Z',
  });

  // Ao reabrir, a cópia local já vale antes de qualquer requisição.
  firebase.online = false;
  const reopened = open();
  assert.deepEqual(reopened.get(), expected);
  const offline = await reopened.load();
  assert.equal(offline.status, 'offline');
  assert.deepEqual(offline.settings, expected);
});

test('cópia local corrompida volta aos padrões', () => {
  storage.setItem(SETTINGS_KEY, '{quebrado');
  assert.deepEqual(open().get(), DEFAULT_SETTINGS);
});

test('save muda na hora e grava só o campo alterado (PATCH), já validado', async () => {
  const store = open();
  await store.load();
  const saving = store.save({ cheatLimitPerWeek: 9 });
  assert.equal(store.get().cheatLimitPerWeek, 7); // antes de a rede responder
  const { settings, synced } = await saving;
  assert.equal(synced, true);
  assert.deepEqual(settings, withDefaults({ cheatLimitPerWeek: 7, exerciseDaysPerWeek: 0 }));
  assert.deepEqual(firebase.calls.slice(-1), [`PATCH ${PATH}`]);
  assert.deepEqual(firebase.value, { cheatLimitPerWeek: 7, updatedAt: NOW.toISOString() });
  assert.equal(store.pendingCount(), 0);
  assert.equal(storage.getItem(SETTINGS_PENDING_KEY), null);
});

test('o dia da pesagem sincroniza como os outros ajustes: só o campo alterado, também offline', async () => {
  firebase.value = { cheatLimitPerWeek: 3 };
  const store = open();
  await store.load();
  assert.equal(store.get().weighInDay, 0);

  const saved = await store.save({ weighInDay: 6 });
  assert.equal(saved.synced, true);
  assert.deepEqual(firebase.bodies.at(-1), { weighInDay: 6, updatedAt: NOW.toISOString() });
  assert.deepEqual(firebase.value, { cheatLimitPerWeek: 3, weighInDay: 6, updatedAt: NOW.toISOString() });
  assert.equal(JSON.parse(storage.getItem(SETTINGS_KEY)).weighInDay, 6);

  // Escolher o mesmo dia de novo não grava nada.
  const calls = firebase.calls.length;
  await store.save({ weighInDay: 6 });
  assert.equal(firebase.calls.length, calls);

  // Sem conexão a escolha fica pendente e prevalece sobre a da nuvem ao reabrir.
  firebase.online = false;
  await store.save({ weighInDay: 1 });
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_PENDING_KEY)), ['weighInDay']);
  firebase.value = { cheatLimitPerWeek: 5, weighInDay: 4 };
  firebase.online = true;
  const { settings } = await open().load();
  assert.deepEqual(settings, withDefaults({ cheatLimitPerWeek: 5, weighInDay: 1 }));
  assert.equal(firebase.value.weighInDay, 1);

  // Outro aparelho troca o dia: o próximo download traz a escolha dele.
  firebase.value = { ...firebase.value, weighInDay: 2 };
  assert.equal((await open().load()).settings.weighInDay, 2);
});

test('alteração aqui não desfaz o campo alterado em outro aparelho', async () => {
  firebase.value = { cheatLimitPerWeek: 2, exerciseDaysPerWeek: 0 };
  const store = open();
  await store.load();
  // Outro aparelho muda a meta de exercício depois do último download deste.
  firebase.value = { cheatLimitPerWeek: 2, exerciseDaysPerWeek: 5 };
  await store.save({ cheatLimitPerWeek: 3 });
  assert.deepEqual(firebase.bodies.at(-1), { cheatLimitPerWeek: 3, updatedAt: NOW.toISOString() });
  assert.deepEqual(firebase.value, { cheatLimitPerWeek: 3, exerciseDaysPerWeek: 5, updatedAt: NOW.toISOString() });
  const { settings } = await store.load();
  assert.deepEqual(settings, withDefaults({ cheatLimitPerWeek: 3, exerciseDaysPerWeek: 5 }));
});

test('offline: os campos pendentes ficam guardados e só eles são reenviados', async () => {
  firebase.value = { cheatLimitPerWeek: 2, exerciseDaysPerWeek: 0 };
  const store = open();
  await store.load();
  firebase.online = false;
  await store.save({ cheatLimitPerWeek: 4 });
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_PENDING_KEY)), ['cheatLimitPerWeek']);

  // Enquanto isso, outro aparelho muda os dois campos.
  firebase.value = { cheatLimitPerWeek: 6, exerciseDaysPerWeek: 3 };
  firebase.online = true;
  const reopened = open();
  const { settings, status } = await reopened.load();
  assert.equal(status, 'synced');
  // O campo pendente daqui vale (é a alteração mais nova); o outro vem da nuvem.
  assert.deepEqual(settings, withDefaults({ cheatLimitPerWeek: 4, exerciseDaysPerWeek: 3 }));
  assert.deepEqual(firebase.bodies.at(-1), { cheatLimitPerWeek: 4, updatedAt: NOW.toISOString() });
  assert.deepEqual(firebase.calls.slice(-2), [`PATCH ${PATH}`, `GET ${PATH}`]);
  assert.equal(storage.getItem(SETTINGS_PENDING_KEY), null);
});

test('pendência no formato antigo ("1") reenvia todos os campos', async () => {
  storage.setItem(SETTINGS_KEY, JSON.stringify({ cheatLimitPerWeek: 5, exerciseDaysPerWeek: 1 }));
  storage.setItem(SETTINGS_PENDING_KEY, '1');
  const store = open();
  assert.equal(store.pendingCount(), 1);
  await store.load();
  assert.deepEqual(firebase.bodies[0], { cheatLimitPerWeek: 5, exerciseDaysPerWeek: 1 });
  assert.equal(store.pendingCount(), 0);
});

test('alteração feita durante o envio sai logo depois, só com o que mudou', async () => {
  const store = open();
  await store.load();
  firebase.delay = 5;
  const first = store.save({ cheatLimitPerWeek: 3 });
  const second = store.save({ exerciseDaysPerWeek: 2 });
  await Promise.all([first, second]);
  assert.deepEqual(
    firebase.bodies.map((body) => Object.keys(body).sort()),
    [
      ['cheatLimitPerWeek', 'updatedAt'],
      ['exerciseDaysPerWeek', 'updatedAt'],
    ],
  );
  assert.deepEqual(firebase.value, { cheatLimitPerWeek: 3, exerciseDaysPerWeek: 2, updatedAt: NOW.toISOString() });
  assert.equal(store.pendingCount(), 0);
});

test('envio recusado (4xx) sai da fila; 5xx continua pendente', async () => {
  firebase.value = { cheatLimitPerWeek: 2 };
  const store = open();
  await store.load();

  firebase.status = 503;
  const unavailable = await store.save({ cheatLimitPerWeek: 3 });
  assert.equal(unavailable.synced, false);
  assert.equal(unavailable.rejected, undefined);
  assert.equal(store.pendingCount(), 1);

  firebase.status = 400;
  const refused = await store.save({ cheatLimitPerWeek: 4 });
  assert.equal(refused.synced, false);
  assert.equal(refused.rejected, true);
  assert.equal(store.pendingCount(), 0);
  assert.equal(storage.getItem(SETTINGS_PENDING_KEY), null);

  // A próxima sincronização não tenta de novo e traz a versão da nuvem.
  firebase.status = 200;
  const calls = firebase.calls.length;
  const { settings, status } = await store.load();
  assert.deepEqual(firebase.calls.slice(calls), [`GET ${PATH}`]);
  assert.equal(status, 'synced');
  assert.equal(settings.cheatLimitPerWeek, 2);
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
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_PENDING_KEY)), ['exerciseDaysPerWeek']);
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
  assert.deepEqual(firebase.calls.slice(-2), [`PATCH ${PATH}`, `GET ${PATH}`]);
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
  assert.deepEqual(settings, withDefaults({ cheatLimitPerWeek: 1, exerciseDaysPerWeek: 3 }));
});

test('load não desfaz um ajuste salvo enquanto o download corria', async () => {
  firebase.value = { cheatLimitPerWeek: 2, exerciseDaysPerWeek: 0 };
  const store = open();
  await store.load();

  let release;
  firebase.getGate = new Promise((resolve) => (release = resolve));
  const loading = store.load(); // GET com a versão antiga (2) a caminho
  await new Promise((resolve) => setImmediate(resolve));
  firebase.value = { cheatLimitPerWeek: 2, exerciseDaysPerWeek: 4 }; // outro aparelho
  const saved = await store.save({ cheatLimitPerWeek: 3 }); // o envio termina antes do GET
  assert.equal(saved.synced, true);
  assert.equal(store.pendingCount(), 0);

  release();
  const { settings } = await loading;
  firebase.getGate = null;
  assert.equal(settings.cheatLimitPerWeek, 3);
  assert.equal(store.get().cheatLimitPerWeek, 3);
  assert.equal(JSON.parse(storage.getItem(SETTINGS_KEY)).cheatLimitPerWeek, 3);
  // Os outros campos seguem a resposta; o próximo load traz o resto da nuvem.
  assert.deepEqual(await store.load(), {
    settings: withDefaults({ cheatLimitPerWeek: 3, exerciseDaysPerWeek: 4 }),
    status: 'synced',
  });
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

test('plano de caminhada e meta de passos: PATCH só do que mudou, com o plano inteiro', async () => {
  firebase.value = { cheatLimitPerWeek: 3 };
  const store = open();
  await store.load();

  const plan = { ...store.get().walkPlan, enabled: true, days: [2, 4], time: '7:30' };
  await store.save({ walkPlan: plan });
  assert.deepEqual(firebase.bodies.at(-1), {
    walkPlan: { enabled: true, days: [2, 4], time: '07:30', onlyIfBelowGoal: true },
    updatedAt: NOW.toISOString(),
  });

  // O mesmo plano (com os dias em outra ordem) não gera envio.
  const calls = firebase.calls.length;
  await store.save({ walkPlan: { ...plan, days: [4, 2], time: '07:30' } });
  assert.equal(firebase.calls.length, calls);

  await store.save({ stepGoal: 9500 });
  assert.deepEqual(firebase.bodies.at(-1), { stepGoal: 9500, updatedAt: NOW.toISOString() });
  assert.deepEqual(firebase.value, {
    cheatLimitPerWeek: 3,
    walkPlan: { enabled: true, days: [2, 4], time: '07:30', onlyIfBelowGoal: true },
    stepGoal: 9500,
    updatedAt: NOW.toISOString(),
  });

  // Outro aparelho lê o plano (o Firebase devolve a lista como objeto quando ela tem buracos).
  firebase.value = { ...firebase.value, walkPlan: { ...firebase.value.walkPlan, days: { 0: 2, 1: 4 } } };
  storage = memoryStorage();
  const { settings } = await open().load();
  assert.deepEqual(settings.walkPlan, { enabled: true, days: [2, 4], time: '07:30', onlyIfBelowGoal: true });
  assert.equal(settings.stepGoal, 9500);
});

test('plano alterado offline fica pendente e vale sobre o da nuvem', async () => {
  const store = open();
  await store.load();
  firebase.online = false;
  await store.save({ walkPlan: { ...store.get().walkPlan, enabled: true, days: [] } });
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_PENDING_KEY)), ['walkPlan/enabled', 'walkPlan/days']);

  firebase.value = { walkPlan: { enabled: false, days: [0], time: '09:00', onlyIfBelowGoal: false } };
  firebase.online = true;
  const { settings } = await open().load();
  assert.deepEqual(settings.walkPlan, { enabled: true, days: [], time: '18:00', onlyIfBelowGoal: true });
  assert.deepEqual(firebase.value.walkPlan, { enabled: true, days: [], time: '18:00', onlyIfBelowGoal: true });
});

test('plano de caminhada já na nuvem: o PATCH leva só as partes alteradas', async () => {
  const plan = { enabled: true, days: [1, 3, 5], time: '18:00', onlyIfBelowGoal: true };
  firebase.value = { walkPlan: plan };

  // Dois aparelhos com a mesma versão do plano.
  const phoneStorage = memoryStorage();
  const webStorage = memoryStorage();
  storage = phoneStorage;
  const phone = open();
  await phone.load();
  storage = webStorage;
  const web = open();
  await web.load();

  // No site, os dias e o horário mudam.
  await web.save({ walkPlan: { ...web.get().walkPlan, days: [2, 4], time: '7:00' } });
  assert.deepEqual(firebase.bodies.at(-1), {
    'walkPlan/days': [2, 4],
    'walkPlan/time': '07:00',
    updatedAt: NOW.toISOString(),
  });

  // No celular (ainda com a cópia antiga), só "só se eu ainda não bati a meta" muda: os dias e o
  // horário do site continuam.
  await phone.save({ walkPlan: { ...phone.get().walkPlan, onlyIfBelowGoal: false } });
  assert.deepEqual(firebase.bodies.at(-1), { 'walkPlan/onlyIfBelowGoal': false, updatedAt: NOW.toISOString() });
  assert.deepEqual(firebase.value.walkPlan, { enabled: true, days: [2, 4], time: '07:00', onlyIfBelowGoal: false });

  // Na próxima carga, o celular junta as duas alterações.
  const { settings } = await phone.load();
  assert.deepEqual(settings.walkPlan, { enabled: true, days: [2, 4], time: '07:00', onlyIfBelowGoal: false });
  assert.equal(JSON.parse(phoneStorage.getItem(SETTINGS_KEY)).walkPlanInCloud, true);
});

test('parte do plano pendente vale sobre a nuvem; as outras partes vêm da nuvem', async () => {
  firebase.value = { walkPlan: { enabled: false, days: [1], time: '18:00', onlyIfBelowGoal: true } };
  const store = open();
  await store.load();
  firebase.online = false;
  await store.save({ walkPlan: { ...store.get().walkPlan, enabled: true } });

  // Outro aparelho muda o horário enquanto este está offline.
  firebase.value = { walkPlan: { ...firebase.value.walkPlan, time: '06:30' } };
  firebase.online = true;
  const { settings } = await open().load();
  assert.deepEqual(settings.walkPlan, { enabled: true, days: [1], time: '06:30', onlyIfBelowGoal: true });
  assert.deepEqual(firebase.value.walkPlan, { enabled: true, days: [1], time: '06:30', onlyIfBelowGoal: true });
});

test('lembrete de registro: PATCH parte por parte, sem desfazer a parte alterada em outro aparelho', async () => {
  firebase.value = { cheatLimitPerWeek: 3 };
  const phoneStorage = memoryStorage();
  const webStorage = memoryStorage();
  storage = phoneStorage;
  const phone = open();
  await phone.load();
  storage = webStorage;
  const web = open();
  await web.load();

  // No celular, o lembrete liga: só a parte que mudou vai para a nuvem.
  await phone.save({ logReminder: { ...phone.get().logReminder, enabled: true } });
  assert.deepEqual(firebase.bodies.at(-1), { 'logReminder/enabled': true, updatedAt: NOW.toISOString() });

  // No site (com a cópia antiga, desligado), só o horário muda: o lembrete continua ligado.
  await web.save({ logReminder: { ...web.get().logReminder, time: '22:15' } });
  assert.deepEqual(firebase.bodies.at(-1), { 'logReminder/time': '22:15', updatedAt: NOW.toISOString() });
  assert.deepEqual(firebase.value.logReminder, { enabled: true, time: '22:15' });
  assert.equal(firebase.value.cheatLimitPerWeek, 3);

  // Cada aparelho junta as duas alterações na próxima carga.
  assert.deepEqual((await phone.load()).settings.logReminder, { enabled: true, time: '22:15' });
  assert.deepEqual((await web.load()).settings.logReminder, { enabled: true, time: '22:15' });
});

test('lembrete de registro alterado offline fica pendente e vale sobre o da nuvem', async () => {
  const store = open();
  await store.load();
  firebase.online = false;
  await store.save({ logReminder: { enabled: true, time: '20:00' } });
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_PENDING_KEY)), ['logReminder/enabled', 'logReminder/time']);

  // Outro aparelho desligou o lembrete enquanto este estava offline; a alteração daqui é mais nova.
  firebase.value = { logReminder: { enabled: false, time: '21:00' } };
  firebase.online = true;
  const { settings } = await open().load();
  assert.deepEqual(settings.logReminder, { enabled: true, time: '20:00' });
  assert.deepEqual(firebase.value.logReminder, { enabled: true, time: '20:00' });
  assert.equal(storage.getItem(SETTINGS_PENDING_KEY), null);
});

// ---- Meta de peso (lib/weight-goal.js) ----------------------------------------------------------

const GOAL = { target: 78, date: '2026-06-30', startWeight: 86.2, startDate: '2026-03-01' };
const NO_GOAL = { target: null, date: null, startWeight: null, startDate: null };

test('meta de peso: validada com os outros ajustes; sem peso desejado, não há meta', () => {
  assert.deepEqual(DEFAULT_SETTINGS.weightGoal, NO_GOAL);
  assert.deepEqual(normalizeSettings({ weightGoal: GOAL }).weightGoal, GOAL);
  assert.deepEqual(normalizeSettings({ weightGoal: { target: '78.46' } }).weightGoal, { ...NO_GOAL, target: 78.5 });
  assert.deepEqual(normalizeSettings({ weightGoal: { date: '2026-06-30' } }).weightGoal, NO_GOAL);
  assert.deepEqual(normalizeSettings({ weightGoal: 'lixo' }).weightGoal, NO_GOAL);
  assert.equal(sameSettings(normalizeSettings({ weightGoal: GOAL }), normalizeSettings({ weightGoal: GOAL })), true);
  assert.equal(sameSettings(normalizeSettings({ weightGoal: GOAL }), DEFAULT_SETTINGS), false);
});

test('meta de peso no backup: entra só quando o arquivo traz uma meta', () => {
  assert.deepEqual(pickSettings({ weightGoal: GOAL }), { weightGoal: GOAL });
  // Arquivo de antes da meta existir, ou exportado sem meta: não devolve "sem meta" (não apaga a atual).
  assert.deepEqual(pickSettings({ stepGoal: 9000 }), { stepGoal: 9000 });
  assert.deepEqual(pickSettings({ stepGoal: 9000, weightGoal: NO_GOAL }), { stepGoal: 9000 });
  assert.equal(pickSettings({ weightGoal: NO_GOAL }), null);
  assert.equal(pickSettings({ weightGoal: { date: '2026-06-30' } }), null);
});

test('meta de peso: PATCH parte por parte; remover a meta apaga os caminhos na nuvem', async () => {
  firebase.value = { cheatLimitPerWeek: 3 };
  const store = open();
  await store.load();

  const { settings, synced } = await store.save({ weightGoal: GOAL });
  assert.equal(synced, true);
  assert.deepEqual(settings.weightGoal, GOAL);
  assert.deepEqual(firebase.bodies.at(-1), {
    'weightGoal/target': 78,
    'weightGoal/date': '2026-06-30',
    'weightGoal/startWeight': 86.2,
    'weightGoal/startDate': '2026-03-01',
    updatedAt: NOW.toISOString(),
  });
  assert.deepEqual(firebase.value.weightGoal, GOAL);
  assert.equal(firebase.value.cheatLimitPerWeek, 3);

  // Só o peso desejado muda: a data e o ponto de partida não são reenviados.
  await store.save({ weightGoal: { ...GOAL, target: 77.5 } });
  assert.deepEqual(firebase.bodies.at(-1), { 'weightGoal/target': 77.5, updatedAt: NOW.toISOString() });

  // Tirar a data desejada manda null só nesse caminho (o Firebase apaga o que recebe null).
  await store.save({ weightGoal: { ...GOAL, target: 77.5, date: null } });
  assert.deepEqual(firebase.bodies.at(-1), { 'weightGoal/date': null, updatedAt: NOW.toISOString() });
  assert.deepEqual(firebase.value.weightGoal, { target: 77.5, startWeight: 86.2, startDate: '2026-03-01' });

  // Remover a meta: todos os caminhos vão como null, até o prazo que aqui já era nulo (outro aparelho pode
  // ter posto um, e a próxima meta herdaria a data).
  await store.save({ weightGoal: null });
  assert.deepEqual(store.get().weightGoal, NO_GOAL);
  assert.deepEqual(firebase.bodies.at(-1), {
    'weightGoal/target': null,
    'weightGoal/date': null,
    'weightGoal/startWeight': null,
    'weightGoal/startDate': null,
    updatedAt: NOW.toISOString(),
  });
  assert.deepEqual(firebase.value.weightGoal, {});
  // Ao reabrir (e em outro aparelho), continua sem meta.
  assert.deepEqual((await open().load()).settings.weightGoal, NO_GOAL);
  assert.equal(storage.getItem(SETTINGS_PENDING_KEY), null);
});

test('meta de peso definida offline fica pendente, sobrevive a reabrir e vale sobre a nuvem', async () => {
  const store = open();
  await store.load();
  firebase.online = false;
  const { synced } = await store.save({ weightGoal: GOAL });
  assert.equal(synced, false);
  assert.equal(store.pendingCount(), 1);
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_PENDING_KEY)), [
    'weightGoal/target',
    'weightGoal/date',
    'weightGoal/startWeight',
    'weightGoal/startDate',
  ]);

  // O app fecha e abre de novo ainda sem conexão: a meta está na cópia local.
  const reopened = open();
  assert.deepEqual(reopened.get().weightGoal, GOAL);
  assert.equal((await reopened.load()).status, 'offline');

  // Outro aparelho definiu outra meta nesse meio-tempo; a daqui é mais nova e vale.
  firebase.value = { weightGoal: { target: 80, date: '2026-12-31' }, stepGoal: 9000 };
  firebase.online = true;
  const { settings, status } = await reopened.load();
  assert.equal(status, 'synced');
  assert.deepEqual(settings.weightGoal, GOAL);
  assert.equal(settings.stepGoal, 9000);
  assert.deepEqual(firebase.value.weightGoal, GOAL);
  assert.equal(storage.getItem(SETTINGS_PENDING_KEY), null);
});

test('meta de peso: cada aparelho junta a parte alterada no outro; ajustes antigos seguem sem meta', async () => {
  firebase.value = { weightGoal: GOAL };
  const phoneStorage = memoryStorage();
  const webStorage = memoryStorage();
  storage = phoneStorage;
  const phone = open();
  await phone.load();
  storage = webStorage;
  const web = open();
  await web.load();

  await phone.save({ weightGoal: { ...phone.get().weightGoal, target: 76 } });
  await web.save({ weightGoal: { ...web.get().weightGoal, date: '2026-09-30' } });
  assert.deepEqual(firebase.value.weightGoal, { ...GOAL, target: 76, date: '2026-09-30' });
  assert.deepEqual((await phone.load()).settings.weightGoal, { ...GOAL, target: 76, date: '2026-09-30' });

  // Uma nuvem de antes da meta (só as metas antigas) carrega sem meta e sem gravar nada.
  firebase = fakeFirebase({ cheatLimitPerWeek: 1, exerciseDaysPerWeek: 3 });
  storage = memoryStorage();
  const old = open();
  assert.deepEqual((await old.load()).settings.weightGoal, NO_GOAL);
  assert.deepEqual(firebase.calls, [`GET ${PATH}`]);
});

test('ajustes apagados na nuvem voltam deste aparelho, em vez de tudo virar o padrão', async () => {
  const store = open();
  await store.load();
  await store.save({
    stepGoal: 10000,
    cheatLimitPerWeek: 1,
    weightGoal: GOAL,
    walkPlan: { enabled: true, days: [1, 3], time: '18:00' },
  });
  firebase.value = null;
  const again = open();
  const { settings, status } = await again.load();
  assert.equal(status, 'synced');
  assert.equal(settings.stepGoal, 10000);
  assert.equal(settings.cheatLimitPerWeek, 1);
  assert.deepEqual(settings.weightGoal, GOAL);
  assert.equal(firebase.value.stepGoal, 10000);
  assert.deepEqual(firebase.value.weightGoal, GOAL);
  assert.deepEqual(firebase.value.walkPlan, settings.walkPlan);
  assert.equal(settings.walkPlan.enabled, true);
  // Um aparelho sem nada salvo segue com o padrão, e não escreve na nuvem.
  firebase.value = null;
  storage = memoryStorage();
  firebase.bodies = [];
  assert.equal((await open().load()).settings.stepGoal, 8000);
  assert.deepEqual(firebase.bodies, []);
});

// ---- Hábitos personalizados (lib/habits.js) -----------------------------------------------------

const WATER = { name: 'Água', icon: 'water', type: 'count', goal: 8, step: 1, unit: 'copos', order: 1 };
const CALM = { name: 'Meditação', icon: 'lotus', type: 'check', order: 2 };

test('hábitos: validados com os outros ajustes; no backup, só quando o arquivo tem algum', () => {
  assert.deepEqual(DEFAULT_SETTINGS.habits, {});
  assert.deepEqual(normalizeSettings({ habits: { hagua0001: WATER, lixo: 3 } }).habits, { hagua0001: WATER });
  assert.deepEqual(normalizeSettings({ habits: 'lixo' }).habits, {});
  assert.equal(pickSettings({ habits: {} }), null);
  assert.deepEqual(pickSettings({ habits: { hagua0001: WATER } }), { habits: { hagua0001: WATER } });
  // Um backup com parte dos hábitos daqui não muda nada (salvar junta por id); com um diferente, muda.
  const here = normalizeSettings({ habits: { hagua0001: WATER, hmedita02: CALM } });
  assert.equal(sameSettings({ habits: { hagua0001: WATER } }, here, ['habits']), true);
  assert.equal(sameSettings({ habits: { hagua0001: { ...WATER, goal: 9 } } }, here, ['habits']), false);
  assert.equal(sameSettings({ habits: { hnovo0003: CALM } }, here, ['habits']), false);
  assert.equal(sameSettings(here, here), true);
});

test('hábitos: cada um vai pelo seu caminho, e salvar um não remove os outros', async () => {
  const store = open();
  await store.load();
  await store.save({ habits: { hagua0001: WATER } });
  assert.deepEqual(firebase.bodies.at(-1), { 'habits/hagua0001': WATER, updatedAt: NOW.toISOString() });
  await store.save({ habits: { hmedita02: CALM } });
  assert.deepEqual(firebase.bodies.at(-1), { 'habits/hmedita02': CALM, updatedAt: NOW.toISOString() });
  assert.deepEqual(store.get().habits, { hagua0001: WATER, hmedita02: CALM });
  assert.deepEqual(firebase.value.habits, { hagua0001: WATER, hmedita02: CALM });

  // Arquivar: só aquele hábito é reenviado, inteiro.
  await store.save({ habits: { hagua0001: { ...WATER, archived: true } } });
  assert.deepEqual(firebase.bodies.at(-1), {
    'habits/hagua0001': { ...WATER, archived: true },
    updatedAt: NOW.toISOString(),
  });
  assert.deepEqual(firebase.value.habits.hmedita02, CALM);
  // Sem mudança, nenhuma requisição; os outros ajustes não mexem nos hábitos.
  const calls = firebase.calls.length;
  await store.save({ habits: { hmedita02: CALM } });
  assert.equal(firebase.calls.length, calls);
  await store.save({ stepGoal: 9000 });
  assert.deepEqual(firebase.bodies.at(-1), { stepGoal: 9000, updatedAt: NOW.toISOString() });
  assert.equal(Object.keys(store.get().habits).length, 2);

  // Reabrindo o app (cópia local) e em outro aparelho (nuvem), os hábitos estão lá.
  assert.deepEqual(open().get().habits, store.get().habits);
  storage = memoryStorage();
  assert.deepEqual((await open().load()).settings.habits, store.get().habits);
});

test('hábitos: criar aqui não desfaz o que outro aparelho editou', async () => {
  firebase.value = { habits: { hagua0001: WATER } };
  const phoneStorage = memoryStorage();
  const webStorage = memoryStorage();
  storage = phoneStorage;
  const phone = open();
  await phone.load();
  storage = webStorage;
  const web = open();
  await web.load();

  // No site, a meta da água muda; no celular (com a cópia antiga), nasce outro hábito.
  await web.save({ habits: { hagua0001: { ...WATER, goal: 10 } } });
  await phone.save({ habits: { hmedita02: CALM } });
  assert.deepEqual(firebase.bodies.at(-1), { 'habits/hmedita02': CALM, updatedAt: NOW.toISOString() });
  assert.deepEqual(firebase.value.habits, { hagua0001: { ...WATER, goal: 10 }, hmedita02: CALM });

  // Na próxima carga, cada aparelho junta as duas alterações.
  assert.deepEqual((await phone.load()).settings.habits, firebase.value.habits);
  assert.deepEqual((await web.load()).settings.habits, firebase.value.habits);
});

test('hábito criado offline fica pendente, sobrevive a reabrir e vale sobre a nuvem', async () => {
  firebase.value = { habits: { hagua0001: WATER } };
  const store = open();
  await store.load();
  firebase.online = false;
  const { synced } = await store.save({ habits: { hmedita02: CALM, hagua0001: { ...WATER, goal: 6 } } });
  assert.equal(synced, false);
  assert.equal(store.pendingCount(), 1);
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_PENDING_KEY)).sort(), ['habits/hagua0001', 'habits/hmedita02']);

  // Enquanto isso, outro aparelho muda a meta da água e cria um terceiro hábito.
  firebase.value = { habits: { hagua0001: { ...WATER, goal: 12 }, hler00003: { ...CALM, name: 'Leitura', order: 3 } } };
  firebase.online = true;
  const { settings, status } = await open().load();
  assert.equal(status, 'synced');
  // O que mudou aqui prevalece nos dois hábitos pendentes; o terceiro vem da nuvem.
  assert.equal(settings.habits.hagua0001.goal, 6);
  assert.deepEqual(settings.habits.hmedita02, CALM);
  assert.equal(settings.habits.hler00003.name, 'Leitura');
  assert.deepEqual(firebase.value.habits, settings.habits);
  assert.equal(storage.getItem(SETTINGS_PENDING_KEY), null);
});

test('hábito removido da nuvem some daqui; apagados com tudo, voltam deste aparelho', async () => {
  firebase.value = { stepGoal: 9000, habits: { hagua0001: WATER, hmedita02: CALM } };
  const store = open();
  await store.load();
  await store.save({ stepGoal: 9500 }); // este aparelho já salvou ajustes alguma vez
  // Outro aparelho (ou o console) tirou um hábito: sem pendência aqui, vale a nuvem.
  delete firebase.value.habits.hmedita02;
  assert.deepEqual((await store.load()).settings.habits, { hagua0001: WATER });

  // O nó inteiro sumiu: os ajustes deste aparelho, hábitos inclusive, voltam para lá.
  firebase.value = null;
  const { settings, status } = await open().load();
  assert.equal(status, 'synced');
  assert.deepEqual(settings.habits, { hagua0001: WATER });
  assert.deepEqual(firebase.value.habits, { hagua0001: WATER });
  assert.equal(firebase.value.stepGoal, 9500);
});

test('hábitos de um backup entram por id: nada some e o limite de ativos vale', async () => {
  const store = open();
  await store.load();
  const six = Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [
      `hab${i}`,
      { name: `Hábito ${i}`, icon: 'target', type: 'check', order: i + 1 },
    ]),
  );
  await store.save({ habits: six });
  assert.equal(Object.keys(firebase.value.habits).length, 6);
  // O backup traz um dos seis (com outro nome) e um que não existe aqui.
  await store.save({
    habits: { hab0: { ...six.hab0, name: 'Do backup' }, hvelho001: { name: 'Antigo', type: 'check', order: 0 } },
  });
  const { habits } = store.get();
  assert.equal(Object.keys(habits).length, 7);
  assert.equal(habits.hab0.name, 'Do backup');
  assert.equal(habits.hvelho001.archived, true); // os seis daqui continuam ativos
  assert.equal(Object.values(habits).filter((habit) => !habit.archived).length, 6);
  assert.deepEqual(firebase.value.habits, habits);
});

test('pendência de hábito com id inválido é ignorada; pendência estragada reenvia os hábitos também', async () => {
  storage.setItem(SETTINGS_KEY, JSON.stringify({ habits: { hagua0001: WATER }, updatedAt: NOW.toISOString() }));
  storage.setItem(SETTINGS_PENDING_KEY, JSON.stringify(['habits/hagua0001', 'habits/ID RUIM', 'habits/', 'lixo']));
  await open().load();
  assert.deepEqual(firebase.bodies[0], { 'habits/hagua0001': WATER, updatedAt: NOW.toISOString() });

  firebase.bodies = [];
  storage.setItem(SETTINGS_PENDING_KEY, '{quebrado');
  await open().load();
  assert.deepEqual(firebase.bodies[0]['habits/hagua0001'], WATER);
  assert.equal(firebase.bodies[0].stepGoal, 8000);
});
