import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';

// O registro privado fica neste aparelho. Além dos arquivos de backup, a única saída é o backup no
// Google Drive da própria pessoa, que ela liga em Ajustes: uma camada à parte (lib/drive-sync.js
// e src/drive.js), conferida em drive-privacy.test.js. Estes testes provam que:
// 1. o resumo compartilhado (imagem, texto, PDF) e o CSV não leem o registro
//    nem deixam passar um campo privado que aparecesse num registro;
// 2. nenhum módulo que fala com a rede ou monta o que é compartilhado importa o registro,
//    nem direta nem indiretamente;
// 3. as chaves do localStorage só são citadas pelos módulos do próprio registro.

const SRC = resolve(new URL('..', import.meta.url).pathname);
const PRIVATE_KEYS = ['diet-private-log', 'diet-private-prefs'];
// Nome dado ao registro neste teste: uma palavra que não aparece em nenhum outro lugar do app.
const LABEL = 'Zarabatana';
// O que denunciaria o registro num texto compartilhado: o nome escolhido ou a palavra "privado".
const LEAK = /zarabatana|privad|private/i;

// localStorage falso, com o registro privado preenchido, instalado ANTES de carregar o app.
const AT = '2026-12-20T21:00:00.000Z';
const DAYS = {
  '2026-12-01': { on: true, at: AT },
  '2026-12-05': { on: true, at: AT },
  '2026-12-10': { on: false, at: AT }, // um dia desmarcado: também não pode aparecer em lugar nenhum
  '2026-12-12': { on: true, at: AT },
  '2026-12-19': { on: true, at: AT },
};
const reads = [];
const data = new Map([
  ['diet-private-log', JSON.stringify({ v: 2, days: DAYS })],
  [
    'diet-private-prefs',
    JSON.stringify({
      enabled: true,
      hideNumbers: false,
      label: LABEL,
      icon: 'flame',
      named: true,
      labelAt: AT,
      iconAt: AT,
    }),
  ],
]);
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem(key) {
      reads.push(key);
      return data.has(key) ? data.get(key) : null;
    },
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  },
});

const { privateLog } = await import('./private-log.js');
const { privatePrefs } = await import('./private-prefs.js');
const { buildNutritionReport } = await import('./nutrition-report.js');
const { buildNutritionPages } = await import('./pdf/nutrition-pages.js');
const { buildDayRows, buildReportSummary, formatSummaryText, summaryAltText, summaryFileName, summaryParts } =
  await import('./report-summary.js');
const { buildDoctorSummary, formatDoctorSummary } = await import('./doctor-summary.js');
const { cardTiles } = await import('./share-card.js');
const { entriesToCSV } = await import('./csv.js');
const { createBackup } = await import('./backup.js');

const TODAY = '2026-12-22';
const entry = (date, fields = {}) => ({
  id: date,
  date,
  diet: true,
  exercise: 'Caminhada',
  exerciseMinutes: 30,
  sleepCategory: '6-8h',
  sleepOk: true,
  cheatMeal: false,
  cheatMealDesc: null,
  studied: true,
  studyHours: '2-4h',
  weight: 82.4,
  note: 'Dia tranquilo',
  updatedAt: `${date}T22:00:00.000Z`,
  ...fields,
});
// Registros dos mesmos dias marcados no registro privado, e alguns outros.
const ENTRIES = ['2026-12-01', '2026-12-05', '2026-12-10', '2026-12-12', '2026-12-19', '2026-12-21'].map((d) =>
  entry(d),
);
const STEPS = { '2026-12-19': { count: 9100, source: 'health-connect', updatedAt: '2026-12-19T23:00:00.000Z' } };
const SETTINGS = { cheatLimitPerWeek: 2, stepGoal: 8000 };

const sharedTexts = (entries) => {
  const summary = buildReportSummary({ entries, steps: STEPS, settings: SETTINGS, range: 30, today: TODAY });
  const rows = buildDayRows(entries, STEPS, summary.period);
  const report = buildNutritionReport({ entries, steps: STEPS, settings: SETTINGS, range: 30, today: TODAY });
  return {
    summary: JSON.stringify(summary),
    text: formatSummaryText(summary),
    alt: summaryAltText(summary),
    parts: JSON.stringify(summaryParts(summary)),
    tiles: JSON.stringify(cardTiles(summary)),
    fileName: summaryFileName(summary),
    dayRows: JSON.stringify(rows),
    pdfData: JSON.stringify(report),
    pdf: buildNutritionPages(report)
      .flatMap((page) => page.ops.map((op) => op.text ?? ''))
      .join('\n'),
    doctor: formatDoctorSummary(buildDoctorSummary({ entries, steps: STEPS, today: TODAY, months: 12 })),
    csv: entriesToCSV(entries, STEPS),
  };
};

test('o registro privado deste aparelho existe e tem dias marcados (controle do teste)', () => {
  assert.deepEqual(privateLog.list(), ['2026-12-01', '2026-12-05', '2026-12-12', '2026-12-19']);
  assert.equal(privatePrefs.get().label, LABEL);
  assert.ok(reads.includes('diet-private-log'));
  assert.ok(reads.includes('diet-private-prefs'));
});

test('o resumo compartilhado e o CSV não leem o registro privado', () => {
  reads.length = 0;
  const texts = sharedTexts(ENTRIES);
  assert.deepEqual(
    reads.filter((key) => PRIVATE_KEYS.includes(key)),
    [],
    'o resumo ou o CSV leram o registro privado do localStorage',
  );
  for (const [name, text] of Object.entries(texts)) {
    assert.doesNotMatch(text, LEAK, `${name} cita o registro privado`);
  }
  // O texto do WhatsApp continua completo, com os números de sempre.
  assert.match(texts.text, /Dieta: 100% \(6 de 6 dias\)/);
  assert.equal(texts.csv.split('\n').length, ENTRIES.length + 1);
});

test('o resumo e o CSV são iguais com e sem dias marcados, com qualquer nome', () => {
  const before = sharedTexts(ENTRIES);
  privateLog.set('2026-12-21', true, TODAY);
  privateLog.set('2026-12-10', true, TODAY);
  assert.equal(privateLog.list().length, 6);
  assert.deepEqual(sharedTexts(ENTRIES), before);
  privatePrefs.rename('Outro nome', 'heart');
  assert.deepEqual(sharedTexts(ENTRIES), before);
  privateLog.set('2026-12-21', false, TODAY);
  privateLog.set('2026-12-10', false, TODAY);
  privatePrefs.rename(LABEL, 'flame');
  assert.deepEqual(sharedTexts(ENTRIES), before);
});

test('um campo privado que aparecesse num registro não passa para o resumo nem para o CSV', () => {
  const clean = sharedTexts(ENTRIES);
  const tainted = ENTRIES.map((e) => ({
    ...e,
    private: true,
    privateLog: { days: [e.date], label: LABEL },
    privateLabel: LABEL,
    marked: LABEL,
  }));
  const texts = sharedTexts(tainted);
  for (const [name, text] of Object.entries(texts)) {
    assert.doesNotMatch(text, LEAK, `${name} deixou passar um campo privado`);
  }
  assert.deepEqual(texts, clean);
  // As colunas do CSV são fixas.
  assert.equal(
    texts.csv.split('\n')[0],
    '"Data","Dieta","Exercício","Minutos","Sono","Estudou","Horas Estudo","Cheat Meal","Descrição","Peso (kg)","Anotação","Passos"',
  );
});

test('só o arquivo de backup leva o registro privado', () => {
  const backup = createBackup(ENTRIES, SETTINGS, new Date('2026-12-22T10:00:00.000Z'), STEPS);
  // Um registro por data (marcado ou desmarcado, com a hora), o nome e o ícone.
  const marked = Object.keys(backup.privateLog.days).filter((date) => backup.privateLog.days[date].on);
  assert.deepEqual(marked, ['2026-12-01', '2026-12-05', '2026-12-12', '2026-12-19']);
  assert.deepEqual(backup.privateLog.days['2026-12-01'], DAYS['2026-12-01']);
  assert.equal(backup.privateLog.days['2026-12-10'].on, false);
  assert.equal(backup.privateLog.label.value, LABEL);
  assert.equal(backup.privateLog.icon.value, 'flame');
  assert.deepEqual(Object.keys(backup.privateLog), ['days', 'label', 'icon']);
  // Dentro do backup, os registros (que são os mesmos da nuvem) não mudam.
  assert.deepEqual(backup.entries, ENTRIES);
  assert.doesNotMatch(JSON.stringify(backup.entries), LEAK);
  assert.doesNotMatch(JSON.stringify(backup.settings), LEAK);
});

// ---- Quem importa quem ----

const sourceFiles = readdirSync(SRC, { recursive: true })
  .filter((file) => /\.jsx?$/.test(file) && !file.endsWith('.test.js'))
  .map((file) => file.split('\\').join('/'));

const importsOf = (file) => {
  const source = readFileSync(join(SRC, file), 'utf8');
  const found = [];
  for (const [, specifier] of source.matchAll(
    /(?:\bfrom\s+|\bimport\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]+)['"]/gm,
  )) {
    const target = resolve(SRC, dirname(file), specifier);
    if (existsSync(target)) found.push(relative(SRC, target).split('\\').join('/'));
  }
  return found;
};

// Tudo o que o arquivo carrega, direta ou indiretamente.
function closure(file, seen = new Set()) {
  for (const dependency of importsOf(file)) {
    if (seen.has(dependency)) continue;
    seen.add(dependency);
    closure(dependency, seen);
  }
  return seen;
}

const isPrivateModule = (file) =>
  /(^|\/)(private-[^/]+|use-private-log|device-store)\.jsx?$/.test(file) || /(^|\/)Private[^/]*\.jsx$/.test(file);

// A camada do backup no Drive: o cliente, a autorização, a sincronização (com as regras de
// mesclagem) e a instância do app. lib/drive-prefs.js e lib/drive-status.js ficam de fora: só
// guardam se o backup está ligado e montam os textos da tela.
const isDriveLayer = (file) => /^(lib\/drive-(api|auth|sync|merge)\.js|drive\.js)$/.test(file);

// Falam com a rede (Firebase, app Android, compartilhamento do sistema) ou montam o que é compartilhado.
const OUTBOUND = [
  'lib/http.js',
  'lib/storage.js',
  'lib/settings.js',
  'lib/steps.js',
  'lib/entries.js',
  'lib/stats.js',
  'lib/insights.js',
  'lib/report-summary.js',
  'lib/doctor-summary.js',
  'lib/history-view.js',
  'lib/long-term.js',
  'lib/retrospective.js',
  'lib/share-card.js',
  'lib/share.js',
  'lib/share-platform.js',
  'lib/csv.js',
  'native/index.js',
  'native/plan.js',
  'components/ShareReport.jsx',
  'components/report/NutritionPdf.jsx',
  'components/report/PdfPage.jsx',
  'lib/nutrition-report.js',
  'lib/note-themes.js',
  'lib/pdf/nutrition-pages.js',
  'lib/pdf/writer.js',
  'components/DoctorSummaryCard.jsx',
  'components/LongHistoryCard.jsx',
  'components/steps-context.js',
  'components/settings-context.js',
];

// Os arquivos de backup levam o registro privado: o backup em JSON e o backup completo (.zip), que
// embrulha o JSON com as fotos. Com eles, as telas e os hooks que exportam, importam e lembram do
// backup (o lembrete lê as horas do registro para saber se há algo novo).
const BACKUP_MODULES = [
  'lib/backup.js',
  'lib/full-backup.js',
  'lib/backup-reminder.js',
  'components/backup-export.js',
  'components/data-export.js',
  'components/use-backup.js',
  'components/use-backup-reminder.js',
  'components/BackupSection.jsx',
  'components/BackupReminder.jsx',
];

test('os módulos de rede e de compartilhamento não carregam o registro privado nem os backups', () => {
  assert.ok(sourceFiles.includes('lib/private-log.js'));
  for (const file of BACKUP_MODULES) {
    assert.ok(sourceFiles.includes(file), `${file} não existe mais: atualize a lista deste teste`);
  }
  for (const file of OUTBOUND) {
    assert.ok(sourceFiles.includes(file), `${file} não existe mais: atualize a lista deste teste`);
    const loaded = [...closure(file)];
    // Nem a camada do backup no Drive, que lê o registro para enviá-lo ao Drive da pessoa.
    const leaks = loaded.filter(
      (dependency) => isPrivateModule(dependency) || BACKUP_MODULES.includes(dependency) || isDriveLayer(dependency),
    );
    assert.deepEqual(leaks, [], `${file} carrega ${leaks.join(', ')}`);
  }
});

test('os módulos do backup que leem o registro privado não fazem requisições', () => {
  for (const file of BACKUP_MODULES) {
    const source = readFileSync(join(SRC, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|firebase/i, file);
    // Nem importam diretamente a camada de rede ou a de compartilhamento.
    assert.doesNotMatch(
      source,
      /(?:from\s+|import\s*\(\s*|import\s+)['"][^'"]*\/(http|database|auth|storage|config|app-update|share|share-platform|share-card|report-summary)\.js['"]/,
      file,
    );
  }
  // Controle: o grafo enxerga o caminho do backup completo e do lembrete até o registro.
  assert.ok(closure('lib/full-backup.js').has('lib/private-log.js'));
  assert.ok(closure('components/use-backup-reminder.js').has('lib/private-log.js'));
  assert.ok(closure('components/BackupReminder.jsx').has('lib/full-backup.js'));
});

test('o lembrete de backup guarda só horas: nada do registro privado vai para a chave dele', async () => {
  const { BACKUP_REMINDER_KEY, backupReminder, deviceDataSpan, shouldRemindBackup } =
    await import('./backup-reminder.js');
  // O que o lembrete lê do registro: a hora da mudança mais antiga e a da mais recente.
  const span = deviceDataSpan({ privateRecords: privateLog.records(), privatePrefs: privatePrefs.get() });
  assert.deepEqual(Object.keys(span), ['first', 'last']);
  assert.equal(shouldRemindBackup({ now: '2027-01-15T12:00:00.000Z', deviceData: span }), true);
  // Tudo o que o lembrete grava: o backup feito, o intervalo e o adiamento.
  backupReminder.setInterval('monthly');
  backupReminder.snooze();
  backupReminder.recordBackup('2027-01-15T12:00:00.000Z');
  const stored = data.get(BACKUP_REMINDER_KEY);
  assert.deepEqual(Object.keys(JSON.parse(stored)), ['lastBackupAt', 'interval', 'snoozedUntil']);
  assert.doesNotMatch(stored, LEAK);
  for (const date of Object.keys(DAYS)) assert.ok(!stored.includes(date), `a chave do lembrete cita ${date}`);
  assert.ok(!stored.includes(AT));
});

test('o grafo de importações enxerga os módulos do registro (controle do teste)', () => {
  // A camada do Drive lê o registro (é o trabalho dela) e seria apanhada pelas travas acima se um
  // módulo de rede ou uma tela do registro passasse a carregá-la.
  assert.ok(closure('drive.js').has('lib/private-log.js'));
  assert.ok(closure('components/DriveBackupSection.jsx').has('lib/drive-api.js'));
  assert.ok([...closure('components/DriveBackupSection.jsx')].some(isDriveLayer));
  assert.ok(isDriveLayer('lib/drive-sync.js') && isDriveLayer('drive.js') && !isDriveLayer('lib/drive-prefs.js'));
  assert.ok(closure('lib/backup.js').has('lib/private-log.js'));
  assert.ok(closure('lib/private-log.js').has('lib/device-store.js'));
  assert.ok(closure('components/ReportView.jsx').has('lib/private-log.js'));
  assert.ok(closure('components/ShareReport.jsx').has('lib/report-summary.js'));
});

test('os módulos do registro privado não fazem requisições', () => {
  const privateFiles = sourceFiles.filter(isPrivateModule);
  assert.ok(privateFiles.length >= 5, privateFiles.join(', '));
  for (const file of privateFiles) {
    const source = readFileSync(join(SRC, file), 'utf8');
    assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|firebase/i, file);
    // E não carregam nada que faça: nem a camada de rede, nem a ponte com o app Android.
    const loaded = [...closure(file)];
    // Nem o cliente do Drive: as telas do registro só sabem se o backup está ligado (DrivePlace).
    const network = loaded.filter(
      (d) =>
        ['lib/http.js', 'lib/storage.js', 'lib/settings.js', 'lib/steps.js', 'config.js'].includes(d) ||
        isDriveLayer(d),
    );
    assert.deepEqual(network, [], `${file} carrega ${network.join(', ')}`);
    // native/plan.js fica de fora: só valida dados (funções puras, sem Capacitor), e a tela de
    // Ajustes usa dele o formato de horário.
    assert.deepEqual(
      loaded.filter((d) => d.startsWith('native/') && d !== 'native/plan.js'),
      [],
      file,
    );
  }
});

test('as chaves do localStorage do registro só aparecem nos módulos dele', () => {
  const allowed = new Set(['lib/private-log.js', 'lib/private-prefs.js']);
  for (const file of sourceFiles) {
    if (allowed.has(file)) continue;
    const source = readFileSync(join(SRC, file), 'utf8');
    assert.doesNotMatch(source, /diet-private/, `${file} cita a chave do registro privado`);
  }
});
