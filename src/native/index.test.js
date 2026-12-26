// Fallback do navegador: fora do app Android (aqui, no Node, sem a ponte nativa do Capacitor),
// todas as funções respondem de forma segura, sem lançar erro.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  authenticateWithDevice,
  authorizeDrive,
  clearDriveToken,
  getDeviceLockStatus,
  getHealthLink,
  getHealthPermissions,
  getHealthStatus,
  getNativeInfo,
  getNotificationStatus,
  getSigningDigest,
  isNativeApp,
  onAppPause,
  onAppResume,
  onAppShortcut,
  onOpenRegister,
  openExternalUrl,
  openHealthSettings,
  openSamsungHealth,
  performHaptic,
  readDailyHeartRate,
  readHeartDetails,
  readSleepNights,
  readDailySteps,
  readDaySummary,
  requestHealthPermission,
  requestHealthPermissions,
  requestNotificationPermission,
  scheduleLogReminder,
  scheduleWalkReminders,
  setCloudAuth,
  setLoggedDays,
  setWidgetData,
  setSecureScreen,
  setSyncTarget,
} from './index.js';

afterEach(() => {
  delete globalThis.document;
  delete globalThis.window;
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

test('sem o app, nenhum dado de saúde: permissões false e o dia vazio', async () => {
  const none = { steps: false, sleep: false, exercise: false, weight: false, heart: false };
  assert.deepEqual(await getHealthPermissions(), none);
  assert.equal(await getHealthLink(), null);
  assert.equal(await openSamsungHealth(), undefined);
  assert.deepEqual(await requestHealthPermissions(['sleep', 'exercise', 'weight']), none);
  const empty = { sleepMinutes: null, exercises: [], weightKg: null };
  assert.deepEqual(await readDaySummary('2026-12-21'), empty);
  assert.deepEqual(await readDaySummary('ontem'), empty);
  assert.deepEqual(await readDailyHeartRate('2026-12-01', '2026-12-21'), {});
  assert.deepEqual(await readHeartDetails(['2026-12-21']), {});
  assert.deepEqual(await readSleepNights('2026-12-01', '2026-12-21'), {});
});

test('lembrete de registro: nada é agendado, guardado ou ouvido fora do app', async () => {
  assert.deepEqual(await scheduleLogReminder({ enabled: true, time: '21:00' }), { scheduled: false });
  assert.deepEqual(await scheduleLogReminder({ enabled: true, time: 'x' }), { scheduled: false });
  assert.equal(await setLoggedDays(['2026-12-21']), undefined);
  assert.equal(await setWidgetData({ date: '2026-12-21', streak: 3, stepGoal: 8000 }), undefined);
  assert.equal(
    await setWidgetData({ date: '2026-12-21', streak: 3, stepGoal: 8000, dietDays: { '2026-12-21': true } }),
    undefined,
  );
  assert.equal(await setWidgetData(), undefined);
  assert.equal(await setSyncTarget({ databaseUrl: 'https://exemplo.firebaseio.com', userId: 'eu' }), undefined);
  assert.equal(await setSyncTarget(), undefined);
  const stop = onOpenRegister(() => assert.fail('não deve ser chamado'));
  assert.doesNotThrow(stop);
  assert.throws(() => onOpenRegister(null), TypeError);
});

test('atalhos do ícone e retorno tátil: fora do app, nada é ouvido nem pedido', () => {
  const stop = onAppShortcut(() => assert.fail('não deve ser chamado'));
  assert.doesNotThrow(stop);
  assert.throws(() => onAppShortcut(null), TypeError);
  assert.equal(performHaptic('confirm'), false);
  assert.equal(performHaptic(), false);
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

test('aviso de atualização: sem assinatura instalada, e o link abre numa aba nova', async () => {
  assert.equal(await getSigningDigest(), null);

  const apk = 'https://github.com/eduardoaffonsoecon/diet-tracker/releases/download/android-v57/diet-tracker.apk';
  // Sem window.open (aqui, no Node) não há como abrir.
  await assert.rejects(openExternalUrl(apk), /Não foi possível abrir/);

  const opened = [];
  globalThis.window = { open: (...args) => (opened.push(args), null) };
  assert.equal(await openExternalUrl(apk), undefined);
  assert.deepEqual(opened, [[apk, '_blank', 'noopener,noreferrer']]);

  // Só https: nada de http, de esquemas que executam código ou de texto que não é endereço.
  for (const url of [
    'http://github.com/a.apk',
    'javascript:alert(1)',
    'intent://x#Intent;end',
    'github.com',
    '',
    null,
  ]) {
    await assert.rejects(openExternalUrl(url), TypeError, String(url));
  }
  assert.equal(opened.length, 1);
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

test('onAppPause: o contrário do onAppResume, com as mesmas garantias', () => {
  assert.doesNotThrow(onAppPause(() => {}));
  assert.throws(() => onAppPause(null), TypeError);

  const target = new EventTarget();
  globalThis.document = {
    visibilityState: 'visible',
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  };
  let calls = 0;
  const stop = onAppPause(() => calls++);

  target.dispatchEvent(new Event('visibilitychange')); // ainda visível
  assert.equal(calls, 0);
  globalThis.document.visibilityState = 'hidden';
  target.dispatchEvent(new Event('visibilitychange'));
  assert.equal(calls, 1);

  stop();
  target.dispatchEvent(new Event('visibilitychange'));
  assert.equal(calls, 1);
});

test('o bloqueio do app não existe fora do app Android: nada confirma, nada protege a tela', async () => {
  assert.deepEqual(await getDeviceLockStatus(), { available: false, reason: 'unsupported' });
  assert.deepEqual(await authenticateWithDevice({ title: 'Desbloquear' }), { result: 'failed', reason: 'unsupported' });
  assert.deepEqual(await authenticateWithDevice(), { result: 'failed', reason: 'unsupported' });
  assert.equal(await setSecureScreen(true), false);
  assert.equal(await setSecureScreen(false), false);
});

test('backup no Drive: fora do app não há autorização nativa, e nada lança erro', async () => {
  assert.deepEqual(await authorizeDrive({ interactive: true }), { status: 'unavailable', accessToken: null });
  assert.deepEqual(await authorizeDrive(), { status: 'unavailable', accessToken: null });
  assert.equal(await clearDriveToken(), undefined);
});
