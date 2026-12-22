import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackup, parseBackup } from './backup.js';
import {
  PRIVATE_BACKUP_SECTION,
  buildPrivateSection,
  exportPrivateSection,
  importPrivateSection,
  parsePrivateSection,
  planPrivateImport,
} from './private-backup.js';
import { LEGACY_AT, cleanRecords, createPrivateLog } from './private-log.js';
import { DEFAULT_PRIVATE_PREFS, createPrivatePrefs } from './private-prefs.js';

// O registro privado no arquivo de backup: seção própria ("privateLog") com um registro por data
// (marcado ou desmarcado, com a hora da mudança), o nome e o ícone (com a hora da escolha). Só
// existe quando há o que guardar; os backups antigos simplesmente não têm.

const entry = (date) => ({ id: date, date, diet: true, updatedAt: `${date}T22:00:00.000Z` });
const EXPORTED = new Date('2026-12-22T10:00:00.000Z');
const TODAY = '2026-12-22';
const T1 = '2026-12-22T12:00:00.000Z';
const T2 = '2026-12-22T12:01:00.000Z';
const T3 = '2026-12-22T12:02:00.000Z';
const on = (at) => ({ on: true, at });
const off = (at) => ({ on: false, at });
const NOTHING = { records: {}, label: null, icon: null };

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

// Relógio falso: cada chamada avança um minuto.
function fakeClock(start = T1) {
  let time = Date.parse(start);
  return () => {
    const stamp = new Date(time).toISOString();
    time += 60_000;
    return stamp;
  };
}

// Um aparelho: registro e preferências sobre o mesmo armazenamento.
function device(start) {
  const storage = memoryStorage();
  const now = fakeClock(start);
  return {
    log: createPrivateLog({ storage, events: null, now }),
    prefs: createPrivatePrefs({ storage, events: null, now }),
  };
}

const NAMED = { ...DEFAULT_PRIVATE_PREFS, label: 'Violão', icon: 'heart', named: true, labelAt: T1, iconAt: T2 };
const RECORDS = cleanRecords({ '2026-03-08': on(T1), '2026-12-20': off(T2) });

test('a seção do backup se chama privateLog', () => {
  assert.equal(PRIVATE_BACKUP_SECTION, 'privateLog');
});

test('a seção leva um registro por data e, quando escolhidos, o nome e o ícone, cada um com a sua hora', () => {
  assert.deepEqual(buildPrivateSection(RECORDS, NAMED), {
    days: { '2026-03-08': on(T1), '2026-12-20': off(T2) }, // os dias desmarcados vão junto
    label: { value: 'Violão', at: T1 },
    icon: { value: 'heart', at: T2 },
  });
  // Sem nome escolhido, só os dias.
  assert.deepEqual(buildPrivateSection(RECORDS, DEFAULT_PRIVATE_PREFS), { days: { ...RECORDS } });
  // Com nome e sem dias, o nome ainda vale a pena guardar.
  assert.deepEqual(buildPrivateSection({}, { ...NAMED, iconAt: null, icon: 'star' }), {
    days: {},
    label: { value: 'Violão', at: T1 },
  });
  // Nada marcado e nada escolhido: sem seção. "Agora não" também não é uma escolha.
  assert.equal(buildPrivateSection({}, DEFAULT_PRIVATE_PREFS), null);
  assert.equal(buildPrivateSection({}, { ...DEFAULT_PRIVATE_PREFS, named: true }), null);
  // As preferências de exibição (ligado, ocultar números) não vão para o arquivo.
  const section = buildPrivateSection(RECORDS, { ...NAMED, enabled: false, hideNumbers: true });
  assert.deepEqual(Object.keys(section), ['days', 'label', 'icon']);
});

test('o backup leva o registro privado numa seção própria', () => {
  const section = buildPrivateSection(RECORDS, NAMED);
  const backup = createBackup([entry('2026-12-20')], {}, EXPORTED, {}, section);
  assert.deepEqual(backup.privateLog, section);
  // Fora da seção, nada muda: os registros não ganham campo nenhum.
  assert.deepEqual(backup.entries, [entry('2026-12-20')]);
  assert.deepEqual(Object.keys(backup), ['app', 'version', 'exportedAt', 'entries', 'settings', 'privateLog']);
  assert.equal(backup.version, 1); // o formato continua o mesmo: versões antigas do app abrem o arquivo
});

test('sem nada para guardar, o backup não tem a seção', () => {
  for (const empty of [null, undefined]) {
    assert.equal('privateLog' in createBackup([], {}, EXPORTED, {}, empty), false);
  }
  // Fora do navegador não há registro neste aparelho: o padrão também não cria a seção.
  assert.equal(exportPrivateSection(), null);
  assert.equal('privateLog' in createBackup([], {}, EXPORTED), false);
});

test('ida e volta: exportar, gravar em JSON, ler e juntar em outro aparelho', () => {
  const phone = device();
  for (const date of ['2024-02-29', '2025-12-31', '2026-01-01', '2026-12-20']) phone.log.set(date, true, TODAY);
  phone.log.set('2025-12-31', false, TODAY);
  phone.prefs.rename('Violão', 'flame');
  const section = exportPrivateSection(phone.log, phone.prefs);
  const text = JSON.stringify(createBackup([entry('2026-12-20')], {}, EXPORTED, {}, section), null, 2);

  const result = parseBackup(text);
  assert.equal(result.ok, true);
  assert.deepEqual(result.backup.privateLog.records, phone.log.records());
  assert.deepEqual(result.backup.privateLog.label, { value: 'Violão', at: phone.prefs.get().labelAt });
  assert.deepEqual(result.backup.privateLog.icon, { value: 'flame', at: phone.prefs.get().iconAt });
  assert.equal(result.backup.entries.length, 1);

  // Aparelho novo, com um dia já marcado e ainda sem nome: os dias entram e o nome é adotado.
  const tablet = device('2026-12-22T15:00:00.000Z');
  tablet.log.set('2026-07-04', true, TODAY);
  assert.deepEqual(planPrivateImport(result.backup.privateLog, tablet.log.records(), tablet.prefs.get()), {
    added: ['2024-02-29', '2026-01-01', '2026-12-20'],
    removed: [],
    label: true,
    icon: true,
  });
  assert.deepEqual(importPrivateSection(result.backup.privateLog, tablet.log, tablet.prefs), {
    added: 3,
    removed: 0,
    renamed: true,
  });
  assert.deepEqual(tablet.log.list(), ['2024-02-29', '2026-01-01', '2026-07-04', '2026-12-20']);
  assert.deepEqual(
    [tablet.prefs.get().label, tablet.prefs.get().icon, tablet.prefs.get().named],
    ['Violão', 'flame', true],
  );
  // As horas das escolhas são as do aparelho de origem.
  assert.equal(tablet.prefs.get().labelAt, phone.prefs.get().labelAt);

  // Importar de novo não duplica, não apaga e não mexe no nome.
  assert.deepEqual(importPrivateSection(result.backup.privateLog, tablet.log, tablet.prefs), {
    added: 0,
    removed: 0,
    renamed: false,
  });
  assert.equal(tablet.log.list().length, 4);
  assert.deepEqual(planPrivateImport(result.backup.privateLog, tablet.log.records(), tablet.prefs.get()), {
    added: [],
    removed: [],
    label: false,
    icon: false,
  });
});

test('ao importar, vale o mais novo: uma desmarcação posterior desmarca aqui, uma anterior não', () => {
  const phone = device();
  phone.log.set('2026-12-01', true, TODAY); // T1
  phone.log.set('2026-12-02', true, TODAY); // T2
  const section = parsePrivateSection({
    days: { '2026-12-01': off(T3), '2026-12-02': off(T1), '2026-11-30': on(T1), '2026-11-29': off(T1) },
  });
  assert.deepEqual(planPrivateImport(section, phone.log.records(), phone.prefs.get()), {
    added: ['2026-11-30'],
    removed: ['2026-12-01'],
    label: false,
    icon: false,
  });
  assert.deepEqual(importPrivateSection(section, phone.log, phone.prefs), { added: 1, removed: 1, renamed: false });
  assert.deepEqual(phone.log.list(), ['2026-11-30', '2026-12-02']);
  // Nenhum registro é apagado: os desmarcados ficam guardados.
  assert.deepEqual(Object.keys(phone.log.records()), ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
});

test('nome e ícone: quando dois aparelhos diferem, vale a escolha mais nova de cada um', () => {
  // O aparelho escolheu depois do arquivo: fica com o que tem.
  const later = device('2026-12-22T18:00:00.000Z');
  later.prefs.rename('Canto', 'sparkles');
  later.log.set('2026-12-01', true, TODAY);
  const section = parsePrivateSection({
    days: { '2026-11-30': on(T1) },
    label: { value: 'Violão', at: T1 },
    icon: { value: 'heart', at: T1 },
  });
  assert.deepEqual(planPrivateImport(section, later.log.records(), later.prefs.get()), {
    added: ['2026-11-30'],
    removed: [],
    label: false,
    icon: false,
  });
  assert.deepEqual(importPrivateSection(section, later.log, later.prefs), { added: 1, removed: 0, renamed: false });
  assert.deepEqual([later.prefs.get().label, later.prefs.get().icon], ['Canto', 'sparkles']);

  // O aparelho escolheu antes: adota o nome e o ícone do arquivo, com a hora deles.
  const earlier = device('2026-12-01T08:00:00.000Z');
  earlier.prefs.rename('Canto', 'sparkles');
  assert.deepEqual(importPrivateSection(section, earlier.log, earlier.prefs), { added: 1, removed: 0, renamed: true });
  assert.deepEqual([earlier.prefs.get().label, earlier.prefs.get().icon], ['Violão', 'heart']);
  assert.deepEqual([earlier.prefs.get().labelAt, earlier.prefs.get().iconAt], [T1, T1]);

  // Cada um por si: o nome do arquivo é mais novo, o ícone daqui é mais novo.
  const mixed = device('2026-12-01T08:00:00.000Z');
  mixed.prefs.rename('Canto');
  mixed.prefs.set({ icon: 'lock', iconAt: T3 });
  importPrivateSection(section, mixed.log, mixed.prefs);
  assert.deepEqual([mixed.prefs.get().label, mixed.prefs.get().icon], ['Violão', 'lock']);
});

test('backup sem nome não muda o nome nem marca a pergunta como respondida', () => {
  const phone = device();
  const section = parsePrivateSection({ days: { '2026-11-30': on(T1) } });
  assert.deepEqual(importPrivateSection(section, phone.log, phone.prefs), { added: 1, removed: 0, renamed: false });
  assert.deepEqual(phone.prefs.get(), DEFAULT_PRIVATE_PREFS);
  // Com nome e ícone desconhecido: o nome entra e o ícone fica no padrão.
  const other = device();
  importPrivateSection(
    parsePrivateSection({ days: {}, label: { value: 'Piano', at: T1 }, icon: { value: 'dragão', at: T1 } }),
    other.log,
    other.prefs,
  );
  assert.deepEqual([other.prefs.get().label, other.prefs.get().icon, other.prefs.get().named], ['Piano', 'star', true]);
  assert.equal(other.prefs.get().iconAt, null);
});

test('formato antigo da seção: lista de datas e nome como texto entram com a hora antiga e fixa', () => {
  const old = parsePrivateSection({
    days: ['2026-12-20', '2026-03-08', '2026-02-30', 'x'],
    label: ' Violão ',
    icon: 'heart',
  });
  assert.deepEqual(old, {
    records: { '2026-03-08': on(LEGACY_AT), '2026-12-20': on(LEGACY_AT) },
    label: { value: 'Violão', at: LEGACY_AT },
    icon: { value: 'heart', at: LEGACY_AT },
  });
  // Num aparelho sem nome, tudo entra.
  const fresh = device();
  assert.deepEqual(importPrivateSection(old, fresh.log, fresh.prefs), { added: 2, removed: 0, renamed: true });
  assert.deepEqual(fresh.log.list(), ['2026-03-08', '2026-12-20']);
  assert.equal(fresh.prefs.get().label, 'Violão');
  // Num aparelho que já mexeu nesses dias e escolheu um nome, o que é daqui é mais novo e fica.
  const used = device();
  used.log.set('2026-03-08', true, TODAY);
  used.log.set('2026-03-08', false, TODAY);
  used.prefs.rename('Canto', 'lock');
  assert.deepEqual(importPrivateSection(old, used.log, used.prefs), { added: 1, removed: 0, renamed: false });
  assert.deepEqual(used.log.list(), ['2026-12-20']);
  assert.deepEqual([used.prefs.get().label, used.prefs.get().icon], ['Canto', 'lock']);
});

test('backups antigos, sem a seção, continuam sendo importados', () => {
  const old = JSON.stringify({
    app: 'diet-tracker',
    version: 1,
    exportedAt: '2026-01-01T00:00:00.000Z',
    entries: [entry('2025-12-31')],
  });
  const result = parseBackup(old);
  assert.equal(result.ok, true);
  assert.deepEqual(result.backup.privateLog, NOTHING);
  assert.equal(result.backup.entries.length, 1);

  // Com passos e ajustes, como os backups de antes do registro privado.
  const withSteps = JSON.stringify({
    app: 'diet-tracker',
    version: 1,
    entries: [],
    settings: { cheatLimitPerWeek: 3 },
    steps: { '2026-01-01': { count: 8000, source: 'health-connect', updatedAt: '2026-01-01T23:00:00.000Z' } },
  });
  const second = parseBackup(withSteps);
  assert.equal(second.ok, true);
  assert.deepEqual(second.backup.privateLog.records, {});
  assert.equal(Object.keys(second.backup.steps).length, 1);

  // Importar um backup antigo não muda nada no registro deste aparelho.
  const phone = device();
  phone.log.set('2026-12-01', true, TODAY);
  assert.deepEqual(importPrivateSection(result.backup.privateLog, phone.log, phone.prefs), {
    added: 0,
    removed: 0,
    renamed: false,
  });
  assert.deepEqual(phone.log.list(), ['2026-12-01']);
  assert.deepEqual(planPrivateImport(result.backup.privateLog, phone.log.records(), phone.prefs.get()), {
    added: [],
    removed: [],
    label: false,
    icon: false,
  });
});

test('seção: ausente, válida e com lixo dentro', () => {
  assert.deepEqual(parsePrivateSection(undefined), NOTHING);
  assert.deepEqual(parsePrivateSection(null), NOTHING);
  assert.deepEqual(parsePrivateSection({}), NOTHING);
  assert.deepEqual(parsePrivateSection({ days: null }), NOTHING);
  // Registros malformados e datas que não existem são ignorados; a ordem é corrigida.
  assert.deepEqual(
    parsePrivateSection({
      days: {
        '2026-03-08': on(T1),
        '2026-02-30': on(T1),
        x: on(T1),
        '2026-01-02': off(T2),
        '2026-01-03': true,
        '2026-01-04': { on: true },
        '2026-01-05': { on: 1, at: T1 },
      },
    }).records,
    { '2026-01-02': off(T2), '2026-03-08': on(T1) },
  );
  // Nome aparado e limitado a 20 caracteres; nome ou ícone que não servem viram null.
  assert.deepEqual(parsePrivateSection({ label: { value: '  Violão  ', at: T1 }, icon: { value: 'lock', at: T2 } }), {
    records: {},
    label: { value: 'Violão', at: T1 },
    icon: { value: 'lock', at: T2 },
  });
  assert.equal(parsePrivateSection({ label: { value: 'z'.repeat(80), at: T1 } }).label.value, 'z'.repeat(20));
  assert.deepEqual(parsePrivateSection({ days: {}, label: 42, icon: { name: 'heart' } }), NOTHING);
  assert.deepEqual(
    parsePrivateSection({ label: { value: '   ', at: T1 }, icon: { value: 'dragão', at: T1 } }),
    NOTHING,
  );
  assert.equal(parsePrivateSection({ label: '   ' }).label, null);
  // Uma escolha sem hora válida entra como antiga: só vale num aparelho que ainda não escolheu.
  assert.deepEqual(parsePrivateSection({ label: { value: 'Piano', at: 'ontem' } }).label, {
    value: 'Piano',
    at: LEGACY_AT,
  });
});

test('seção malformada recusa o arquivo', () => {
  const file = (privateLog) => JSON.stringify({ app: 'diet-tracker', version: 1, entries: [], privateLog });
  assert.deepEqual(parseBackup(file({})).backup.privateLog.records, {});
  assert.deepEqual(parseBackup(file(null)).backup.privateLog.records, {});
  for (const bad of ['2026-01-01', ['2026-01-01'], 3, true, { days: 'sim' }, { days: 7 }, { days: true }]) {
    assert.match(parsePrivateSection(bad).error, /seção privada/);
    const result = parseBackup(file(bad));
    assert.equal(result.ok, false);
    assert.equal(result.error, 'A seção privada do backup não está no formato esperado.');
  }
});
