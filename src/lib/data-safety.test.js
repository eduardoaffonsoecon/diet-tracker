import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import {
  CLOUD_TITLE,
  DEVICE_TITLE,
  WELCOME_KEY,
  cloudConfirmed,
  describeCloudData,
  describeDeviceData,
  describePrep,
  driveUpToDate,
  missingPhotosSummary,
  newPhoneSteps,
  newPhoneText,
  parsePhotoMark,
  photoMarkCheck,
  prepStepText,
  prepareSwitch,
  summarizeSafety,
  welcomeActions,
  welcomeDecision,
  welcomeSummary,
} from './data-safety.js';

const NOW = new Date('2026-12-25T12:00:00.000Z');
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString();
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const drive = (patch = {}) => ({
  available: true,
  connected: true,
  state: 'synced',
  step: null,
  progress: null,
  error: null,
  busy: null,
  lastSyncAt: ago(5 * MINUTE),
  remote: { photos: 12, privateLog: true },
  ...patch,
});
const driveOff = { available: true, connected: false, state: 'off', busy: null, lastSyncAt: null, remote: null };

// ---- O que fica na nuvem ----

test('nuvem: na conta, com tudo enviado', () => {
  assert.deepEqual(describeCloudData({ loginOn: true, status: 'synced' }), {
    tone: 'good',
    text: 'Na nuvem, na sua conta',
    detail: 'Tudo enviado',
    action: null,
    short: null,
  });
});

test('nuvem: alterações na fila esperam internet, com o botão de enviar', () => {
  const one = describeCloudData({ loginOn: true, status: 'offline', pendingCount: 1 });
  assert.equal(one.tone, 'warn');
  assert.equal(one.text, 'Na nuvem, na sua conta');
  assert.equal(one.detail, '1 alteração esperando internet');
  assert.equal(one.action, 'sync');
  const many = describeCloudData({ loginOn: true, status: 'pending', pendingCount: 3 });
  assert.equal(many.detail, '3 alterações esperando internet');
  assert.equal(many.short, '3 alterações esperando internet');
  // Com o envio em andamento, o botão não aparece.
  assert.equal(describeCloudData({ loginOn: true, status: 'syncing', pendingCount: 3 }).action, null);
});

test('nuvem: sem conexão e sem nada na fila continua calma', () => {
  const row = describeCloudData({ loginOn: true, status: 'offline' });
  assert.equal(row.tone, 'calm');
  assert.equal(row.detail, 'Tudo enviado · sem conexão agora');
  assert.equal(describeCloudData({ loginOn: true, status: 'syncing' }).detail, 'Conferindo…');
});

test('nuvem: com o login desligado diz a verdade, sem falar em conta', () => {
  const row = describeCloudData({ loginOn: false, status: 'synced' });
  assert.equal(row.text, 'Na nuvem, sem login');
  assert.equal(row.detail, 'Tudo enviado · a proteção com login está desligada');
  assert.equal(row.tone, 'calm');
  assert.doesNotMatch(JSON.stringify(row), /sua conta/);
});

test('nuvem: o banco recusando a conta é erro e leva à página Conta', () => {
  const row = describeCloudData({ loginOn: true, status: 'denied', pendingCount: 2 });
  assert.equal(row.tone, 'error');
  assert.equal(row.text, 'O banco recusou o acesso desta conta');
  assert.equal(row.detail, '2 alterações guardadas só neste aparelho');
  assert.equal(row.action, 'account');
  assert.match(describeCloudData({ loginOn: true, status: 'denied' }).detail, /só neste aparelho/);
});

test('nuvem: registros que sumiram de lá não são "tudo enviado"', () => {
  const row = describeCloudData({ loginOn: true, status: 'synced', held: 12 });
  assert.equal(row.tone, 'warn');
  assert.equal(row.text, '12 registros sumiram da nuvem');
  assert.match(row.detail, /Continuam neste aparelho/);
  assert.equal(row.short, '12 registros só neste aparelho');
  assert.equal(describeCloudData({ status: 'synced', held: 1 }).text, '1 registro sumiu da nuvem');
});

// ---- O que fica só no aparelho ----

test('aparelho: sem foto nem registro privado, a linha é calma e não pede nada', () => {
  for (const state of [{}, { drive: driveOff }, { drive: null, lastBackupAt: ago(40 * DAY) }]) {
    const row = describeDeviceData({ ready: true, hasData: false, now: NOW, ...state });
    assert.equal(row.tone, 'calm');
    assert.equal(row.text, 'Nada para guardar ainda');
    assert.deepEqual(row.actions, []);
    assert.equal(row.kind, 'none');
  }
});

test('aparelho: antes de ler as fotos não afirma nada', () => {
  const row = describeDeviceData({ ready: false, hasData: false, unsaved: false });
  assert.equal(row.text, 'Conferindo…');
  assert.equal(row.tone, 'calm');
  assert.deepEqual(row.actions, []);
});

test('aparelho: sem cópia nenhuma avisa e oferece o backup (e o Drive, se o app o tiver)', () => {
  const row = describeDeviceData({ hasData: true, unsaved: true, now: NOW });
  assert.equal(row.tone, 'warn');
  assert.equal(row.text, 'Só neste aparelho: sem cópia');
  assert.deepEqual(row.actions, ['backup']);
  assert.deepEqual(describeDeviceData({ hasData: true, unsaved: true, drive: driveOff, now: NOW }).actions, [
    'backup',
    'connect',
  ]);
});

test('aparelho: backup em arquivo em dia, de hoje, de ontem e de dias atrás', () => {
  const at = (ms) => describeDeviceData({ hasData: true, unsaved: false, lastBackupAt: ago(ms), now: NOW });
  assert.equal(at(12 * DAY).text, 'Backup em arquivo há 12 dias');
  assert.equal(at(12 * DAY).tone, 'good');
  assert.deepEqual(at(12 * DAY).actions, []);
  assert.equal(at(DAY).text, 'Backup em arquivo feito ontem');
  assert.equal(at(MINUTE).text, 'Backup em arquivo feito hoje');
  // A hora também pode vir em milissegundos (use-backup-reminder.js).
  assert.equal(
    describeDeviceData({ hasData: true, lastBackupAt: ago(12 * DAY), now: NOW.getTime() }).text,
    'Backup em arquivo há 12 dias',
  );
});

test('aparelho: backup em arquivo mais velho do que as fotos pede outro', () => {
  const row = describeDeviceData({ hasData: true, unsaved: true, lastBackupAt: ago(12 * DAY), now: NOW });
  assert.equal(row.tone, 'warn');
  assert.equal(row.text, 'Backup em arquivo há 12 dias');
  assert.match(row.detail, /mais nova/);
  assert.deepEqual(row.actions, ['backup']);
  assert.equal(row.short, 'Backup em arquivo desatualizado');
});

test('aparelho: no Google Drive, com a hora da última cópia', () => {
  const row = describeDeviceData({ hasData: true, unsaved: true, drive: drive(), now: NOW });
  assert.equal(row.tone, 'good');
  assert.equal(row.text, 'No Google Drive, atualizado há 5 min');
  assert.equal(row.detail, 'Lá agora: 12 fotos e o registro privado');
  assert.deepEqual(row.actions, []);
  assert.equal(row.kind, 'drive');
  assert.equal(
    describeDeviceData({ drive: drive({ lastSyncAt: ago(1000) }), now: NOW }).text,
    'No Google Drive, atualizado agora',
  );
});

test('aparelho: Drive enviando, sem conexão, pedindo reconexão e com erro', () => {
  const sending = describeDeviceData({
    hasData: true,
    drive: drive({ state: 'syncing', step: 'upload', progress: { done: 2, total: 12 } }),
    now: NOW,
  });
  assert.equal(sending.tone, 'calm');
  assert.equal(sending.detail, 'Enviando 3 de 12 fotos');

  const offline = describeDeviceData({ hasData: true, drive: drive({ state: 'offline' }), now: NOW });
  assert.equal(offline.tone, 'calm');
  assert.equal(offline.text, 'No Google Drive, atualizado há 5 min');

  const auth = describeDeviceData({ hasData: true, drive: drive({ state: 'needs_auth' }), now: NOW });
  assert.equal(auth.tone, 'warn');
  assert.deepEqual(auth.actions, ['reconnect']);
  assert.equal(auth.short, 'Reconecte o Google Drive');

  const full = describeDeviceData({ hasData: true, drive: drive({ state: 'error', error: 'quota' }), now: NOW });
  assert.equal(full.tone, 'error');
  assert.match(full.detail, /Google Drive está cheio/);
  assert.deepEqual(full.actions, ['retry']);
});

test('aparelho: Drive ligado, mas a primeira cópia ainda não foi feita', () => {
  const first = describeDeviceData({ hasData: true, drive: drive({ state: 'syncing', lastSyncAt: null }), now: NOW });
  assert.equal(first.tone, 'calm');
  assert.equal(first.text, 'No Google Drive: primeira cópia em andamento');
  // Sem conexão e com algo aqui: ainda não há cópia nenhuma, e o arquivo resolve.
  const stuck = describeDeviceData({ hasData: true, drive: drive({ state: 'offline', lastSyncAt: null }), now: NOW });
  assert.equal(stuck.tone, 'warn');
  assert.deepEqual(stuck.actions, ['backup']);
  const empty = describeDeviceData({ hasData: false, drive: drive({ state: 'offline', lastSyncAt: null }), now: NOW });
  assert.equal(empty.tone, 'calm');
  assert.deepEqual(empty.actions, []);
});

// ---- O resumo do menu ----

test('menu: uma linha curta, e só o que pede atenção quando algo pede', () => {
  const good = describeCloudData({ loginOn: true, status: 'synced' });
  const summary = (cloud, device) => summarizeSafety(cloud, describeDeviceData({ now: NOW, ...device }));
  assert.deepEqual(summary(good, {}), { hint: 'Tudo guardado na nuvem', tone: 'calm' });
  assert.deepEqual(summary(good, { hasData: true, drive: drive() }), {
    hint: 'Na nuvem e no seu Google Drive',
    tone: 'calm',
  });
  assert.deepEqual(summary(good, { hasData: true, lastBackupAt: ago(12 * DAY) }), {
    hint: 'Na nuvem · backup em arquivo há 12 dias',
    tone: 'calm',
  });
  assert.deepEqual(summary(good, { ready: false }), { hint: 'Registros na nuvem', tone: 'calm' });
  assert.deepEqual(summary(good, { hasData: true, unsaved: true }), {
    hint: 'Fotos e registro privado sem cópia',
    tone: 'warn',
  });
  const pending = describeCloudData({ loginOn: true, status: 'offline', pendingCount: 2 });
  assert.deepEqual(summary(pending, { hasData: true, drive: drive() }), {
    hint: '2 alterações esperando internet',
    tone: 'warn',
  });
  // O erro vem antes do aviso.
  const denied = describeCloudData({ loginOn: true, status: 'denied' });
  assert.equal(summary(denied, { hasData: true, unsaved: true }).tone, 'error');
  assert.equal(summary(pending, { hasData: true, drive: drive({ state: 'error', error: 'quota' }) }).tone, 'error');
  // Cabe numa linha do menu.
  for (const device of [{}, { hasData: true, unsaved: true }, { hasData: true, lastBackupAt: ago(400 * DAY) }]) {
    assert.ok(summary(good, device).hint.length <= 42, summary(good, device).hint);
  }
});

// ---- Preparar a troca ----

const cloudOk = { loginOn: true, status: 'synced', pendingCount: 0, held: 0, days: 44 };

// Roda a preparação com dublês e devolve os passos, as chamadas e o resultado.
async function prepare({ states, backup = { ok: true, shared: true, photos: 4, size: '1,2 MB' } }) {
  const calls = [];
  const steps = [];
  const queue = [...states];
  const result = await prepareSwitch({
    sync: async () => calls.push('sync'),
    readState: async () => (queue.length > 1 ? queue.shift() : queue[0]),
    syncDrive: async () => calls.push('syncDrive'),
    runBackup: async (progress) => {
      calls.push('backup');
      progress(1, 4);
      if (backup instanceof Error) throw backup;
      return backup;
    },
    onStep: (id, progress) => steps.push(progress ? `${id} ${progress.done}/${progress.total}` : id),
  });
  return { calls, steps, result, shown: describePrep(result) };
}

test('preparar: nuvem em dia e nada só no aparelho, não pede arquivo', async () => {
  const { calls, steps, shown } = await prepare({ states: [{ ...cloudOk, hasData: false, drive: driveOff }] });
  assert.deepEqual(calls, ['sync']);
  assert.deepEqual(steps, ['cloud']);
  assert.equal(shown.ready, true);
  assert.equal(shown.verdict, 'Pronto. Pode trocar de celular.');
  assert.deepEqual(
    shown.items.map((item) => [item.id, item.ok, item.title]),
    [
      ['cloud', true, CLOUD_TITLE],
      ['device', true, DEVICE_TITLE],
    ],
  );
  assert.equal(shown.items[0].detail, 'Na nuvem, na sua conta: 44 dias registrados');
  assert.equal(shown.items[1].detail, 'Nada só neste celular para levar');
});

test('preparar: com fotos e sem Drive, gera o backup completo', async () => {
  const { calls, steps, shown } = await prepare({ states: [{ ...cloudOk, hasData: true, drive: driveOff }] });
  assert.deepEqual(calls, ['sync', 'backup']);
  assert.deepEqual(steps, ['cloud', 'file', 'file 1/4']);
  assert.equal(shown.ready, true);
  assert.equal(shown.items[1].detail, 'No backup completo que você guardou agora: 4 fotos (1,2 MB)');
  assert.equal(shown.verdict, 'Pronto. Leve o arquivo do backup para o celular novo.');
});

test('preparar: com o Drive em dia, as fotos já estão lá e não há arquivo', async () => {
  const { calls, shown } = await prepare({ states: [{ ...cloudOk, hasData: true, drive: drive() }] });
  assert.deepEqual(calls, ['sync']);
  assert.equal(shown.ready, true);
  assert.equal(shown.items[1].detail, 'No seu Google Drive: 12 fotos e o registro privado. Não precisa de arquivo');
});

test('preparar: com o Drive atrasado, pede uma rodada antes de decidir', async () => {
  const sending = { ...cloudOk, hasData: true, drive: drive({ state: 'pending' }) };
  const done = { ...cloudOk, hasData: true, drive: drive() };
  const waited = await prepare({ states: [sending, done] });
  assert.deepEqual(waited.calls, ['sync', 'syncDrive']);
  assert.deepEqual(waited.steps, ['cloud', 'drive']);
  assert.equal(waited.shown.ready, true);
  // Se mesmo assim o Drive não ficou em dia, o arquivo resolve.
  const stuck = await prepare({ states: [sending, sending] });
  assert.deepEqual(stuck.calls, ['sync', 'syncDrive', 'backup']);
  assert.equal(stuck.shown.ready, true);
  // Reconectar resolve um Drive que pedia autorização.
  const reconnected = await prepare({
    states: [{ ...cloudOk, hasData: true, drive: drive({ state: 'needs_auth' }) }, done],
  });
  assert.deepEqual(reconnected.calls, ['sync', 'syncDrive']);
});

test('preparar: Drive sem conexão, pedindo reconexão ou com erro não conta como cópia', async () => {
  for (const patch of [{ state: 'offline' }, { state: 'needs_auth' }, { state: 'error', error: 'quota' }]) {
    const { calls } = await prepare({ states: [{ ...cloudOk, hasData: true, drive: drive(patch) }] });
    assert.deepEqual(calls, ['sync', 'syncDrive', 'backup'], patch.state);
  }
  // A rodada que falha não derruba a preparação.
  const result = await prepareSwitch({
    sync: async () => {},
    readState: async () => ({ ...cloudOk, hasData: true, drive: drive({ state: 'offline' }) }),
    syncDrive: async () => {
      throw new Error('rede');
    },
    runBackup: async () => ({ ok: true, shared: true, photos: 2, size: '1,0 MB' }),
  });
  assert.equal(describePrep(result).ready, true);
  assert.equal(driveUpToDate(drive()), true);
  assert.equal(driveUpToDate(drive({ lastSyncAt: null })), false);
  assert.equal(driveUpToDate(drive({ state: 'pending' })), false);
  assert.equal(driveUpToDate(driveOff), false);
  assert.equal(driveUpToDate(null), false);
});

test('preparar: sem internet e com fila, diz o que faltou e o arquivo leva tudo', async () => {
  const offline = { ...cloudOk, status: 'offline', pendingCount: 2, hasData: false, drive: driveOff };
  const { calls, shown } = await prepare({ states: [offline] });
  // Mesmo sem nada só no aparelho, o arquivo é gerado: ele leva os registros que não subiram.
  assert.deepEqual(calls, ['sync', 'backup']);
  assert.equal(shown.items[0].ok, false);
  assert.equal(
    shown.items[0].detail,
    'Sem conexão: 2 alterações ainda estão só neste celular. O backup que você guardou leva tudo.',
  );
  assert.equal(shown.items[1].ok, true);
  assert.equal(shown.ready, true);
  assert.equal(shown.verdict, 'Pronto. Leve o arquivo do backup para o celular novo.');
});

test('preparar: sem internet e com o arquivo fechado sem guardar, ainda falta', async () => {
  const offline = { ...cloudOk, status: 'offline', pendingCount: 1, hasData: false, drive: driveOff };
  const closed = await prepare({ states: [offline], backup: { ok: true, shared: false, photos: 0 } });
  assert.equal(closed.shown.ready, false);
  assert.equal(
    closed.shown.items[0].detail,
    'Sem conexão: 1 alteração ainda está só neste celular. O arquivo do backup, que levaria tudo, não foi guardado.',
  );
  assert.equal(closed.shown.verdict, 'Ainda falta: veja acima e toque de novo.');

  const withPhotos = await prepare({
    states: [{ ...offline, hasData: true }],
    backup: { ok: true, shared: false, photos: 3 },
  });
  assert.equal(withPhotos.shown.ready, false);
  assert.equal(withPhotos.shown.items[1].ok, false);
  assert.match(withPhotos.shown.items[1].detail, /não foi guardado/);
  assert.doesNotMatch(withPhotos.shown.items[0].detail, /não foi guardado/);
});

test('preparar: o backup que falha aparece com a mensagem dele', async () => {
  const state = { ...cloudOk, hasData: true, drive: driveOff };
  const failed = await prepare({
    states: [state],
    backup: { ok: false, message: 'Outra exportação está em andamento.' },
  });
  assert.equal(failed.shown.ready, false);
  assert.equal(failed.shown.items[0].ok, true);
  assert.deepEqual(failed.shown.items[1], {
    id: 'device',
    title: DEVICE_TITLE,
    ok: false,
    detail: 'Outra exportação está em andamento.',
  });
  // Uma falha inesperada não derruba a preparação.
  const thrown = await prepare({ states: [state], backup: new Error('boom') });
  assert.equal(thrown.shown.ready, false);
  assert.equal(thrown.shown.items[1].detail, 'Não foi possível fazer o backup. Tente de novo.');
});

test('preparar: a sincronização que falha não impede a conferência', async () => {
  const result = await prepareSwitch({
    sync: async () => {
      throw new Error('rede');
    },
    readState: async () => ({ ...cloudOk, status: 'offline', hasData: false, drive: null }),
    runBackup: async () => ({ ok: true, shared: true, photos: 0 }),
  });
  const shown = describePrep(result);
  assert.equal(shown.items[0].ok, false);
  assert.match(shown.items[0].detail, /^Sem conexão: não deu para conferir a nuvem agora\./);
  assert.equal(shown.ready, true);
});

test('preparar: acesso negado e registros retidos são ditos com o que fazer', () => {
  const describe = (state) =>
    describePrep({ state: { ...cloudOk, hasData: false, ...state }, onDrive: false, file: null });
  assert.match(describe({ status: 'denied' }).items[0].detail, /recusou o acesso desta conta.*Conta/);
  assert.match(describe({ held: 3 }).items[0].detail, /^3 registros estão só neste celular.*Enviar de novo/);
  assert.match(describe({ held: 1 }).items[0].detail, /^1 registro está só neste celular/);
  assert.equal(describe({ status: 'syncing' }).items[0].detail, 'A conferência com a nuvem não terminou.');
  assert.equal(describe({ held: 3 }).ready, false);
  // Conta sem registro nenhum, com o login desligado.
  assert.equal(describe({ days: 0, loginOn: false }).items[0].detail, 'Na nuvem, sem login: nenhum registro ainda');
  assert.equal(cloudConfirmed({ status: 'synced' }), true);
  assert.equal(cloudConfirmed({ status: 'synced', pendingCount: 1 }), false);
  assert.equal(cloudConfirmed({ status: 'pending' }), false);
  assert.equal(cloudConfirmed({ status: 'synced', held: 2 }), false);
});

test('preparar: o texto de cada passo', () => {
  assert.equal(prepStepText('cloud'), 'Enviando o que falta e conferindo a nuvem…');
  assert.equal(prepStepText('drive'), 'Atualizando a cópia no Google Drive…');
  assert.equal(prepStepText('file'), 'Preparando o backup completo…');
  assert.equal(prepStepText('file', { done: 3, total: 12 }), 'Preparando o backup: 3 de 12…');
  assert.equal(prepStepText(null), '');
});

// ---- No celular novo ----

test('celular novo: três passos, com o e-mail da conta', () => {
  const steps = newPhoneSteps({ loginOn: true, email: 'pessoa@exemplo.com' });
  assert.deepEqual(
    steps.map((step) => step.title),
    ['Instale o Áureo', 'Entre com a mesma conta', 'Traga as fotos'],
  );
  assert.equal(steps[1].hint, 'pessoa@exemplo.com');
  assert.match(steps[2].hint, /Importar backup/);
  assert.match(newPhoneSteps({ loginOn: true, driveConnected: true })[2].hint, /Conectar ao Google Drive/);
  // Sem nada só neste celular, o terceiro passo diz que sobra (com o Drive ligado, continua valendo).
  assert.equal(newPhoneSteps({ nothingToBring: true })[2].hint, 'Hoje não há nenhuma neste celular: pode pular');
  assert.match(newPhoneSteps({ nothingToBring: true, driveConnected: true })[2].hint, /Google Drive/);
  // Sem login não há conta: o app abre direto.
  assert.equal(newPhoneSteps({ loginOn: false })[1].title, 'Abra o app');
  assert.equal(newPhoneSteps({ loginOn: true })[1].hint, 'O mesmo e-mail e a mesma senha');
});

test('celular novo: o texto para enviar tem só as instruções', () => {
  const text = newPhoneText({ loginOn: true, email: 'pessoa@exemplo.com' });
  assert.deepEqual(text.split('\n'), [
    'Áureo no celular novo',
    '1. Instale o Áureo: O mesmo app deste celular.',
    '2. Entre com a mesma conta: pessoa@exemplo.com.',
    '3. Traga as fotos: Ajustes, Backup e fotos, Importar backup: escolha o arquivo .zip.',
    'Os registros, os passos, os batimentos e as metas voltam sozinhos.',
  ]);
  // O que vai para outro app não cita o registro privado.
  for (const options of [{}, { loginOn: true }, { loginOn: true, driveConnected: true }]) {
    assert.doesNotMatch(newPhoneText(options), /privad|private/i);
  }
});

// ---- Boas-vindas ----

test('boas-vindas: aparelho sem dados locais em que a nuvem trouxe registros', () => {
  const fresh = { loginOn: true, firstRun: true, seen: false, loaded: true, status: 'synced', days: 44 };
  assert.equal(welcomeDecision(fresh), 'show');
  // Conta nova e vazia: não aparece, e a decisão fica gravada.
  assert.equal(welcomeDecision({ ...fresh, days: 0 }), 'skip');
  // Enquanto a nuvem não confirma, espera: sem conexão, um aparelho novo não é uma conta vazia, e
  // um registro feito aqui antes da resposta não é um dado que "voltou".
  assert.equal(welcomeDecision({ ...fresh, loaded: false }), 'wait');
  assert.equal(welcomeDecision({ ...fresh, status: 'syncing' }), 'wait');
  assert.equal(welcomeDecision({ ...fresh, status: 'offline', days: 0 }), 'wait');
  assert.equal(welcomeDecision({ ...fresh, status: 'pending', days: 1 }), 'wait');
  assert.equal(welcomeDecision({ ...fresh, status: 'denied', days: 0 }), 'wait');
  // Uma vez por aparelho; nunca num aparelho que já tinha os dados, nem sem login.
  assert.equal(welcomeDecision({ ...fresh, seen: true }), 'never');
  assert.equal(welcomeDecision({ ...fresh, firstRun: false }), 'never');
  assert.equal(welcomeDecision({ ...fresh, loginOn: false }), 'never');
  assert.equal(welcomeDecision(), 'never');
  assert.equal(WELCOME_KEY, 'diet-welcome-back');
});

test('boas-vindas: quantos dias e desde quando', () => {
  const entries = [{ date: '2026-12-01' }, { date: '2026-11-12' }, { date: '2026-12-24' }, { date: '2026-12-24' }];
  assert.equal(welcomeSummary(entries), '3 dias registrados, desde novembro de 2026.');
  assert.equal(welcomeSummary([{ date: '2027-01-02' }]), '1 dia registrado, desde janeiro de 2027.');
  assert.equal(welcomeSummary([]), null);
  assert.equal(welcomeSummary([{}, null]), null);
});

test('boas-vindas: só oferece trazer as fotos a um aparelho que não tem nenhuma', () => {
  const empty = { deviceReady: true, hasDeviceData: false, driveConfigured: false, driveConnected: false };
  assert.deepEqual(welcomeActions(empty), ['import']);
  assert.deepEqual(welcomeActions({ ...empty, driveConfigured: true }), ['drive', 'import']);
  // Já tem fotos ou registro privado, ainda não se sabe, ou o Drive já está ligado aqui: nada a oferecer.
  assert.deepEqual(welcomeActions({ ...empty, hasDeviceData: true }), []);
  assert.deepEqual(welcomeActions({ ...empty, deviceReady: false }), []);
  assert.deepEqual(welcomeActions({ ...empty, driveConfigured: true, driveConnected: true }), []);
  assert.deepEqual(welcomeActions(), []);
});

// ---- Fotos que não vieram junto ----

test('fotos que não vieram: o app lembrava de fotos e abriu sem nenhuma', () => {
  const restored = { ready: true, available: true, count: 0, marked: 12 };
  assert.equal(photoMarkCheck(restored), 'missing');
  assert.equal(missingPhotosSummary(12), 'O app guardava 12 fotos e agora não tem nenhuma.');
  assert.equal(missingPhotosSummary(1), 'O app guardava 1 foto e agora não tem nenhuma.');
  // Depois de avisar, a lembrança volta a acompanhar o acervo: o aviso é um só.
  assert.equal(photoMarkCheck({ ...restored, told: true }), 'track');
  // Com o Drive ligado, ele traz as fotos: espera sem avisar e sem apagar a lembrança.
  assert.equal(photoMarkCheck({ ...restored, driveConnected: true }), 'drive');
  assert.equal(photoMarkCheck({ ...restored, driveConnected: true, told: true }), 'drive');
});

test('fotos que não vieram: aparelho novo, fotos no lugar ou fotos apagadas pela pessoa não avisam', () => {
  const base = { ready: true, available: true };
  assert.equal(photoMarkCheck({ ...base, count: 0, marked: 0 }), 'track'); // nunca teve foto
  assert.equal(photoMarkCheck({ ...base, count: 12, marked: 12 }), 'track');
  assert.equal(photoMarkCheck({ ...base, count: 3, marked: 0 }), 'track'); // primeira foto
  // Tinha fotos nesta abertura e zerou: foi a pessoa que apagou (com ou sem Drive).
  assert.equal(photoMarkCheck({ ...base, count: 0, marked: 12, hadPhotos: true }), 'track');
  assert.equal(photoMarkCheck({ ...base, count: 0, marked: 12, hadPhotos: true, driveConnected: true }), 'track');
});

test('fotos que não vieram: sem o índice lido, ou sem lugar para fotos, a lembrança fica como está', () => {
  assert.equal(photoMarkCheck({ ready: false, available: true, count: 0, marked: 12 }), 'wait');
  assert.equal(photoMarkCheck({ ready: true, available: false, count: 0, marked: 12 }), 'wait');
  assert.equal(photoMarkCheck(), 'wait');
});

test('a lembrança das fotos só vale como número inteiro positivo', () => {
  assert.equal(parsePhotoMark('12'), 12);
  for (const raw of [null, '', '0', '-3', '2.5', 'muitas', 'NaN']) assert.equal(parsePhotoMark(raw), 0);
});

// ---- Travas ----

const SRC = resolve(new URL('..', import.meta.url).pathname);
const read = (file) => readFileSync(join(SRC, file), 'utf8');
const code = (file) =>
  read(file)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const importsOf = (file) => {
  const found = [];
  for (const [, specifier] of read(file).matchAll(
    /(?:\bfrom\s+|\bimport\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]+)['"]/gm,
  )) {
    const target = resolve(SRC, dirname(file), specifier);
    if (existsSync(target)) found.push(relative(SRC, target).split('\\').join('/'));
  }
  return found;
};
function closure(file, seen = new Set()) {
  for (const dependency of importsOf(file)) {
    if (seen.has(dependency)) continue;
    seen.add(dependency);
    closure(dependency, seen);
  }
  return seen;
}

const SAFETY = [
  'components/safety/DataSafety.jsx',
  'components/safety/SwitchPhoneSheet.jsx',
  'components/safety/WelcomeBack.jsx',
  'components/safety/send-steps.js',
  'components/safety/use-data-safety.js',
];
const NETWORK = /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|navigator\.share\b/;
// O backup completo e a camada do Drive (o cliente, a autorização, a sincronização e os hooks dela).
const isBackupOrDrive = (file) =>
  /^(lib\/(full-backup|backup|drive-(api|auth|sync|merge))\.js|drive\.js|components\/(backup-export|use-backup|use-drive-backup)\.js)$/.test(
    file,
  );
// As fotos e o registro privado.
const isPhotoOrPrivate = (file) =>
  /(^|\/)(photos|photo-[^/]+|private-[^/]+|use-private-log|device-store)\.jsx?$/.test(file) ||
  file.startsWith('components/photos/');

test('as regras são puras: não falam com a rede nem leem o aparelho', () => {
  const source = code('lib/data-safety.js');
  assert.doesNotMatch(source, NETWORK);
  assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.|window\./);
  assert.deepEqual(importsOf('lib/data-safety.js').sort(), [
    'lib/backup-reminder.js',
    'lib/dates.js',
    'lib/drive-status.js',
  ]);
});

test('as telas da troca de celular não fazem requisições nem carregam o backup ou a camada do Drive', () => {
  for (const file of SAFETY) {
    assert.ok(existsSync(join(SRC, file)), `${file} não existe mais: atualize a lista deste teste`);
    assert.doesNotMatch(code(file), NETWORK, `${file} não pode fazer requisições`);
    // O backup completo e as ações do Drive chegam dos Ajustes, como funções: estas telas não os importam.
    const reached = [...closure(file)].filter(isBackupOrDrive);
    assert.deepEqual(reached, [], `${file} carrega ${reached.join(', ')}`);
  }
  // Controle: as travas reconhecem os módulos que vigiam.
  assert.ok(isBackupOrDrive('components/use-backup.js') && isBackupOrDrive('drive.js'));
  assert.ok(!isBackupOrDrive('lib/drive-status.js') && !isBackupOrDrive('lib/backup-reminder.js'));
});

test('o que manda as instruções para fora não carrega fotos, registro privado nem backup', () => {
  const loaded = [...closure('components/safety/send-steps.js')];
  assert.ok(loaded.includes('lib/share.js'), 'controle: o envio passa por lib/share.js');
  const leaks = loaded.filter((file) => isPhotoOrPrivate(file) || isBackupOrDrive(file) || /backup/.test(file));
  assert.deepEqual(leaks, [], `send-steps.js carrega ${leaks.join(', ')}`);
  assert.ok(isPhotoOrPrivate('lib/private-log.js') && isPhotoOrPrivate('components/photos/photo-store.js'));
});
