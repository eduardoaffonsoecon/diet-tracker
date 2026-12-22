// Fallback do navegador: fora do app Android (aqui, no Node, sem a ponte nativa do Capacitor),
// todas as funções respondem de forma segura, sem lançar erro.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  getHealthStatus,
  getNativeInfo,
  getNotificationStatus,
  isNativeApp,
  onAppResume,
  openHealthSettings,
  readDailySteps,
  requestHealthPermission,
  requestNotificationPermission,
  scheduleWalkReminders,
  setCloudAuth,
} from './index.js';

afterEach(() => {
  delete globalThis.document;
});

test('isNativeApp é false fora do app Android', () => {
  assert.equal(isNativeApp(), false);
});

test('os status do Health Connect e das notificações são "unavailable"', async () => {
  assert.equal(await getHealthStatus(), 'unavailable');
  assert.equal(await requestHealthPermission(), 'unavailable');
  assert.equal(await getNotificationStatus(), 'unavailable');
  assert.equal(await requestNotificationPermission(), 'unavailable');
});

test('readDailySteps devolve {} (mesmo com datas inválidas)', async () => {
  assert.deepEqual(await readDailySteps('2026-12-01', '2026-12-20'), {});
  assert.deepEqual(await readDailySteps('ontem', undefined), {});
});

test('scheduleWalkReminders não agenda nada', async () => {
  const plan = { enabled: true, days: [1, 3, 5], time: '18:30', onlyIfBelowGoal: true, stepGoal: 8000 };
  assert.deepEqual(await scheduleWalkReminders(plan), { scheduled: 0, conditional: false });
  assert.deepEqual(await scheduleWalkReminders({ enabled: true, days: [1], time: 'x' }), {
    scheduled: 0,
    conditional: false,
  });
});

test('openHealthSettings não faz nada e getNativeInfo devolve null', async () => {
  assert.equal(await openHealthSettings(), undefined);
  assert.equal(await getNativeInfo(), null);
});

test('setCloudAuth não faz nada (com sessão, sem sessão ou com um valor inesperado)', async () => {
  assert.equal(await setCloudAuth({ apiKey: 'k', tokenUrl: 'https://token.test', refreshToken: 'r' }), undefined);
  assert.equal(await setCloudAuth(null), undefined);
  assert.equal(await setCloudAuth('texto'), undefined);
});

test('onAppResume sem document devolve uma função que não faz nada', () => {
  const stop = onAppResume(() => {});
  assert.equal(typeof stop, 'function');
  assert.doesNotThrow(stop);
  assert.throws(() => onAppResume('não é função'), TypeError);
});

test('onAppResume usa visibilitychange no navegador', () => {
  const target = new EventTarget();
  globalThis.document = {
    visibilityState: 'hidden',
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  };
  let calls = 0;
  const stop = onAppResume(() => calls++);

  target.dispatchEvent(new Event('visibilitychange')); // ainda escondida
  assert.equal(calls, 0);
  globalThis.document.visibilityState = 'visible';
  target.dispatchEvent(new Event('visibilitychange'));
  assert.equal(calls, 1);

  stop();
  target.dispatchEvent(new Event('visibilitychange'));
  assert.equal(calls, 1);
});
