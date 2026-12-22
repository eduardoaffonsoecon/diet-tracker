// As fotos do corpo ficam no aparelho, e o banco do app (Firebase) é aberto. Este teste é uma
// trava: falha se o código das fotos passar a falar com a rede, ou se o código que fala com o
// Firebase passar a mexer nas fotos. Uma sincronização futura, com consentimento (por exemplo, o
// Google Drive da própria pessoa), fica em outra camada, por cima do acervo, fora desta lista.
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

test('o código das fotos existe onde este teste procura', () => {
  for (const file of PHOTO_LIBS) assert.ok(existsSync(join(SRC, file)), file);
  assert.ok(photoComponents().length >= 5);
});

test('o código das fotos não acessa a rede nem os módulos que gravam no Firebase', () => {
  const network =
    /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|FIREBASE|firebaseio|\bfetchJSON\b|navigator\.share\b/;
  const cloudModules = /from\s+['"][^'"]*\/(storage|settings|http|backup|steps|csv|config)\.js['"]/;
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
