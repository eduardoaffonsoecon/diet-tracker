// As fotos do corpo ficam no aparelho, e o banco do app (Firebase) é aberto. Este teste é uma
// trava: falha se o código das fotos passar a falar com a rede, ou se o código que fala com o
// Firebase passar a mexer nas fotos. O backup no Google Drive da própria pessoa, que ela liga em
// Ajustes, fica em outra camada, por cima do acervo (lib/drive-sync.js e src/drive.js): o código
// das fotos não a importa, e drive-privacy.test.js confere que só ela lê as fotos e fala com a
// rede, e só com o Google.
//
// O backup completo (lib/full-backup.js) é o único lugar em que as fotos e o backup em JSON se
// encontram: ele lê os dois e escreve um arquivo local, que só sai do aparelho por uma ação da
// pessoa. As travas do fim deste arquivo garantem que ele e as telas que o usam não acessam a rede
// e que nenhum módulo de rede ou de compartilhamento os carrega.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';

const SRC = resolve(new URL('..', import.meta.url).pathname);
const read = (file) => readFileSync(join(SRC, file), 'utf8');
// Sem comentários: eles podem (e devem) falar de rede e de Firebase.
const code = (file) =>
  read(file)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

const PHOTO_LIBS = ['lib/photos.js', 'lib/photo-image.js', 'lib/photo-archive.js', 'lib/zip.js', 'lib/file-sink.js'];
const photoComponents = () =>
  readdirSync(join(SRC, 'components/photos'))
    .filter((file) => /\.jsx?$/.test(file) && !file.endsWith('.test.js'))
    .map((file) => `components/photos/${file}`);
// O diário de refeições usa o mesmo tipo de acervo, em outro banco (lib/meals.js). As travas dele
// estão em meals-privacy.test.js; aqui, os módulos dele entram na lista do que nenhum módulo de
// rede ou de compartilhamento pode carregar.
const MEAL_LIBS = ['lib/meals.js', 'lib/meals-image.js', 'lib/meals-archive.js', 'lib/meals-drive.js'];
const mealComponents = () =>
  readdirSync(join(SRC, 'components/meals'))
    .filter((file) => /\.jsx?$/.test(file) && !file.endsWith('.test.js'))
    .map((file) => `components/meals/${file}`);

// Módulos que o código das fotos não pode importar: os que gravam no Firebase; o backup completo
// (quem junta as fotos com o resto é ele, e não o contrário); e a camada do backup no Drive (o
// cliente, a autorização, a sincronização e a instância do app).
const cloudModules =
  /from\s+['"][^'"]*\/(storage|settings|http|backup|full-backup|steps|csv|config|drive-api|drive-auth|drive-sync|drive)\.js['"]/;

test('o código das fotos existe onde este teste procura', () => {
  for (const file of PHOTO_LIBS) assert.ok(existsSync(join(SRC, file)), file);
  assert.ok(photoComponents().length >= 5);
});

test('o código das fotos não acessa a rede nem os módulos que gravam no Firebase', () => {
  const network =
    /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|FIREBASE|firebaseio|\bfetchJSON\b|navigator\.share\b/;
  for (const file of [...PHOTO_LIBS, ...photoComponents()]) {
    const source = code(file);
    assert.doesNotMatch(source, network, `${file} não pode acessar a rede`);
    assert.doesNotMatch(source, cloudModules, `${file} não pode importar módulos de sincronização`);
  }
});

test('os módulos que falam com o Firebase e os backups em JSON e CSV não conhecem as fotos', () => {
  const cloud = [
    'lib/storage.js',
    'lib/settings.js',
    'lib/http.js',
    'lib/backup.js',
    'lib/steps.js',
    'lib/csv.js',
    'lib/entries.js',
  ];
  for (const file of cloud) {
    assert.doesNotMatch(code(file), /photo|foto|thumb|indexedDB/i, `${file} não pode mexer nas fotos`);
  }
});

test('o registro do dia e os ajustes não ganham campos de foto', () => {
  // O formulário só inclui o cartão; quem grava o registro (toEntryFields) não cita fotos.
  const form = code('components/EntryForm.jsx');
  const fields = form.slice(form.indexOf('const toEntryFields'), form.indexOf('const sameFields'));
  assert.ok(fields.length > 100);
  assert.doesNotMatch(fields, /photo|foto/i);
  assert.doesNotMatch(code('lib/settings.js'), /photo|foto/i);
});

test('a trava reconhece uma foto falando com a rede ou com a camada do Drive (controle do teste)', () => {
  for (const leak of [
    "import { driveBackup } from '../../drive.js';",
    "import { createDriveApi } from '../../lib/drive-api.js';",
    "import { createDriveSync } from './drive-sync.js';",
    "import { createWebDriveAuth } from '../../lib/drive-auth.js';",
    "import { cloud } from '../../config.js';",
    "import { createFullBackup } from '../../lib/full-backup.js';",
  ]) {
    assert.match(leak, cloudModules, leak);
  }
  // O que as telas das fotos podem usar: o texto de onde elas ficam (só lê se o backup está ligado).
  assert.doesNotMatch("import DrivePlace from '../DrivePlace.jsx';", cloudModules);
  assert.doesNotMatch("import { drivePrefs } from '../lib/drive-prefs.js';", cloudModules);
});

// ---- Backup completo ----

// Leem as fotos e o backup em JSON (com o que fica só no aparelho) e escrevem um arquivo local, ou
// são as telas e os hooks que fazem isso.
const BACKUP_FILE_MODULES = [
  'lib/full-backup.js',
  'lib/backup-reminder.js',
  'components/backup-export.js',
  'components/data-export.js',
  'components/export-sink.js',
  'components/use-backup.js',
  'components/use-backup-reminder.js',
  'components/BackupSection.jsx',
  'components/BackupReminder.jsx',
];

const NETWORK =
  /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|FIREBASE|firebaseio|\bfetchJSON\b|navigator\.share\b/;

const sourceFiles = readdirSync(SRC, { recursive: true })
  .filter((file) => /\.jsx?$/.test(file) && !file.endsWith('.test.js'))
  .map((file) => file.split('\\').join('/'));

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

// Tudo o que o arquivo carrega, direta ou indiretamente (import estático ou dinâmico).
function closure(file, seen = new Set()) {
  for (const dependency of importsOf(file)) {
    if (seen.has(dependency)) continue;
    seen.add(dependency);
    closure(dependency, seen);
  }
  return seen;
}

test('o backup completo e as telas dele existem onde este teste procura', () => {
  for (const file of BACKUP_FILE_MODULES) assert.ok(sourceFiles.includes(file), file);
  // Controle: o grafo de importações enxerga o caminho da tela até as fotos e o backup em JSON.
  const loaded = closure('components/BackupSection.jsx');
  for (const file of ['lib/full-backup.js', 'lib/photos.js', 'lib/backup.js', 'lib/photo-archive.js', 'lib/zip.js']) {
    assert.ok(loaded.has(file), `BackupSection deveria carregar ${file}`);
  }
  // O aviso do Registrar só carrega o código do backup quando a pessoa pede (import dinâmico).
  assert.ok(closure('components/BackupReminder.jsx').has('components/backup-export.js'));
});

test('o backup completo não acessa a rede nem importa a camada de rede ou de compartilhamento', () => {
  const networkLayer =
    /(?:from\s+|import\s*\(\s*|import\s+)['"][^'"]*\/(http|database|auth|storage|config|app-update|share|share-platform|share-card|report-summary)\.js['"]/;
  for (const file of BACKUP_FILE_MODULES) {
    const source = code(file);
    assert.doesNotMatch(source, NETWORK, `${file} não pode acessar a rede`);
    assert.doesNotMatch(source, networkLayer, `${file} não pode importar a camada de rede`);
    assert.doesNotMatch(source, /googleapis|drive\.google|oauth/i, `${file} não fala com serviços de fora`);
  }
  // As bibliotecas do backup completo só dependem do que este teste já vigia: o backup em JSON,
  // o acervo de fotos, a seção das refeições, o zip e os utilitários de data.
  assert.deepEqual(importsOf('lib/full-backup.js').sort(), [
    'lib/backup.js',
    'lib/meals-archive.js',
    'lib/photo-archive.js',
    'lib/photos.js',
    'lib/zip.js',
  ]);
  // A seção das refeições no zip só conhece o acervo delas, o das fotos (o mesmo tipo de banco) e o zip.
  assert.deepEqual(importsOf('lib/meals-archive.js').sort(), ['lib/meals.js', 'lib/photos.js', 'lib/zip.js']);
  assert.deepEqual(importsOf('lib/meals.js').sort(), ['lib/dates.js', 'lib/photos.js']);
  for (const file of ['lib/meals-archive.js', 'lib/meals.js']) {
    const source = code(file);
    assert.doesNotMatch(source, NETWORK, `${file} não pode acessar a rede`);
    assert.doesNotMatch(source, networkLayer, `${file} não pode importar a camada de rede`);
  }
  assert.deepEqual(importsOf('lib/backup-reminder.js').sort(), ['lib/dates.js', 'lib/device-store.js']);
});

test('nenhum módulo que acessa a rede ou monta o que é compartilhado carrega o backup completo ou as fotos', () => {
  // Quem chama a rede no próprio código (achado pela varredura, para valer também para módulos
  // novos), mais os módulos de sincronização e de compartilhamento conhecidos.
  const calls = /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|navigator\.share\b/;
  const callers = sourceFiles.filter((file) => calls.test(code(file)));
  assert.ok(callers.includes('lib/database.js'), 'controle: a varredura deveria achar lib/database.js');
  const outbound = new Set([
    ...callers,
    'lib/http.js',
    'lib/database.js',
    'lib/auth.js',
    'lib/storage.js',
    'lib/settings.js',
    'lib/steps.js',
    'lib/entries.js',
    'lib/csv.js',
    'lib/backup.js',
    'lib/app-update.js',
    'lib/share.js',
    'lib/share-platform.js',
    'lib/share-card.js',
    'lib/report-summary.js',
    'lib/doctor-summary.js',
    'lib/history-view.js',
    'lib/long-term.js',
    'lib/retrospective.js',
    'native/index.js',
    'components/ShareReport.jsx',
    'components/report/NutritionPdf.jsx',
    'lib/nutrition-report.js',
    'lib/pdf/nutrition-pages.js',
    'lib/pdf/writer.js',
    'components/DoctorSummaryCard.jsx',
    'components/LongHistoryCard.jsx',
    'components/steps-context.js',
    'components/settings-context.js',
    // Desenha a imagem de "Compartilhar o dia" do diário de refeições: recebe as fotos já lidas e
    // não pode alcançar nenhum acervo.
    'lib/meals-share.js',
  ]);
  const guarded = new Set([
    ...BACKUP_FILE_MODULES,
    ...PHOTO_LIBS,
    ...photoComponents(),
    ...MEAL_LIBS,
    ...mealComponents(),
  ]);
  for (const file of MEAL_LIBS) assert.ok(sourceFiles.includes(file), `${file} não existe mais: atualize a lista`);
  assert.ok(mealComponents().length >= 5);
  for (const file of outbound) {
    assert.ok(sourceFiles.includes(file), `${file} não existe mais: atualize a lista deste teste`);
    assert.ok(!guarded.has(file), `${file} não pode ser, ao mesmo tempo, módulo de rede e do backup`);
    const leaks = [...closure(file)].filter((dependency) => guarded.has(dependency));
    assert.deepEqual(leaks, [], `${file} carrega ${leaks.join(', ')}`);
  }
});

test('só as telas do app carregam o backup completo', () => {
  // Quem pode chegar ao código que lê as fotos e o backup em JSON juntos: a casca do app, os
  // Ajustes e os próprios módulos do backup. Um módulo novo nesta lista é uma decisão consciente.
  const allowed = new Set(['main.jsx', 'App.jsx', 'components/SettingsView.jsx', ...BACKUP_FILE_MODULES]);
  const core = ['lib/full-backup.js', 'components/backup-export.js'];
  for (const file of sourceFiles) {
    if (allowed.has(file)) continue;
    const loaded = closure(file);
    const reached = core.filter((dependency) => loaded.has(dependency));
    assert.deepEqual(reached, [], `${file} carrega ${reached.join(', ')}`);
  }
});
