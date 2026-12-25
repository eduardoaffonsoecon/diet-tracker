// O diário de refeições fica neste aparelho, e o banco do app (Firebase) é aberto. Este teste é uma
// trava: falha se o código das refeições passar a falar com a rede, se o código que fala com o
// Firebase passar a mexer nelas, ou se as fotos passarem a sair por um caminho novo.
//
// As saídas que existem, todas por decisão da pessoa:
//   1. o backup completo (lib/full-backup.js, com a seção de lib/meals-archive.js): um arquivo local;
//   2. o backup no Google Drive dela (lib/drive-sync.js, com o passo de lib/meals-drive.js), que
//      ela liga em Ajustes;
//   3. "Compartilhar o dia" (components/meals/meal-share.js): um toque que monta a imagem daquele
//      dia e abre o compartilhamento do sistema.
// photos-privacy.test.js e drive-privacy.test.js seguem valendo: os módulos daqui estão nas listas
// do que nenhum módulo de rede pode carregar, e o passo do Drive faz parte da camada vigiada lá.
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

const importersOf = (target) => sourceFiles.filter((file) => importsOf(file).includes(target)).sort();

// O acervo, o preparo da imagem, a seção do zip, o passo do Drive e o desenho da imagem do dia.
const MEAL_LIBS = [
  'lib/meals.js',
  'lib/meals-image.js',
  'lib/meals-archive.js',
  'lib/meals-drive.js',
  'lib/meals-share.js',
];
const mealComponents = sourceFiles.filter((file) => file.startsWith('components/meals/'));
const MEAL_MODULES = [...MEAL_LIBS, ...mealComponents];

// Quem fala com o Firebase (o banco do app e o login), e as cópias em JSON e CSV.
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
// O cliente do Drive, a autorização, o motor e a instância do app.
const DRIVE_ENGINE = ['lib/drive-api.js', 'lib/drive-auth.js', 'lib/drive-sync.js', 'lib/drive-merge.js', 'drive.js'];
const isPrivateModule = (file) =>
  /(^|\/)(private-[^/]+|use-private-log)\.jsx?$/.test(file) || /(^|\/)Private[^/]*\.jsx$/.test(file);
// O acervo das fotos de progresso do app (a instância) e o zip delas.
const BODY_PHOTOS = ['components/photos/photo-store.js', 'lib/photo-archive.js'];

const NETWORK =
  /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|FIREBASE|firebaseio|\bfetchJSON\b|navigator\.share\b/;

test('o código das refeições existe onde este teste procura', () => {
  for (const file of [...MEAL_LIBS, ...FIREBASE_SIDE, ...DRIVE_ENGINE, ...BODY_PHOTOS]) {
    assert.ok(sourceFiles.includes(file), `${file} não existe mais: atualize as listas deste teste`);
  }
  assert.ok(mealComponents.length >= 8, mealComponents.join(', '));
  for (const file of ['meal-store.js', 'meal-share.js', 'MealCapture.jsx', 'MealViewer.jsx', 'MealsRow.jsx']) {
    assert.ok(mealComponents.includes(`components/meals/${file}`), file);
  }
});

test('o código das refeições não faz requisições nem cita serviços de fora', () => {
  for (const file of MEAL_MODULES) {
    const source = code(file);
    assert.doesNotMatch(source, NETWORK, `${file} não pode acessar a rede`);
    assert.doesNotMatch(source, /https?:\/\//, `${file} não cita endereços`);
    assert.doesNotMatch(source, /googleapis|drive\.google|oauth|identitytoolkit/i, `${file} não fala com o Google`);
    assert.doesNotMatch(source, /localStorage\.setItem\([^)]*(meal|refei)/i, file);
  }
});

test('o código das refeições não importa o que fala com o Firebase nem o cliente do Drive', () => {
  const forbidden = [...FIREBASE_SIDE, ...DRIVE_ENGINE, 'lib/full-backup.js', 'components/backup-export.js'];
  for (const file of MEAL_MODULES) {
    const direct = importsOf(file).filter((dependency) => forbidden.includes(dependency));
    assert.deepEqual(direct, [], `${file} importa ${direct.join(', ')}`);
  }
  // O acervo, o preparo da imagem, a seção do zip e o passo do Drive não carregam nada disso nem
  // por tabela: só datas, o tipo de acervo das fotos e o zip.
  for (const file of ['lib/meals.js', 'lib/meals-image.js', 'lib/meals-archive.js', 'lib/meals-drive.js']) {
    const loaded = [...closure(file)].filter((dependency) => forbidden.includes(dependency));
    assert.deepEqual(loaded, [], `${file} carrega ${loaded.join(', ')}`);
    const odd = [...closure(file)].filter((dependency) => !dependency.startsWith('lib/'));
    assert.deepEqual(odd, [], `${file} carrega ${odd.join(', ')}`);
  }
});

test('o que fala com o Firebase e as cópias em JSON e CSV não conhecem o diário de refeições', () => {
  const isMeal = (file) => MEAL_MODULES.includes(file);
  for (const file of FIREBASE_SIDE) {
    const loaded = [...closure(file)].filter(isMeal);
    assert.deepEqual(loaded, [], `${file} carrega ${loaded.join(', ')}`);
    assert.doesNotMatch(
      code(file),
      /diet-meals|mealStore|meals-archive|refeicoes/,
      `${file} não pode mexer nas refeições`,
    );
  }
  // O registro do dia não ganha campo de refeição fotografada: o formulário só inclui a linha.
  const form = code('components/EntryForm.jsx');
  const fields = form.slice(form.indexOf('const toEntryFields'), form.indexOf('const sameFields'));
  assert.ok(fields.length > 100);
  assert.doesNotMatch(fields, /mealStore|MealsRow|useMeals|meals\b/);
  assert.doesNotMatch(code('lib/settings.js'), /mealStore|useMeals|diet-meals/);
});

test('o banco das refeições é só delas, e quem usa o acervo é uma lista conhecida', () => {
  // O nome do banco só aparece no acervo: ninguém mais abre o IndexedDB das refeições.
  for (const file of sourceFiles) {
    if (file === 'lib/meals.js') continue;
    assert.doesNotMatch(read(file), /diet-meals/, `${file} cita o banco das refeições`);
  }
  assert.match(code('lib/meals.js'), /MEALS_DB_NAME = 'diet-meals'/);
  // É outro banco, e não uma versão nova do das fotos de progresso (um app antigo abre o dele igual).
  assert.match(code('lib/photos.js'), /'diet-photos'/);
  assert.doesNotMatch(code('lib/photos.js'), /meal|refei/i);

  // Quem alcança a instância do acervo. Um módulo novo nesta lista é uma decisão consciente.
  assert.deepEqual(importersOf('components/meals/meal-store.js'), [
    'components/BackupSection.jsx',
    'components/HistoryTab.jsx',
    'components/HistoryView.jsx',
    'components/backup-export.js',
    'components/meals/HistoryPhotos.jsx',
    'components/meals/MealCapture.jsx',
    'components/meals/MealViewer.jsx',
    'components/meals/MealsClearRow.jsx',
    'components/meals/MealsRow.jsx',
    'components/meals/MealsTimeline.jsx',
    'components/meals/meal-overlays.js',
    'components/meals/meal-share.js',
    'components/photos/PhotosSettings.jsx',
    'components/safety/WelcomeBack.jsx', // só a quantidade, para o aviso "As fotos não vieram junto"
    'components/use-backup-reminder.js',
    'drive.js',
  ]);
  // A seção do zip: o backup completo e a tela que mostra a prévia da importação.
  assert.deepEqual(importersOf('lib/meals-archive.js'), ['components/BackupSection.jsx', 'lib/full-backup.js']);
  // O passo do Drive: só o motor da sincronização.
  assert.deepEqual(importersOf('lib/meals-drive.js'), ['lib/drive-sync.js']);
});

test('"Compartilhar o dia" só leva as refeições: não alcança as fotos de progresso nem o registro privado', () => {
  // O desenho da imagem recebe as fotos já lidas: não conhece acervo nenhum.
  assert.deepEqual(importsOf('lib/meals-share.js'), ['lib/share-card.js']);
  // Quem compartilha: o visualizador e a linha do tempo, e só quando a pessoa toca (import dinâmico).
  assert.deepEqual(importersOf('components/meals/meal-share.js'), [
    'components/meals/MealViewer.jsx',
    'components/meals/MealsTimeline.jsx',
  ]);
  for (const file of importersOf('components/meals/meal-share.js')) {
    assert.match(read(file), /await import\('\.\/meal-share\.js'\)/, `${file} deveria carregar sob demanda`);
    assert.doesNotMatch(read(file), /^import .*meal-share\.js/m, file);
  }
  assert.deepEqual(importersOf('lib/meals-share.js'), ['components/meals/meal-share.js']);

  for (const file of ['components/meals/meal-share.js', 'lib/meals-share.js']) {
    const loaded = [...closure(file)];
    const leaks = loaded.filter(
      (dependency) =>
        BODY_PHOTOS.includes(dependency) ||
        isPrivateModule(dependency) ||
        dependency === 'lib/device-store.js' ||
        dependency.startsWith('components/photos/') ||
        DRIVE_ENGINE.includes(dependency) ||
        dependency === 'lib/full-backup.js',
    );
    assert.deepEqual(leaks, [], `${file} carrega ${leaks.join(', ')}`);
  }
  // Das telas das refeições, só o seletor "Corpo | Refeições" do Histórico mostra as fotos de
  // progresso; nenhuma outra carrega o acervo delas.
  const reachBody = mealComponents.filter((file) => closure(file).has('components/photos/photo-store.js'));
  assert.deepEqual(reachBody, ['components/meals/HistoryPhotos.jsx']);
  // Controle: o grafo enxerga o caminho do compartilhamento até o acervo das refeições.
  assert.ok(closure('components/meals/meal-share.js').has('lib/meals.js'));
  assert.ok(closure('components/meals/meal-share.js').has('lib/share.js'));
});

test('nenhuma leitura automática das fotos: sem contagem de calorias nem serviço que analise imagem', () => {
  for (const file of MEAL_MODULES) {
    assert.doesNotMatch(code(file), /kcal|calori|nutrient|macro|\bvision\b|classif|detect/i, file);
  }
});

test('as travas reconhecem um vazamento (controle do teste)', () => {
  for (const leak of ["fetch('/x')", 'navigator.share({ files })', 'new XMLHttpRequest()', 'FIREBASE_URL']) {
    assert.match(leak, NETWORK, leak);
  }
  // O grafo enxerga quem carregaria o banco: a nuvem do app está na lista.
  assert.ok(closure('cloud.js').has('lib/database.js'));
  // E enxerga os caminhos que existem de propósito.
  assert.ok(closure('lib/full-backup.js').has('lib/meals.js'));
  assert.ok(closure('lib/drive-sync.js').has('lib/meals-drive.js'));
  assert.ok(closure('drive.js').has('components/meals/meal-store.js'));
  assert.ok(isPrivateModule('lib/private-log.js') && !isPrivateModule('lib/meals.js'));
});
