import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BACKUP_INTERVALS,
  BACKUP_REMINDER_KEY,
  DEFAULT_BACKUP_INTERVAL,
  DEFAULT_BACKUP_REMINDER,
  SNOOZE_DAYS,
  createBackupReminder,
  describeLastBackup,
  deviceDataSpan,
  hasUnsavedDeviceData,
  isBackupInterval,
  lastBackupAge,
  normalizeBackupReminder,
  shouldRemindBackup,
} from './backup-reminder.js';

// O lembrete de backup: aparece quando há algo só no aparelho mais novo do que o último backup
// completo e o intervalo escolhido já passou. Tudo decidido por uma função pura.

const DAY = 24 * 60 * 60 * 1000;
const NOW = '2026-12-22T12:00:00.000Z';
const ago = (days, from = NOW) => new Date(Date.parse(from) - days * DAY).toISOString();
const ahead = (days, from = NOW) => new Date(Date.parse(from) + days * DAY).toISOString();
// Há algo só no aparelho, mudado pela última vez há `last` dias (e pela primeira há `first`).
const data = (last, first = last) => ({ first: ago(first), last: ago(last) });

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test('as opções do lembrete: toda semana (padrão), a cada 15 dias, todo mês e nunca', () => {
  assert.deepEqual(
    BACKUP_INTERVALS.map((option) => [option.value, option.label, option.days]),
    [
      ['weekly', 'Toda semana', 7],
      ['biweekly', 'A cada 15 dias', 15],
      ['monthly', 'Todo mês', 30],
      ['never', 'Nunca', null],
    ],
  );
  assert.equal(DEFAULT_BACKUP_INTERVAL, 'weekly');
  assert.equal(SNOOZE_DAYS, 3);
  assert.equal(isBackupInterval('monthly'), true);
  assert.equal(isBackupInterval('daily'), false);
  assert.equal(isBackupInterval(undefined), false);
});

test('lembra quando o intervalo passou desde o último backup e há algo mais novo só no aparelho', () => {
  const base = { now: NOW, deviceData: data(1, 40) };
  for (const [interval, days] of [
    ['weekly', 7],
    ['biweekly', 15],
    ['monthly', 30],
  ]) {
    // Um minuto antes de completar o intervalo, ainda não; ao completar, sim.
    const almost = new Date(Date.parse(ago(days)) + 60_000).toISOString();
    assert.equal(shouldRemindBackup({ ...base, interval, lastBackupAt: almost }), false, `${interval} quase`);
    assert.equal(shouldRemindBackup({ ...base, interval, lastBackupAt: ago(days) }), true, `${interval} no dia`);
    assert.equal(shouldRemindBackup({ ...base, interval, lastBackupAt: ago(days + 20) }), true, `${interval} depois`);
    assert.equal(shouldRemindBackup({ ...base, interval, lastBackupAt: ago(1) }), false, `${interval} ontem`);
  }
  // O padrão é toda semana, e um intervalo desconhecido vale como o padrão.
  assert.equal(shouldRemindBackup({ ...base, lastBackupAt: ago(8) }), true);
  assert.equal(shouldRemindBackup({ ...base, lastBackupAt: ago(6) }), false);
  assert.equal(shouldRemindBackup({ ...base, interval: 'às vezes', lastBackupAt: ago(8) }), true);
  assert.equal(shouldRemindBackup({ ...base, interval: 'às vezes', lastBackupAt: ago(6) }), false);
  // A hora atual pode vir como Date, número ou texto.
  for (const now of [new Date(NOW), Date.parse(NOW), NOW]) {
    assert.equal(shouldRemindBackup({ ...base, now, lastBackupAt: ago(9) }), true);
  }
});

test('"Nunca" não lembra, por mais antigo que seja o backup', () => {
  const overdue = { now: NOW, deviceData: data(1, 400) };
  assert.equal(shouldRemindBackup({ ...overdue, interval: 'never', lastBackupAt: ago(365) }), false);
  assert.equal(shouldRemindBackup({ ...overdue, interval: 'never', lastBackupAt: null }), false);
  assert.equal(shouldRemindBackup({ ...overdue, interval: 'weekly', lastBackupAt: ago(365) }), true);
});

test('sem nada só no aparelho, ou com tudo já no último backup, não lembra', () => {
  const old = { now: NOW, interval: 'weekly', lastBackupAt: ago(60) };
  // Nada só no aparelho: os registros estão na nuvem.
  assert.equal(shouldRemindBackup({ ...old, deviceData: null }), false);
  assert.equal(shouldRemindBackup({ ...old }), false);
  assert.equal(shouldRemindBackup({ ...old, deviceData: {} }), false);
  assert.equal(shouldRemindBackup({ ...old, deviceData: { first: 'ontem', last: 'hoje' } }), false);
  assert.equal(shouldRemindBackup({ now: NOW, lastBackupAt: null, deviceData: null }), false);
  // Tudo o que há no aparelho é mais antigo do que o backup, ou do mesmo instante.
  assert.equal(shouldRemindBackup({ ...old, deviceData: data(61, 90) }), false);
  assert.equal(shouldRemindBackup({ ...old, deviceData: { first: ago(90), last: old.lastBackupAt } }), false);
  // Uma foto tirada depois do backup: lembra.
  assert.equal(shouldRemindBackup({ ...old, deviceData: data(59, 90) }), true);
  assert.equal(shouldRemindBackup({ ...old, deviceData: data(0, 90) }), true);
});

test('sem nenhum backup ainda, o intervalo conta da mudança mais antiga do que só existe no aparelho', () => {
  const never = { now: NOW, interval: 'weekly', lastBackupAt: null };
  // A primeira foto é de ontem: ainda não é hora de incomodar.
  assert.equal(shouldRemindBackup({ ...never, deviceData: data(1) }), false);
  assert.equal(shouldRemindBackup({ ...never, deviceData: data(0, 6) }), false);
  // Uma semana depois da primeira foto, sem backup nenhum: lembra.
  assert.equal(shouldRemindBackup({ ...never, deviceData: data(0, 7) }), true);
  assert.equal(shouldRemindBackup({ ...never, deviceData: data(3, 200) }), true);
  assert.equal(shouldRemindBackup({ ...never, interval: 'monthly', deviceData: data(0, 29) }), false);
  assert.equal(shouldRemindBackup({ ...never, interval: 'monthly', deviceData: data(0, 30) }), true);
  // Uma hora de backup ilegível vale como nenhum backup.
  assert.equal(shouldRemindBackup({ ...never, lastBackupAt: 'ontem', deviceData: data(0, 7) }), true);
});

test('"Depois" cala o aviso por 3 dias e ele volta sozinho', () => {
  const overdue = { now: NOW, interval: 'weekly', lastBackupAt: ago(20), deviceData: data(1, 40) };
  assert.equal(shouldRemindBackup(overdue), true);
  // Adiado agora: quieto hoje, amanhã e depois; no terceiro dia, volta.
  const snoozedUntil = ahead(SNOOZE_DAYS);
  for (const [later, expected] of [
    [0, false],
    [1, false],
    [2.9, false],
    [3, true],
    [10, true],
  ]) {
    const now = ahead(later);
    assert.equal(shouldRemindBackup({ ...overdue, now, snoozedUntil }), expected, `${later} dias depois`);
  }
  // Um adiamento que já passou, vazio ou ilegível não cala nada.
  assert.equal(shouldRemindBackup({ ...overdue, snoozedUntil: ago(1) }), true);
  assert.equal(shouldRemindBackup({ ...overdue, snoozedUntil: null }), true);
  assert.equal(shouldRemindBackup({ ...overdue, snoozedUntil: 'amanhã' }), true);
  // Um adiamento para muito além dos 3 dias (o relógio do aparelho mudou) também não.
  assert.equal(shouldRemindBackup({ ...overdue, snoozedUntil: ahead(300) }), true);
  assert.equal(shouldRemindBackup({ ...overdue, snoozedUntil: ahead(4.01) }), true);
  // A tela faz a conta com uma hora de até um minuto atrás: o adiamento feito agora vale assim mesmo.
  const tapped = new Date(Date.parse(NOW) + 50_000).toISOString();
  assert.equal(shouldRemindBackup({ ...overdue, now: NOW, snoozedUntil: ahead(SNOOZE_DAYS, tapped) }), false);
  // O adiamento não faz aparecer um aviso que não era devido.
  assert.equal(shouldRemindBackup({ ...overdue, lastBackupAt: ago(1), snoozedUntil: ago(1) }), false);
});

test('cloudCovered: com tudo salvo na nuvem, o aviso fica quieto', () => {
  const overdue = { now: NOW, interval: 'weekly', lastBackupAt: ago(20), deviceData: data(1, 40) };
  assert.equal(shouldRemindBackup({ ...overdue, cloudCovered: true }), false);
  assert.equal(shouldRemindBackup({ ...overdue, cloudCovered: false }), true);
  assert.equal(shouldRemindBackup({ ...overdue }), true); // o padrão é não estar coberto
  assert.equal(shouldRemindBackup({ ...overdue, lastBackupAt: null, cloudCovered: true }), false);
  // A nuvem cobrir tudo não muda o "Nunca" nem cria aviso onde não havia.
  assert.equal(shouldRemindBackup({ ...overdue, interval: 'never', cloudCovered: false }), false);
  assert.equal(shouldRemindBackup({ ...overdue, lastBackupAt: ago(1), cloudCovered: false }), false);
});

test('sem argumentos, a função não lembra nem lança erro', () => {
  assert.equal(shouldRemindBackup(), false);
  assert.equal(shouldRemindBackup({}), false);
});

test('o que só existe no aparelho: as horas das fotos e do registro privado, sem o conteúdo', () => {
  assert.equal(deviceDataSpan(), null);
  assert.equal(deviceDataSpan({ photoDays: [], privateRecords: {}, privatePrefs: {} }), null);
  // As preferências padrão (sem nome escolhido) não contam como dado.
  assert.equal(
    deviceDataSpan({ privatePrefs: { enabled: true, label: 'Privado', labelAt: null, iconAt: null } }),
    null,
  );

  const photoDays = [
    { date: '2026-12-01', front: { updatedAt: '2026-12-01T10:00:00.000Z' }, side: null },
    {
      date: '2026-12-10',
      front: { updatedAt: '2026-12-15T08:00:00.000Z' }, // refeita depois
      side: { savedAt: '2026-12-10T09:00:00.000Z' }, // de antes do updatedAt
    },
  ];
  assert.deepEqual(deviceDataSpan({ photoDays }), {
    first: '2026-12-01T10:00:00.000Z',
    last: '2026-12-15T08:00:00.000Z',
  });
  const privateRecords = {
    '2026-11-20': { on: true, at: '2026-11-20T22:00:00.000Z' },
    '2026-12-18': { on: false, at: '2026-12-19T07:00:00.000Z' }, // desmarcar também é uma mudança
    '2026-12-02': { on: true, at: 'sem hora' },
  };
  assert.deepEqual(deviceDataSpan({ photoDays, privateRecords }), {
    first: '2026-11-20T22:00:00.000Z',
    last: '2026-12-19T07:00:00.000Z',
  });
  assert.deepEqual(
    deviceDataSpan({ privateRecords: {}, privatePrefs: { labelAt: '2026-12-20T10:00:00.000Z', iconAt: null } }),
    { first: '2026-12-20T10:00:00.000Z', last: '2026-12-20T10:00:00.000Z' },
  );
  // O resultado só tem horas.
  assert.deepEqual(Object.keys(deviceDataSpan({ photoDays, privateRecords })), ['first', 'last']);
});

test('há algo mais novo do que o último backup?', () => {
  assert.equal(hasUnsavedDeviceData(null, null), false);
  assert.equal(hasUnsavedDeviceData(ago(3), null), false);
  assert.equal(hasUnsavedDeviceData(null, data(5)), true);
  assert.equal(hasUnsavedDeviceData(ago(3), data(5, 9)), false);
  assert.equal(hasUnsavedDeviceData(ago(3), data(1, 9)), true);
  assert.equal(hasUnsavedDeviceData(ago(3), { first: ago(9), last: ago(3) }), false);
});

test('a linha dos Ajustes: há quanto tempo foi o último backup completo', () => {
  const now = new Date(2026, 11, 22, 15, 0);
  const at = (...args) => new Date(...args).toISOString();
  assert.equal(describeLastBackup(at(2026, 11, 13, 9, 0), now), 'Último backup completo: há 9 dias');
  assert.equal(describeLastBackup(at(2026, 11, 22, 8, 0), now), 'Último backup completo: hoje');
  // Ontem às 23h é "ontem", mesmo tendo passado menos de 24 horas.
  assert.equal(describeLastBackup(at(2026, 11, 21, 23, 0), now), 'Último backup completo: ontem');
  assert.equal(describeLastBackup(at(2026, 11, 20, 23, 0), now), 'Último backup completo: há 2 dias');
  assert.equal(describeLastBackup(at(2025, 11, 22, 15, 0), now), 'Último backup completo: há 365 dias');
  // Um backup "do futuro" (relógio mudou) não vira número negativo.
  assert.equal(describeLastBackup(at(2026, 11, 25, 15, 0), now), 'Último backup completo: hoje');
  assert.equal(describeLastBackup(null, now), 'Nenhum backup completo feito neste aparelho');
  assert.equal(describeLastBackup('ontem', now), 'Nenhum backup completo feito neste aparelho');
  assert.equal(lastBackupAge(null, now), null);
  assert.equal(lastBackupAge(at(2026, 11, 13, 9, 0), now), 'há 9 dias');
});

test('o que fica guardado no aparelho: só a hora do último backup, o intervalo e o adiamento', () => {
  assert.deepEqual(DEFAULT_BACKUP_REMINDER, { lastBackupAt: null, interval: 'weekly', snoozedUntil: null });
  assert.deepEqual(normalizeBackupReminder(null), DEFAULT_BACKUP_REMINDER);
  assert.deepEqual(normalizeBackupReminder([]), DEFAULT_BACKUP_REMINDER);
  assert.deepEqual(
    normalizeBackupReminder({
      lastBackupAt: '2026-12-13T07:00:00-03:00',
      interval: 'monthly',
      snoozedUntil: 'amanhã',
      fotos: ['2026-12-01'],
      outro: { campo: true },
    }),
    { lastBackupAt: '2026-12-13T10:00:00.000Z', interval: 'monthly', snoozedUntil: null },
  );
  assert.equal(normalizeBackupReminder({ interval: 'daily' }).interval, 'weekly');
});

test('o lembrete do aparelho: registra o backup, adia por 3 dias e guarda o intervalo', () => {
  const storage = memoryStorage();
  let clock = NOW;
  const reminder = createBackupReminder({ storage, events: null, now: () => clock });
  assert.deepEqual(reminder.get(), DEFAULT_BACKUP_REMINDER);
  assert.equal(storage.map.size, 0); // ler não grava nada

  let notified = 0;
  const unsubscribe = reminder.subscribe(() => (notified += 1));
  reminder.setInterval('biweekly');
  assert.equal(reminder.get().interval, 'biweekly');
  assert.equal(notified, 1);
  reminder.setInterval('de vez em quando');
  assert.equal(reminder.get().interval, 'weekly');

  // "Depois": 3 dias a partir de agora.
  reminder.snooze();
  assert.equal(reminder.get().snoozedUntil, '2026-12-25T12:00:00.000Z');
  const overdue = { deviceData: data(1, 40) };
  assert.equal(shouldRemindBackup({ ...reminder.get(), ...overdue, now: clock }), false);
  assert.equal(shouldRemindBackup({ ...reminder.get(), ...overdue, now: ahead(3) }), true);

  // Um backup feito: a hora fica guardada e o adiamento some.
  clock = ahead(1);
  reminder.recordBackup('2026-12-23T11:59:30.000Z');
  assert.deepEqual(reminder.get(), {
    lastBackupAt: '2026-12-23T11:59:30.000Z',
    interval: 'weekly',
    snoozedUntil: null,
  });
  assert.equal(shouldRemindBackup({ ...reminder.get(), ...overdue, now: clock }), false);
  // Sem a hora (ou com uma hora ilegível), vale a de agora.
  reminder.recordBackup();
  assert.equal(reminder.get().lastBackupAt, clock);
  reminder.recordBackup('ontem');
  assert.equal(reminder.get().lastBackupAt, clock);

  // No armazenamento, uma chave só, e nada além desses três campos.
  assert.deepEqual([...storage.map.keys()], [BACKUP_REMINDER_KEY]);
  assert.deepEqual(Object.keys(JSON.parse(storage.map.get(BACKUP_REMINDER_KEY))), [
    'lastBackupAt',
    'interval',
    'snoozedUntil',
  ]);

  // Outro "app aberto" sobre o mesmo armazenamento lê o mesmo estado.
  const again = createBackupReminder({ storage, events: null, now: () => clock });
  assert.deepEqual(again.get(), reminder.get());
  unsubscribe();
});

test('restaurar um backup completo num aparelho vazio conta como o último backup', () => {
  const storage = memoryStorage();
  const reminder = createBackupReminder({ storage, events: null, now: () => NOW });
  reminder.recordRestore(ago(5));
  assert.equal(reminder.get().lastBackupAt, ago(5));
  // Um arquivo mais antigo do que o backup já registrado não volta a data para trás.
  reminder.recordRestore(ago(30));
  assert.equal(reminder.get().lastBackupAt, ago(5));
  reminder.recordRestore(ago(2));
  assert.equal(reminder.get().lastBackupAt, ago(2));
  // Hora ausente, ilegível ou no futuro (arquivo adulterado): ignorada.
  for (const bad of [null, undefined, 'ontem', ahead(30)]) reminder.recordRestore(bad);
  assert.equal(reminder.get().lastBackupAt, ago(2));
  // O adiamento e o intervalo não mudam.
  reminder.setInterval('monthly');
  reminder.snooze();
  reminder.recordRestore(ago(1));
  assert.deepEqual(reminder.get(), { lastBackupAt: ago(1), interval: 'monthly', snoozedUntil: ahead(3) });
});

test('armazenamento com lixo ou bloqueado: o lembrete segue com o padrão', () => {
  const junk = createBackupReminder({
    storage: memoryStorage({ [BACKUP_REMINDER_KEY]: '{ quebrado' }),
    events: null,
  });
  assert.deepEqual(junk.get(), DEFAULT_BACKUP_REMINDER);
  const blocked = createBackupReminder({
    storage: {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => {
        throw new Error('bloqueado');
      },
      removeItem: () => {},
    },
    events: null,
    now: () => NOW,
  });
  assert.deepEqual(blocked.get(), DEFAULT_BACKUP_REMINDER);
  blocked.recordBackup(NOW);
  assert.equal(blocked.get().lastBackupAt, NOW); // vale em memória até o app fechar
});
