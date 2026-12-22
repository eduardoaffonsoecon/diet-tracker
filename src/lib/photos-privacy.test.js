// As fotos do corpo ficam no aparelho, e o banco do app (Firebase) é aberto. Este teste é uma
// trava: falha se o código das fotos passar a falar com a rede, ou se o código que fala com o
// Firebase passar a mexer nas fotos. O backup no Google Drive da própria pessoa, que ela liga em
// Ajustes, fica em outra camada, por cima do acervo (lib/drive-sync.js e src/drive.js): o código
// das fotos não a importa, e drive-privacy.test.js confere que só ela lê as fotos e fala com a
// rede, e só com o Google.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const SRC = new URL('..', import.meta.url).pathname;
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

// Módulos que o código das fotos não pode importar: os que gravam no Firebase e a camada do
// backup no Drive (o cliente, a autorização, a sincronização e a instância do app).
const cloudModules =
  /from\s+['"][^'"]*\/(storage|settings|http|backup|steps|csv|config|drive-api|drive-auth|drive-sync|drive)\.js['"]/;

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
  ]) {
    assert.match(leak, cloudModules, leak);
  }
  // O que as telas das fotos podem usar: o texto de onde elas ficam (só lê se o backup está ligado).
  assert.doesNotMatch("import DrivePlace from '../DrivePlace.jsx';", cloudModules);
  assert.doesNotMatch("import { drivePrefs } from '../lib/drive-prefs.js';", cloudModules);
});
