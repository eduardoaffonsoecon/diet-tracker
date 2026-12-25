// Backup no Google Drive: as travas de privacidade da camada nova.
//
// As fotos de progresso, as do diário de refeições e o registro privado só saem deste aparelho por
// um caminho além dos arquivos de backup: a sincronização com o Drive da própria pessoa
// (lib/drive-sync.js, ligada ao app em src/drive.js). Estes testes falham se:
//   1. outro módulo passar a usar o cliente do Drive, a autorização ou a sincronização;
//   2. a camada do Drive passar a carregar o que fala com o Firebase (ou o contrário);
//   3. o cliente do Drive ou a autorização passarem a conhecer as fotos ou o registro;
//   4. a camada do Drive citar um endereço que não seja do Google;
//   5. o token de acesso passar a ser guardado.
// photos-privacy.test.js e private-privacy.test.js seguem valendo para o resto do app.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';

const SRC = resolve(new URL('..', import.meta.url).pathname);
const read = (file) => readFileSync(join(SRC, file), 'utf8');
// Sem comentários ('//' só conta no começo da linha ou depois de um espaço, para não cortar 'https://').
const code = (file) =>
  read(file)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1');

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

function closure(file, seen = new Set()) {
  for (const dependency of importsOf(file)) {
    if (seen.has(dependency)) continue;
    seen.add(dependency);
    closure(dependency, seen);
  }
  return seen;
}

const importersOf = (target) => sourceFiles.filter((file) => importsOf(file).includes(target)).sort();

// Quem fala com o Google.
const DRIVE_CLIENT = ['lib/drive-api.js', 'lib/drive-auth.js'];
// A camada inteira: o cliente, a autorização, as regras, o motor e a instância do app.
// O formato de um ID de cliente OAuth da Web (público), ou vazio.
const PUBLIC_CLIENT_ID = /^$|^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/;

// lib/meals-drive.js é o passo das refeições na sincronização: regras e o que envia e baixa, sempre
// pelo cliente que o motor entrega.
const DRIVE_LAYER = [...DRIVE_CLIENT, 'lib/drive-merge.js', 'lib/meals-drive.js', 'lib/drive-sync.js', 'drive.js'];
// Quem fala com o Firebase (o banco do app e o login), e a cópia em JSON.
const FIREBASE_SIDE = [
  'lib/http.js',
  'lib/database.js',
  'lib/auth.js',
  'lib/storage.js',
  'lib/settings.js',
  'lib/steps.js',
  'lib/entries.js',
  'lib/backup.js',
  'lib/csv.js',
  'cloud.js',
];
const isPhotoOrPrivate = (file) =>
  /(^|\/)(photos|photo-[^/]+|private-[^/]+|meals|meals-[^/]+)\.js$/.test(file) ||
  file.startsWith('components/photos/') ||
  file.startsWith('components/meals/');

test('os arquivos que este teste vigia existem', () => {
  for (const file of [...DRIVE_LAYER, ...FIREBASE_SIDE, 'lib/drive-prefs.js', 'lib/photos.js', 'lib/private-log.js']) {
    assert.ok(sourceFiles.includes(file), `${file} não existe mais: atualize as listas deste teste`);
  }
});

test('só a camada do Drive usa o cliente, a autorização e a sincronização', () => {
  assert.deepEqual(importersOf('lib/drive-api.js'), ['drive.js', 'lib/drive-sync.js']);
  // lib/drive-status.test.js importa a lista de códigos, mas testes não contam aqui.
  assert.deepEqual(importersOf('lib/drive-auth.js'), ['drive.js', 'lib/drive-sync.js']);
  assert.deepEqual(importersOf('lib/drive-sync.js'), ['drive.js']);
  assert.deepEqual(importersOf('lib/drive-merge.js'), ['lib/drive-sync.js']);
  // O passo das refeições só roda dentro do motor, e não traz um cliente próprio.
  assert.deepEqual(importersOf('lib/meals-drive.js'), ['lib/drive-sync.js']);
  assert.deepEqual(importsOf('lib/meals-drive.js').sort(), ['lib/meals.js', 'lib/photos.js']);
  // A instância do app: quem a liga ao abrir (main.jsx) e a seção de Ajustes.
  assert.deepEqual(importersOf('drive.js'), [
    'components/DriveBackupSection.jsx',
    'components/use-drive-backup.js',
    'main.jsx',
  ]);
  // O estado do backup para as telas: a seção de Ajustes e quem decide o lembrete de backup.
  assert.deepEqual(importersOf('components/use-drive-backup.js'), [
    'App.jsx',
    'components/DriveBackupSection.jsx',
    'components/SettingsView.jsx',
  ]);
  assert.deepEqual(importersOf('components/DriveBackupSection.jsx'), ['components/SettingsView.jsx']);
});

test('fora do cliente do Drive, ninguém na camada faz requisições', () => {
  const network = /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|navigator\.share\b/;
  for (const file of [...DRIVE_LAYER, 'lib/drive-prefs.js', 'lib/drive-status.js']) {
    if (file === 'lib/drive-api.js') continue;
    assert.doesNotMatch(code(file), network, `${file} não pode fazer requisições`);
  }
  // O cliente faz, e só por um ponto: a função que confere o endereço antes de enviar o token.
  const client = code('lib/drive-api.js');
  assert.equal(client.match(/fetchImpl\s*\(/g)?.length, 1);
  assert.match(client, /if \(!allowed\(url\)\) throw new TypeError/);
  // A autorização carrega um script (o do Google) e nada mais.
  assert.equal(code('lib/drive-auth.js').match(/createElement\(/g)?.length, 1);
});

test('a camada do Drive não carrega o que fala com o Firebase, e o Firebase não a carrega', () => {
  for (const file of DRIVE_LAYER) {
    const loaded = [...closure(file)].filter((dependency) => FIREBASE_SIDE.includes(dependency));
    assert.deepEqual(loaded, [], `${file} carrega ${loaded.join(', ')}`);
    assert.doesNotMatch(code(file), /FIREBASE|firebaseio|identitytoolkit|securetoken|USER_ID/, file);
  }
  for (const file of FIREBASE_SIDE) {
    const loaded = [...closure(file)].filter((dependency) => DRIVE_LAYER.includes(dependency));
    assert.deepEqual(loaded, [], `${file} carrega ${loaded.join(', ')}`);
  }
});

test('o cliente do Drive e a autorização não conhecem as fotos nem o registro privado', () => {
  for (const file of DRIVE_CLIENT) {
    const loaded = [...closure(file)].filter(isPhotoOrPrivate);
    assert.deepEqual(loaded, [], `${file} carrega ${loaded.join(', ')}`);
    assert.deepEqual(importsOf(file), [], `${file} não importa nada do app`);
  }
  // Quem junta os dois é o motor, e só ele e a instância do app.
  assert.ok(closure('lib/drive-sync.js').has('lib/photos.js'));
  assert.ok(closure('lib/drive-sync.js').has('lib/private-log.js'));
  assert.ok(closure('drive.js').has('lib/private-log.js'));
});

// Endereços escritos no código: só os do Google.
const GOOGLE_HOSTS = ['www.googleapis.com', 'accounts.google.com'];
const hostsIn = (source) => [...source.matchAll(/https?:\/\/([^/'"`\s)]+)/g)].map(([, host]) => host);

test('a camada do Drive só cita endereços do Google', () => {
  for (const file of [...DRIVE_LAYER, 'lib/drive-prefs.js', 'lib/drive-status.js', 'native/drive.js']) {
    const others = hostsIn(code(file)).filter((host) => !GOOGLE_HOSTS.includes(host));
    assert.deepEqual(others, [], `${file} cita ${others.join(', ')}`);
  }
  assert.deepEqual(hostsIn(code('lib/drive-api.js')), ['www.googleapis.com']);
  assert.deepEqual(hostsIn(code('lib/drive-auth.js')).sort(), ['accounts.google.com', 'www.googleapis.com']);
  // Os padrões de config.js (só os testes trocam, por um servidor falso).
  const config = code('config.js');
  assert.match(config, /DRIVE_API_URL = import\.meta\.env\.VITE_DRIVE_API_URL \|\| 'https:\/\/www\.googleapis\.com';/);
  assert.match(
    config,
    /GOOGLE_GSI_URL = import\.meta\.env\.VITE_GOOGLE_GSI_URL \|\| 'https:\/\/accounts\.google\.com\/gsi\/client';/,
  );
  // O padrão do ID de cliente: vazio (o backup nasce desligado) ou, depois da configuração no
  // Google Cloud (README), um ID de cliente OAuth da Web, que é público. Nada mais cabe ali.
  const clientId = /GOOGLE_CLIENT_ID = import\.meta\.env\.VITE_GOOGLE_CLIENT_ID \?\? '([^']*)';/.exec(config);
  assert.ok(clientId, 'config.js: a linha de GOOGLE_CLIENT_ID mudou de formato');
  assert.match(clientId[1], PUBLIC_CLIENT_ID);
  // O escopo é só o da pasta oculta do app.
  assert.match(code('lib/drive-auth.js'), /DRIVE_SCOPE = 'https:\/\/www\.googleapis\.com\/auth\/drive\.appdata'/);
  assert.doesNotMatch(code('lib/drive-auth.js'), /auth\/drive['"`\s]|auth\/drive\.file|auth\/drive\.readonly/);
});

test('o token de acesso não é guardado nem escrito em lugar nenhum', () => {
  for (const file of [...DRIVE_LAYER, 'native/drive.js', 'components/DriveBackupSection.jsx']) {
    assert.doesNotMatch(code(file), /localStorage|sessionStorage|indexedDB|document\.cookie|console\./, file);
  }
  // O que fica guardado do backup: só "ligado" e a hora da última sincronização.
  const prefs = code('lib/drive-prefs.js');
  assert.doesNotMatch(prefs, /token|secret|authorization/i);
  // Nenhuma chave secreta de cliente no código.
  for (const file of sourceFiles) assert.doesNotMatch(code(file), /client_secret|GOCSPX-/, file);
});

test('as travas reconhecem um vazamento (controle do teste)', () => {
  // No padrão do ID de cliente só cabe o vazio ou um ID de cliente da Web.
  assert.match('', PUBLIC_CLIENT_ID);
  assert.match('1234567890-abc123def456.apps.googleusercontent.com', PUBLIC_CLIENT_ID);
  for (const secret of [
    'GOCSPX-abcDEF123',
    'ya29.a0AfH6SMB',
    'AIzaSyD-exemplo',
    '1//0gRefreshToken',
    'qualquer coisa',
  ]) {
    assert.doesNotMatch(secret, PUBLIC_CLIENT_ID, secret);
  }
  // Um endereço de fora seria apanhado.
  assert.deepEqual(hostsIn("const url = 'https://exemplo.com/upload';"), ['exemplo.com']);
  assert.deepEqual(hostsIn('fetch(`http://localhost:9400/fotos`)'), ['localhost:9400']);
  // Um comentário citando um endereço não conta; o código, sim.
  const stripped = '// veja https://exemplo.com\nconst a = 1;'.replace(/(^|\s)\/\/.*$/gm, '$1');
  assert.deepEqual(hostsIn(stripped), []);
  // O grafo enxerga quem usaria o cliente: se uma tela das fotos importasse drive.js, entraria na lista.
  assert.ok(importersOf('lib/photos.js').length >= 3);
  assert.ok(importersOf('drive.js').every((file) => !isPhotoOrPrivate(file)));
  assert.ok(isPhotoOrPrivate('components/photos/PhotosCard.jsx') && isPhotoOrPrivate('lib/private-log.js'));
  assert.ok(isPhotoOrPrivate('lib/meals.js') && isPhotoOrPrivate('components/meals/MealsRow.jsx'));
  assert.ok(isPhotoOrPrivate('lib/meals-drive.js') && !isPhotoOrPrivate('lib/drive-merge.js'));
  assert.ok(!isPhotoOrPrivate('lib/drive-api.js'));
  // E quem carrega o Firebase seria apanhado: o próprio banco está na lista.
  assert.ok(closure('cloud.js').has('lib/database.js'));
});
