import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  APK_ASSET_NAME,
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_RETRY_INTERVAL_MS,
  UPDATE_STORAGE_KEY,
  UpdateCheckError,
  checkedLabel,
  createAppUpdateStore,
  downloadPrefix,
  errorForStatus,
  extractChangeSummary,
  fetchLatestRelease,
  findApkAsset as findApkAssetIn,
  formatSize,
  isNewerBuild,
  normalizeDigest,
  normalizeRepo,
  parseBuildTag,
  parseInstalledBuild,
  parseRelease as parseReleaseIn,
  parseSigning,
  releaseApiUrl,
  signingMismatch,
  toPlainText,
  trustedDownloadUrl,
  updateErrorMessage,
  versionLabel,
} from './app-update.js';

const HOUR = 60 * 60 * 1000;
// O repositório padrão de src/config.js e, por extenso, os únicos endereços que o aviso usa.
const REPO = 'eduardoaffonsoecon/diet-tracker';
const API = 'https://api.github.com/repos/eduardoaffonsoecon/diet-tracker/releases/latest';
const DOWNLOADS = 'https://github.com/eduardoaffonsoecon/diet-tracker/releases/download/';
const parseRelease = (json, repo = REPO) => parseReleaseIn(json, repo);
const DIGEST_A = 'a1'.repeat(32);
const DIGEST_B = 'b2'.repeat(32);
const apkUrl = (build) =>
  `https://github.com/eduardoaffonsoecon/diet-tracker/releases/download/android-v${build}/${APK_ASSET_NAME}`;

const signingLine = (mode, digest) => `<!-- diet-tracker-signing: mode=${mode} cert-sha256=${digest} -->`;

// Resposta de /releases/latest no formato do GitHub (só os campos que importam), com as notas que
// o workflow android.yml escreve.
function githubRelease({ build = 57, size = 2_153_234, changes = null, signing = null, ...overrides } = {}) {
  const body = [
    `App Android do Diet Tracker, versão 1.0.0.${build} (build ${build}, commit 4c046c4).`,
    '',
    ...(changes ? ['## O que mudou', '', changes, ''] : []),
    '## Como instalar',
    '',
    '1. No celular, abra https://github.com/eduardoaffonsoecon/diet-tracker/releases/latest/download/diet-tracker.apk e baixe o arquivo.',
    '2. Abra o `diet-tracker.apk` baixado.',
    '',
    '## Atualizações',
    '',
    'Instale por cima da versão anterior: os dados e as permissões continuam.',
    ...(signing ? ['', signingLine(signing.mode, signing.digest)] : []),
  ].join('\n');
  return {
    tag_name: `android-v${build}`,
    name: `Diet Tracker Android 1.0.0.${build}`,
    draft: false,
    prerelease: false,
    assets: [
      {
        name: APK_ASSET_NAME,
        state: 'uploaded',
        size,
        content_type: 'application/vnd.android.package-archive',
        browser_download_url: apkUrl(build),
      },
    ],
    body,
    ...overrides,
  };
}

const jsonResponse = (body, { status = 200, headers = {} } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers(headers),
  json: async () => body,
});

// fetch falso: responde com a fila (o último item se repete) e guarda as chamadas.
function fakeFetch(...queue) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next() : next;
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    data,
  };
}

function fakeNative({ isNative = true, version = '1.0.0.3', build = '3', digest = null, openFails = false } = {}) {
  const native = {
    opened: [],
    resumeListeners: new Set(),
    isNativeApp: () => isNative,
    getNativeInfo: async () => (isNative ? { version, build } : null),
    getSigningDigest: async () => (isNative ? digest : null),
    openExternalUrl: async (url) => {
      if (openFails) throw new Error('sem navegador');
      native.opened.push(url);
    },
    onAppResume(callback) {
      native.resumeListeners.add(callback);
      return () => native.resumeListeners.delete(callback);
    },
    resume: () => native.resumeListeners.forEach((callback) => callback()),
  };
  return native;
}

// Loja pronta para o teste, com relógio controlado (clock.t).
function setup({
  native = fakeNative(),
  fetchImpl = fakeFetch(jsonResponse(githubRelease())),
  storage,
  start,
  repo = REPO,
  apiUrl,
} = {}) {
  const clock = { t: start ?? Date.UTC(2026, 11, 22, 15, 0) };
  const store = createAppUpdateStore({
    native,
    fetchImpl,
    storage: storage === undefined ? fakeStorage() : storage,
    now: () => clock.t,
    repo,
    apiUrl,
    timeoutMs: 50,
  });
  return { store, native, fetchImpl, clock };
}

// ---- Tag, versão e arquivo ----------------------------------------------------------------------

test('parseBuildTag lê o build de android-v<N> e recusa o resto', () => {
  assert.equal(parseBuildTag('android-v57'), 57);
  assert.equal(parseBuildTag(' android-v3 '), 3);
  for (const tag of [
    'v57',
    'android-v',
    'android-v0',
    'android-v1.2',
    'android-v57-beta',
    'Android-v57',
    '',
    null,
    57,
  ]) {
    assert.equal(parseBuildTag(tag), null, String(tag));
  }
});

test('parseInstalledBuild aceita o versionCode como texto ou número', () => {
  assert.equal(parseInstalledBuild('57'), 57);
  assert.equal(parseInstalledBuild(' 3 '), 3);
  assert.equal(parseInstalledBuild(12), 12);
  for (const build of ['', '0', '1.0', 'abc', '-3', null, undefined, 1.5]) {
    assert.equal(parseInstalledBuild(build), null, String(build));
  }
});

test('isNewerBuild compara como número, não como texto', () => {
  assert.equal(isNewerBuild(58, 57), true);
  assert.equal(isNewerBuild(100, 99), true); // '100' < '99' como texto
  assert.equal(isNewerBuild(57, 57), false);
  assert.equal(isNewerBuild(56, 57), false);
  assert.equal(isNewerBuild(58, null), false);
  assert.equal(isNewerBuild(null, 57), false);
});

test('findApkAsset acha o diet-tracker.apk já enviado, com link do próprio repositório', () => {
  const apk = { name: APK_ASSET_NAME, state: 'uploaded', size: 2_153_234, browser_download_url: apkUrl(57) };
  const findApkAsset = (assets) => findApkAssetIn(assets, REPO);
  assert.deepEqual(findApkAsset([{ name: 'notas.txt', browser_download_url: apkUrl(57) }, apk]), {
    url: apkUrl(57),
    size: 2_153_234,
  });
  assert.deepEqual(findApkAsset([{ ...apk, size: undefined }]), { url: apkUrl(57), size: null });
  assert.equal(findApkAsset([{ ...apk, name: 'outro.apk' }]), null);
  assert.equal(findApkAsset([{ ...apk, state: 'starter' }]), null);
  assert.equal(findApkAsset([{ ...apk, browser_download_url: 'http://github.com/a/b/diet-tracker.apk' }]), null);
  assert.equal(findApkAsset([{ ...apk, browser_download_url: 'https://exemplo.com/diet-tracker.apk' }]), null);
  // Um arquivo com o nome certo e o endereço errado é pulado; o seguinte, do repositório, vale.
  assert.deepEqual(findApkAsset([{ ...apk, browser_download_url: 'https://exemplo.com/diet-tracker.apk' }, apk]), {
    url: apkUrl(57),
    size: 2_153_234,
  });
  assert.equal(findApkAsset([null, 'x']), null);
  assert.equal(findApkAsset(undefined), null);
  // Sem repositório configurado nenhum endereço serve.
  assert.equal(findApkAssetIn([apk], undefined), null);
  assert.equal(findApkAssetIn([apk], 'outra-pessoa/diet-tracker'), null);
});

test('normalizeRepo só aceita dono/nome do GitHub', () => {
  assert.equal(normalizeRepo(REPO), REPO);
  assert.equal(normalizeRepo(' dono/Meu.Repo_1 '), 'dono/Meu.Repo_1');
  for (const repo of [
    '',
    'sem-barra',
    'a/b/c',
    '/nome',
    'dono/',
    'dono/..',
    'dono/.',
    '-dono/nome',
    'dono/no me',
    'dono/nome?x=1',
    'https://github.com/dono/nome',
    null,
    undefined,
    42,
  ]) {
    assert.equal(normalizeRepo(repo), null, String(repo));
  }
  assert.equal(releaseApiUrl(REPO), API);
  assert.equal(downloadPrefix(REPO), DOWNLOADS);
});

test('trustedDownloadUrl só aceita o diet-tracker.apk dos releases do próprio repositório', () => {
  assert.equal(trustedDownloadUrl(apkUrl(3), REPO), apkUrl(3));
  assert.ok(apkUrl(3).startsWith(DOWNLOADS));
  assert.equal(trustedDownloadUrl(` ${apkUrl(3)} `, REPO), apkUrl(3));
  // O GitHub não distingue maiúsculas no dono e no nome do repositório.
  const upper = 'https://github.com/EduardoAffonsoEcon/Diet-Tracker/releases/download/android-v3/diet-tracker.apk';
  assert.equal(trustedDownloadUrl(upper, REPO), upper);

  for (const url of [
    // outro site, outro repositório, outro dono
    'https://exemplo.com/eduardoaffonsoecon/diet-tracker/releases/download/android-v3/diet-tracker.apk',
    'https://github.com.exemplo.com/eduardoaffonsoecon/diet-tracker/releases/download/android-v3/diet-tracker.apk',
    'https://github.com/outra-pessoa/diet-tracker/releases/download/android-v3/diet-tracker.apk',
    'https://github.com/eduardoaffonsoecon/diet-tracker-falso/releases/download/android-v3/diet-tracker.apk',
    'https://objects.githubusercontent.com/github-production-release-asset/1/diet-tracker.apk',
    // sem https, com usuário ou porta
    'http://github.com/eduardoaffonsoecon/diet-tracker/releases/download/android-v3/diet-tracker.apk',
    'https://usuario:senha@github.com/eduardoaffonsoecon/diet-tracker/releases/download/android-v3/diet-tracker.apk',
    'https://github.com:8443/eduardoaffonsoecon/diet-tracker/releases/download/android-v3/diet-tracker.apk',
    // começa no repositório, mas '..' sai dele (o endereço é normalizado antes da conferência)
    `${DOWNLOADS}android-v3/../../../../outra-pessoa/app/releases/download/v1/diet-tracker.apk`,
    `${DOWNLOADS}android-v3/%2e%2e/%2E%2E/%2e%2e/%2e%2e/outra-pessoa/app/releases/download/v1/diet-tracker.apk`,
    // outra página do repositório, ou outro arquivo
    'https://github.com/eduardoaffonsoecon/diet-tracker/archive/refs/heads/main.zip',
    `${DOWNLOADS}android-v3/outro.apk`,
    `${DOWNLOADS}android-v3/diet-tracker.apk.exe`,
    DOWNLOADS,
    // o que nem é um endereço web
    'javascript:alert(1)',
    'intent://github.com/#Intent;end',
    'github.com/eduardoaffonsoecon/diet-tracker/releases/download/android-v3/diet-tracker.apk',
    '',
    null,
    undefined,
    42,
  ]) {
    assert.equal(trustedDownloadUrl(url, REPO), null, String(url));
  }
  assert.equal(trustedDownloadUrl(apkUrl(3), ''), null);
  assert.equal(trustedDownloadUrl(apkUrl(3), 'eduardoaffonsoecon'), null);
});

test('parseRelease monta o release a partir da resposta do GitHub', () => {
  const release = parseRelease(
    githubRelease({
      build: 57,
      changes: 'Aviso de atualização dentro do app.',
      signing: { mode: 'release', digest: DIGEST_A },
    }),
  );
  assert.deepEqual(release, {
    build: 57,
    tag: 'android-v57',
    version: '1.0.0.57',
    url: apkUrl(57),
    size: 2_153_234,
    notes: 'Aviso de atualização dentro do app.',
    signing: { mode: 'release', digest: DIGEST_A },
  });
  assert.equal(versionLabel(release), '1.0.0.57');
  assert.equal(versionLabel({ ...release, version: null }), 'build 57');
});

test('parseRelease aceita as notas atuais, sem "O que mudou" e sem a linha de assinatura', () => {
  const release = parseRelease(githubRelease({ build: 3 }));
  assert.equal(release.build, 3);
  assert.equal(release.notes, null);
  assert.deepEqual(release.signing, { mode: null, digest: null });
});

test('parseRelease ignora rascunho, pré-release, tag fora do padrão e release sem o APK', () => {
  assert.equal(parseRelease(githubRelease({ draft: true })), null);
  assert.equal(parseRelease(githubRelease({ prerelease: true })), null);
  assert.equal(parseRelease(githubRelease({ tag_name: 'v1.0.0' })), null);
  assert.equal(parseRelease(githubRelease({ tag_name: 'web-v57' })), null);
  assert.equal(parseRelease(githubRelease({ assets: [] })), null);
  assert.equal(parseRelease(githubRelease({ assets: [{ name: 'checksums.txt' }] })), null);
  for (const body of [null, undefined, 'texto', [], 42]) assert.equal(parseRelease(body), null);
});

// ---- Assinatura ---------------------------------------------------------------------------------

test('normalizeDigest devolve 64 hexadecimais minúsculos ou null', () => {
  assert.equal(normalizeDigest(DIGEST_A), DIGEST_A);
  assert.equal(normalizeDigest(DIGEST_A.toUpperCase()), DIGEST_A);
  assert.equal(normalizeDigest(`sha256:${DIGEST_A}`), DIGEST_A);
  // Formato do keytool: pares separados por dois-pontos.
  assert.equal(normalizeDigest(DIGEST_A.toUpperCase().match(/../g).join(':')), DIGEST_A);
  for (const value of ['', 'abc', DIGEST_A.slice(2), `${DIGEST_A}00`, 'z'.repeat(64), null, undefined, 12]) {
    assert.equal(normalizeDigest(value), null, String(value));
  }
});

test('parseSigning lê a linha de assinatura das notas do release', () => {
  const notes = githubRelease({ signing: { mode: 'release', digest: DIGEST_A } }).body;
  assert.deepEqual(parseSigning(notes), { mode: 'release', digest: DIGEST_A });
  assert.deepEqual(parseSigning(`Notas\n${signingLine('temporary', DIGEST_B.toUpperCase())}\n`), {
    mode: 'temporary',
    digest: DIGEST_B,
  });
  // A ordem dos campos e os espaços não importam.
  assert.deepEqual(parseSigning(`<!--diet-tracker-signing:   cert-sha256=${DIGEST_A}   mode=temporary-->`), {
    mode: 'temporary',
    digest: DIGEST_A,
  });
});

test('parseSigning só lê a linha dentro de um comentário, e a última', () => {
  const unknown = { mode: null, digest: null };
  // O mesmo texto solto nas notas (por exemplo, vindo do assunto de um commit) não é a assinatura.
  assert.deepEqual(parseSigning(`diet-tracker-signing: mode=release cert-sha256=${DIGEST_B}`), unknown);
  assert.deepEqual(parseSigning(`<!-- outra coisa -->\ndiet-tracker-signing: cert-sha256=${DIGEST_B} -->`), unknown);
  assert.deepEqual(parseSigning(`<!-- diet-tracker-signing: mode=release\ncert-sha256=${DIGEST_B} -->`), unknown);
  const notes = [
    '## O que mudou',
    `Texto diet-tracker-signing: mode=release cert-sha256=${DIGEST_B}`,
    '## Atualizações',
    signingLine('temporary', DIGEST_A),
  ].join('\n\n');
  assert.deepEqual(parseSigning(notes), { mode: 'temporary', digest: DIGEST_A });
  // Duas linhas: vale a do fim, a que o workflow escreve.
  assert.deepEqual(parseSigning(`${signingLine('release', DIGEST_B)}\n\n${signingLine('temporary', DIGEST_A)}`), {
    mode: 'temporary',
    digest: DIGEST_A,
  });
});

test('parseSigning devolve desconhecido quando a linha falta ou está errada', () => {
  const unknown = { mode: null, digest: null };
  assert.deepEqual(parseSigning(githubRelease().body), unknown);
  assert.deepEqual(parseSigning(null), unknown);
  assert.deepEqual(parseSigning('<!-- diet-tracker-signing: -->'), unknown);
  assert.deepEqual(parseSigning(signingLine('debug', 'abc123')), unknown);
  // Um campo válido não depende do outro.
  assert.deepEqual(parseSigning(signingLine('release', 'curto')), { mode: 'release', digest: null });
  assert.deepEqual(parseSigning(`<!-- diet-tracker-signing: cert-sha256=${DIGEST_A} -->`), {
    mode: null,
    digest: DIGEST_A,
  });
  // O que vem depois do fim do comentário não entra.
  assert.deepEqual(parseSigning(`<!-- diet-tracker-signing: mode=release --> cert-sha256=${DIGEST_A}`), {
    mode: 'release',
    digest: null,
  });
});

test('signingMismatch só é true com as duas impressões digitais conhecidas e diferentes', () => {
  assert.equal(signingMismatch(DIGEST_A, DIGEST_B), true);
  assert.equal(signingMismatch(DIGEST_A, DIGEST_A.toUpperCase()), false);
  assert.equal(signingMismatch(null, DIGEST_B), false);
  assert.equal(signingMismatch(DIGEST_A, null), false);
  assert.equal(signingMismatch('lixo', DIGEST_B), false);
  assert.equal(signingMismatch(undefined, undefined), false);
});

// ---- "O que mudou" ------------------------------------------------------------------------------

test('extractChangeSummary pega só a seção "O que mudou", como texto simples', () => {
  assert.equal(extractChangeSummary(githubRelease().body), null);
  assert.equal(
    extractChangeSummary(githubRelease({ changes: 'Aviso de atualização dentro do app.' }).body),
    'Aviso de atualização dentro do app.',
  );
  assert.equal(
    extractChangeSummary('## O que mudou\n\n- **Fotos** de progresso.\n- Pesagem semanal;\n* [Login](https://x.y)\n'),
    'Fotos de progresso · Pesagem semanal · Login',
  );
  assert.equal(
    extractChangeSummary('### Novidades:\nLinha um\nlinha dois\n\n## Como instalar\n1. Baixe'),
    'Linha um linha dois',
  );
  assert.equal(extractChangeSummary('## O que mudou\n\n## Como instalar\n\n1. Baixe'), null);
  assert.equal(extractChangeSummary('O que mudou: nada disso é um título'), null);
  assert.equal(extractChangeSummary(null), null);
});

test('o texto das notas nunca leva marcação, HTML nem caracteres de controle', () => {
  const dirty =
    '## O que mudou\n\n<img src=x onerror="alert(1)"> <script>alert(2)</script> `código` ~~riscado~~ ' +
    '![foto](http://x/y.png) nome_de_arquivo _ênfase_ \u202Etexto\u0007 <b>negrito</b>';
  const clean = extractChangeSummary(dirty);
  assert.equal(clean, 'alert(2) código riscado foto nome_de_arquivo ênfase texto negrito');
  assert.doesNotMatch(clean, /[<>`*~]/);
  const invisible = (char) => char.charCodeAt(0) < 0x20 || (char >= '\u202a' && char <= '\u202e');
  assert.deepEqual([...clean].filter(invisible), []);
  assert.equal(toPlainText('a < b'), 'a b');
  assert.equal(toPlainText('x > y'), 'x y');
  assert.equal(toPlainText(undefined), '');
});

test('o texto das notas é cortado numa palavra, com reticências', () => {
  const long = `## O que mudou\n\n${'palavra '.repeat(60)}`;
  const summary = extractChangeSummary(long);
  assert.ok(summary.length <= 160, String(summary.length));
  assert.match(summary, /palavra…$/);
  assert.equal(toPlainText('abcdefghij', 5), 'abcd…');
  assert.equal(toPlainText('curto', 5), 'curto');
});

// ---- Formatação ---------------------------------------------------------------------------------

test('formatSize mostra MB com vírgula e uma casa', () => {
  assert.equal(formatSize(2_153_234), '2,1 MB');
  assert.equal(formatSize(1_048_576), '1,0 MB');
  assert.equal(formatSize(15_728_640), '15,0 MB');
  assert.equal(formatSize(1_288_490_189), '1.228,8 MB');
  assert.equal(formatSize(655_360), '640 kB');
  assert.equal(formatSize(100), '1 kB');
  for (const size of [0, -5, null, undefined, '2153234', 1.5]) assert.equal(formatSize(size), null, String(size));
});

test('checkedLabel diz hoje, ontem ou a data', () => {
  const at = (day, hour, minute) => new Date(2026, 11, day, hour, minute).getTime();
  assert.equal(checkedLabel(at(22, 14, 32), at(22, 18, 0)), 'hoje às 14:32');
  assert.equal(checkedLabel(at(21, 22, 5), at(22, 0, 10)), 'ontem às 22:05');
  assert.equal(checkedLabel(at(18, 9, 0), at(22, 18, 0)), '18/12 às 09:00');
  assert.equal(checkedLabel(null), null);
});

// ---- Erros --------------------------------------------------------------------------------------

test('errorForStatus: 403 e 429 são o limite do GitHub, 404 é repositório sem release', () => {
  const now = Date.UTC(2026, 11, 22, 15, 0);
  const reset = Math.round(now / 1000) + 1800;
  const limited = errorForStatus(403, new Headers({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }), now);
  assert.equal(limited.kind, 'rate_limited');
  assert.equal(limited.status, 403);
  assert.equal(limited.retryAt, reset * 1000);

  const secondary = errorForStatus(429, new Headers({ 'retry-after': '120' }), now);
  assert.equal(secondary.kind, 'rate_limited');
  assert.equal(secondary.retryAt, now + 120_000);

  assert.equal(errorForStatus(403, new Headers(), now).retryAt, null);
  assert.equal(errorForStatus(403, undefined, now).kind, 'rate_limited');
  assert.equal(errorForStatus(404, new Headers(), now).kind, 'not_found');
  assert.equal(errorForStatus(500, new Headers(), now).kind, 'server');
  assert.equal(errorForStatus(502, new Headers(), now).status, 502);
});

test('fetchLatestRelease pede o JSON sem nada que identifique a pessoa', async () => {
  const fetchImpl = fakeFetch(jsonResponse(githubRelease()));
  const json = await fetchLatestRelease({ fetchImpl, apiUrl: API });
  assert.equal(json.tag_name, 'android-v57');
  const [{ url, options }] = fetchImpl.calls;
  assert.equal(url, API);
  assert.equal(options.method, undefined); // GET
  assert.equal(options.body, undefined);
  assert.deepEqual(options.headers, { Accept: 'application/vnd.github+json' });
  assert.equal(options.credentials, 'omit');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.cache, 'no-store');
  assert.ok(options.signal instanceof AbortSignal);
  assert.deepEqual(Object.keys(options).sort(), ['cache', 'credentials', 'headers', 'referrerPolicy', 'signal']);
});

test('privacidade: a consulta é um GET no endereço fixo do repositório, só com o cabeçalho Accept', async () => {
  // Um app instalado com versão e assinatura bem reconhecíveis: nada disso pode sair do aparelho.
  const native = fakeNative({ version: '9.8.7.6543', build: '6543', digest: DIGEST_A });
  const storage = fakeStorage({ 'diet-auth': JSON.stringify({ refreshToken: 'TOKEN-SECRETO', uid: 'UID-DA-CONTA' }) });
  const { store, fetchImpl } = setup({ native, storage });
  await store.check();
  await store.check({ manual: true });
  assert.equal(fetchImpl.calls.length, 2);

  for (const { url, options } of fetchImpl.calls) {
    // O endereço exato, sem parâmetros: nem id do usuário, nem URL do banco, nem versão instalada.
    assert.equal(url, 'https://api.github.com/repos/eduardoaffonsoecon/diet-tracker/releases/latest');
    assert.equal(new URL(url).search, '');
    assert.equal(new URL(url).hash, '');
    // Um único cabeçalho, o Accept: nada de Authorization, de cookie ou de cabeçalho próprio.
    assert.deepEqual(options.headers, { Accept: 'application/vnd.github+json' });
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.method, undefined);
    assert.equal(options.body, undefined);
    const sent = JSON.stringify({ url, ...options, signal: undefined });
    for (const secret of ['9.8.7.6543', '6543', DIGEST_A, 'TOKEN-SECRETO', 'UID-DA-CONTA', 'firebase', 'users/']) {
      assert.equal(sent.includes(secret), false, secret);
    }
  }
});

test('privacidade: o módulo do aviso não conhece o banco, o login nem o id do usuário', () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const imports = (source) => [...source.matchAll(/^import\s[^;]*?from\s+'([^']+)';/gm)].map((match) => match[1]);

  // A regra (este arquivo) só importa o fetch com tempo limite.
  const lib = read('./app-update.js');
  assert.deepEqual(imports(lib), ['./http.js']);
  // Quem cria o estado só lhe entrega a ponte nativa, o repositório e o endereço de teste.
  const glue = read('../components/app-update.js');
  assert.deepEqual(imports(glue).sort(), ['../config.js', '../lib/app-update.js', '../native/index.js', 'react']);
  assert.match(glue, /import \{ UPDATE_API_URL, UPDATE_REPO \} from '\.\.\/config\.js';/);
  for (const source of [lib, glue]) {
    assert.doesNotMatch(source, /USER_ID|FIREBASE_|getIdToken|refreshToken|Authorization|cloud\.js|auth\.js/);
  }
  // O repositório padrão é o do próprio app; o endereço da consulta só muda nos testes.
  const config = read('../config.js');
  assert.match(config, /UPDATE_REPO = import\.meta\.env\.VITE_UPDATE_REPO \|\| 'eduardoaffonsoecon\/diet-tracker';/);
  assert.match(config, /UPDATE_API_URL = import\.meta\.env\.VITE_UPDATE_API_URL \|\| '';/);
});

test('o endereço de teste troca só a consulta: o download continua preso ao repositório', async () => {
  const mockApi = 'http://localhost:9400/__update/releases/latest';
  const { store, fetchImpl, native } = setup({ apiUrl: mockApi });
  await store.check();
  assert.equal(fetchImpl.calls[0].url, mockApi);
  assert.deepEqual(fetchImpl.calls[0].options.headers, { Accept: 'application/vnd.github+json' });
  await store.openDownload();
  assert.deepEqual(native.opened, [apkUrl(57)]);
});

test('sem repositório válido na configuração o aviso fica desligado', async () => {
  for (const repo of [null, '', 'sem-barra', 'https://exemplo.com/a/b']) {
    const { store, fetchImpl } = setup({ repo });
    assert.deepEqual(await store.check({ manual: true }), { status: 'unsupported' });
    assert.equal(store.getState().supported, false);
    assert.equal(fetchImpl.calls.length, 0);
  }
});

test('um release cujo APK aponta para fora do repositório não vira aviso nem é aberto', async () => {
  const outside = (browser_download_url) =>
    githubRelease({ assets: [{ name: APK_ASSET_NAME, state: 'uploaded', size: 1_048_576, browser_download_url }] });
  for (const url of [
    'https://exemplo.com/diet-tracker.apk',
    'https://github.com/outra-pessoa/diet-tracker/releases/download/android-v57/diet-tracker.apk',
    `${DOWNLOADS}android-v57/../../../../outra-pessoa/app/releases/download/v1/diet-tracker.apk`,
    'http://github.com/eduardoaffonsoecon/diet-tracker/releases/download/android-v57/diet-tracker.apk',
  ]) {
    const { store, native } = setup({ fetchImpl: fakeFetch(jsonResponse(outside(url))) });
    assert.equal((await store.check({ manual: true })).status, 'current', url);
    assert.equal(store.getState().update, null);
    assert.equal(await store.openDownload(), false);
    assert.deepEqual(native.opened, []);
  }
});

test('fetchLatestRelease traduz cada falha num UpdateCheckError', async () => {
  const kindOf = async (fetchImpl, timeoutMs = 50) => {
    try {
      await fetchLatestRelease({ fetchImpl, apiUrl: API, timeoutMs });
    } catch (error) {
      assert.ok(error instanceof UpdateCheckError);
      return error.kind;
    }
    return 'ok';
  };
  assert.equal(await kindOf(fakeFetch(new TypeError('Failed to fetch'))), 'offline');
  assert.equal(await kindOf(fakeFetch(jsonResponse({}, { status: 403 }))), 'rate_limited');
  assert.equal(await kindOf(fakeFetch(jsonResponse({}, { status: 429 }))), 'rate_limited');
  assert.equal(await kindOf(fakeFetch(jsonResponse({}, { status: 404 }))), 'not_found');
  assert.equal(await kindOf(fakeFetch(jsonResponse({}, { status: 503 }))), 'server');
  const notJson = {
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => {
      throw new SyntaxError('Unexpected token <');
    },
  };
  assert.equal(await kindOf(fakeFetch(notJson)), 'invalid');
  // Sem resposta dentro do tempo limite.
  const hanging = (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      const keepAlive = setTimeout(() => {}, 60_000);
      signal.addEventListener('abort', () => {
        clearTimeout(keepAlive);
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      });
    });
  assert.equal(await kindOf(hanging, 15), 'timeout');
});

test('updateErrorMessage explica cada erro em português', () => {
  const now = new Date(2026, 11, 22, 15, 0).getTime();
  assert.equal(updateErrorMessage({ error: 'offline' }, now), 'Sem conexão. Tente de novo quando a internet voltar.');
  assert.equal(
    updateErrorMessage({ error: 'timeout' }, now),
    'O GitHub demorou para responder. Tente de novo em instantes.',
  );
  assert.equal(
    updateErrorMessage({ error: 'rate_limited', retryAt: now + 40 * 60 * 1000 }, now),
    'Limite de consultas do GitHub atingido. Tente de novo depois das 15:40.',
  );
  // Sem horário (ou com um horário sem sentido), a espera padrão do limite sem autenticação.
  for (const retryAt of [null, now - 1000, now + 30 * HOUR]) {
    assert.equal(
      updateErrorMessage({ error: 'rate_limited', retryAt }, now),
      'Limite de consultas do GitHub atingido. Tente de novo em cerca de uma hora.',
    );
  }
  assert.equal(updateErrorMessage({ error: 'not_found' }, now), 'Nenhuma versão publicada foi encontrada.');
  assert.equal(
    updateErrorMessage({ status: 'error', error: 'server', httpStatus: 503 }, now),
    'O GitHub respondeu com erro (503). Tente de novo mais tarde.',
  );
  assert.equal(updateErrorMessage({ error: 'server' }, now), 'O GitHub respondeu com erro. Tente de novo mais tarde.');
  assert.equal(
    updateErrorMessage({ error: 'invalid' }, now),
    'Resposta inesperada do GitHub. Tente de novo mais tarde.',
  );
});

// ---- Estado do aviso ----------------------------------------------------------------------------

test('fora do app Android nada é consultado nem mostrado', async () => {
  const { store, fetchImpl } = setup({ native: fakeNative({ isNative: false }) });
  assert.deepEqual(await store.check(), { status: 'unsupported' });
  assert.deepEqual(await store.check({ manual: true }), { status: 'unsupported' });
  const stop = store.start();
  await store.init();
  stop();
  assert.equal(fetchImpl.calls.length, 0);
  assert.equal(store.getState().supported, false);
  assert.equal(store.getState().update, null);
});

test('sem o versionCode instalado não há o que comparar', async () => {
  const { store, fetchImpl } = setup({ native: fakeNative({ build: 'desconhecido' }) });
  assert.deepEqual(await store.check({ manual: true }), { status: 'unsupported' });
  assert.equal(fetchImpl.calls.length, 0);
});

test('a consulta automática encontra a versão nova e avisa os inscritos', async () => {
  const { store, fetchImpl, clock } = setup({ native: fakeNative({ version: '1.0.0.3', build: '3' }) });
  let notified = 0;
  const unsubscribe = store.subscribe(() => notified++);
  const before = store.getState();

  const result = await store.check();
  assert.deepEqual(result, { status: 'available', at: clock.t });
  assert.equal(fetchImpl.calls.length, 1);

  const state = store.getState();
  assert.notEqual(state, before); // objeto novo a cada mudança (useSyncExternalStore)
  assert.equal(state.supported, true);
  assert.deepEqual(state.installed, { version: '1.0.0.3', build: 3, digest: null });
  assert.equal(state.update.build, 57);
  assert.equal(state.update.version, '1.0.0.57');
  assert.equal(state.update.url, apkUrl(57));
  assert.equal(state.update.mismatch, false);
  assert.equal(state.dismissed, false);
  assert.equal(state.checkedAt, clock.t);
  // A consulta automática não mexe no resultado da manual.
  assert.equal(state.result, null);
  assert.equal(state.checking, false);
  assert.ok(notified > 0);

  unsubscribe();
  const count = notified;
  store.dismiss();
  assert.equal(notified, count);
});

test('build instalado igual ou mais novo: nada a avisar', async () => {
  for (const build of ['57', '58', '100']) {
    const { store } = setup({ native: fakeNative({ build }) });
    assert.equal((await store.check()).status, 'current');
    assert.equal(store.getState().update, null);
  }
});

test('a consulta automática roda no máximo uma vez a cada 12 horas', async () => {
  const { store, fetchImpl, clock } = setup();
  assert.equal((await store.check()).status, 'available');
  assert.deepEqual(await store.check(), { status: 'skipped' });
  clock.t += UPDATE_CHECK_INTERVAL_MS - 1;
  assert.deepEqual(await store.check(), { status: 'skipped' });
  assert.equal(fetchImpl.calls.length, 1);
  clock.t += 1;
  assert.equal((await store.check()).status, 'available');
  assert.equal(fetchImpl.calls.length, 2);
});

test('o intervalo fica no localStorage: reabrir o app mostra o aviso sem consultar de novo', async () => {
  const storage = fakeStorage();
  const first = setup({ storage });
  await first.store.check();
  assert.equal(first.fetchImpl.calls.length, 1);
  const saved = JSON.parse(storage.getItem(UPDATE_STORAGE_KEY));
  assert.equal(saved.checkedAt, first.clock.t);
  assert.equal(saved.nextCheckAt, first.clock.t + UPDATE_CHECK_INTERVAL_MS);
  assert.equal(saved.release.build, 57);

  // App reaberto 5 horas depois.
  const second = setup({ storage, start: first.clock.t + 5 * HOUR });
  assert.deepEqual(await second.store.check(), { status: 'skipped' });
  assert.equal(second.fetchImpl.calls.length, 0);
  assert.equal(second.store.getState().update.build, 57);
  assert.equal(second.store.getState().checkedAt, first.clock.t);

  // Depois de instalar o build 57, o aviso guardado deixa de valer.
  const updated = setup({ storage, native: fakeNative({ build: '57' }), start: first.clock.t + 6 * HOUR });
  await updated.store.check();
  assert.equal(updated.fetchImpl.calls.length, 0);
  assert.equal(updated.store.getState().update, null);
});

test('start consulta ao abrir e a cada volta ao app, respeitando o intervalo', async () => {
  const { store, native, fetchImpl, clock } = setup();
  const stop = store.start();
  await store.check(); // espera a consulta do start (uma consulta por vez)
  assert.equal(fetchImpl.calls.length, 1);

  native.resume();
  await store.check();
  assert.equal(fetchImpl.calls.length, 1); // dentro das 12 horas

  clock.t += UPDATE_CHECK_INTERVAL_MS;
  native.resume();
  await store.check();
  assert.equal(fetchImpl.calls.length, 2);

  stop();
  clock.t += UPDATE_CHECK_INTERVAL_MS;
  native.resume();
  await store.init();
  assert.equal(native.resumeListeners.size, 0);
  assert.equal(fetchImpl.calls.length, 2);
});

test('consultas simultâneas viram uma só requisição', async () => {
  const { store, fetchImpl } = setup();
  const results = await Promise.all([store.check(), store.check(), store.check({ manual: true })]);
  assert.equal(fetchImpl.calls.length, 1);
  assert.deepEqual(
    results.map((result) => result.status),
    ['available', 'available', 'available'],
  );
  assert.equal(store.getState().result.status, 'available');
});

test('falha na consulta automática: silêncio, e nova tentativa só depois de 1 hora', async () => {
  const fetchImpl = fakeFetch(new TypeError('Failed to fetch'), jsonResponse(githubRelease()));
  const { store, clock } = setup({ fetchImpl });
  const failed = await store.check();
  assert.equal(failed.status, 'error');
  assert.equal(failed.error, 'offline');
  const state = store.getState();
  assert.equal(state.result, null); // nada para mostrar
  assert.equal(state.update, null);
  assert.equal(state.checkedAt, null);

  clock.t += UPDATE_RETRY_INTERVAL_MS - 1;
  assert.deepEqual(await store.check(), { status: 'skipped' });
  assert.equal(fetchImpl.calls.length, 1);
  clock.t += 1;
  assert.equal((await store.check()).status, 'available');
  assert.equal(fetchImpl.calls.length, 2);
});

test('uma falha não apaga a versão nova que o app já conhecia', async () => {
  const fetchImpl = fakeFetch(jsonResponse(githubRelease()), new TypeError('Failed to fetch'));
  const { store, clock } = setup({ fetchImpl });
  await store.check();
  clock.t += UPDATE_CHECK_INTERVAL_MS;
  assert.equal((await store.check()).status, 'error');
  assert.equal(store.getState().update.build, 57);
  assert.equal(store.getState().checkedAt, clock.t - UPDATE_CHECK_INTERVAL_MS);
});

test('limite do GitHub: a consulta automática espera o horário indicado (no máximo 12 horas)', async () => {
  const limited = (resetIn) => () =>
    jsonResponse(
      { message: 'API rate limit exceeded' },
      { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(resetIn()) } },
    );
  const clockRef = { current: null };
  const inSeconds = (ms) => Math.round((clockRef.current.t + ms) / 1000);

  const first = setup({
    fetchImpl: fakeFetch(
      limited(() => inSeconds(3 * HOUR)),
      jsonResponse(githubRelease()),
    ),
  });
  clockRef.current = first.clock;
  const result = await first.store.check();
  assert.equal(result.error, 'rate_limited');
  assert.equal(result.httpStatus, 403);
  // Como toda falha da consulta automática, não aparece em lugar nenhum.
  assert.equal(first.store.getState().result, null);
  assert.equal(first.store.getState().update, null);
  first.clock.t += 2 * HOUR;
  assert.deepEqual(await first.store.check(), { status: 'skipped' });
  first.clock.t += HOUR;
  assert.equal((await first.store.check()).status, 'available');

  // Um horário absurdo não segura a consulta por mais de 12 horas.
  const second = setup({
    fetchImpl: fakeFetch(
      limited(() => inSeconds(90 * 24 * HOUR)),
      jsonResponse(githubRelease()),
    ),
  });
  clockRef.current = second.clock;
  await second.store.check();
  second.clock.t += UPDATE_CHECK_INTERVAL_MS;
  assert.equal((await second.store.check()).status, 'available');
});

test('relógio do aparelho atrasado: um horário guardado longe no futuro não segura a consulta', async () => {
  const storage = fakeStorage();
  const first = setup({ storage });
  await first.store.check();
  // O relógio voltou dois dias: a próxima consulta estaria a mais de 12 horas.
  const second = setup({ storage, start: first.clock.t - 48 * HOUR });
  assert.equal((await second.store.check()).status, 'available');
  assert.equal(second.fetchImpl.calls.length, 1);
});

test('a consulta manual ignora o intervalo e diz que há versão nova', async () => {
  const { store, fetchImpl, clock } = setup();
  await store.check();
  const seen = [];
  store.subscribe(() => seen.push(store.getState().checking));

  const result = await store.check({ manual: true });
  assert.deepEqual(result, { status: 'available', at: clock.t });
  assert.equal(fetchImpl.calls.length, 2);
  assert.equal(seen[0], true); // "Procurando…" enquanto consulta
  assert.equal(store.getState().checking, false);
  assert.deepEqual(store.getState().result, result);
});

test('a consulta manual diz que a versão instalada já é a mais recente', async () => {
  const { store } = setup({ native: fakeNative({ build: '57' }) });
  const result = await store.check({ manual: true });
  assert.equal(result.status, 'current');
  assert.equal(store.getState().result.status, 'current');
  assert.equal(store.getState().update, null);
});

test('a consulta manual mostra o erro e a seguinte limpa o resultado anterior', async () => {
  const fetchImpl = fakeFetch(
    new TypeError('Failed to fetch'),
    jsonResponse({}, { status: 403, headers: { 'retry-after': '600' } }),
    jsonResponse(githubRelease()),
  );
  const { store, clock } = setup({ fetchImpl });
  assert.equal((await store.check({ manual: true })).error, 'offline');
  assert.equal(store.getState().result.error, 'offline');

  const limited = await store.check({ manual: true });
  assert.equal(limited.error, 'rate_limited');
  assert.equal(limited.retryAt, clock.t + 600_000);
  assert.match(updateErrorMessage(store.getState().result, clock.t), /^Limite de consultas do GitHub atingido/);

  const results = [];
  store.subscribe(() => results.push(store.getState().result));
  assert.equal((await store.check({ manual: true })).status, 'available');
  assert.equal(results[0], null);
});

test('release que não serve (rascunho, outra tag, sem APK) conta como "sem versão nova"', async () => {
  for (const release of [
    githubRelease({ draft: true }),
    githubRelease({ prerelease: true }),
    githubRelease({ tag_name: 'v2.0.0' }),
    githubRelease({ assets: [] }),
  ]) {
    const { store } = setup({ fetchImpl: fakeFetch(jsonResponse(release)) });
    assert.equal((await store.check({ manual: true })).status, 'current');
    assert.equal(store.getState().update, null);
  }
});

test('"Depois" esconde o aviso desse build, inclusive ao reabrir, e ele volta com um build mais novo', async () => {
  const storage = fakeStorage();
  const first = setup({ storage });
  await first.store.check();
  first.store.dismiss();
  assert.equal(first.store.getState().dismissed, true);
  assert.equal(first.store.getState().update.build, 57); // os Ajustes continuam sabendo da versão

  const reopened = setup({ storage, start: first.clock.t + HOUR });
  await reopened.store.check();
  assert.equal(reopened.store.getState().dismissed, true);
  // Nem a consulta manual traz o aviso de volta para o mesmo build.
  await reopened.store.check({ manual: true });
  assert.equal(reopened.store.getState().dismissed, true);

  const newer = setup({
    storage,
    fetchImpl: fakeFetch(jsonResponse(githubRelease({ build: 58 }))),
    start: first.clock.t + 13 * HOUR,
  });
  await newer.store.check();
  assert.equal(newer.store.getState().update.build, 58);
  assert.equal(newer.store.getState().dismissed, false);
});

test('dismiss sem versão nova não faz nada', async () => {
  const storage = fakeStorage();
  const { store } = setup({ storage, native: fakeNative({ build: '57' }) });
  await store.check();
  store.dismiss();
  assert.equal(store.getState().dismissed, false);
  assert.equal(JSON.parse(storage.getItem(UPDATE_STORAGE_KEY)).dismissedBuild, null);
});

test('assinatura diferente da instalada marca o aviso; desconhecida segue o fluxo normal', async () => {
  const withSigning = (signing) => fakeFetch(jsonResponse(githubRelease({ signing })));
  const mismatch = setup({
    native: fakeNative({ digest: DIGEST_A }),
    fetchImpl: withSigning({ mode: 'temporary', digest: DIGEST_B }),
  });
  await mismatch.store.check();
  assert.equal(mismatch.store.getState().installed.digest, DIGEST_A);
  assert.equal(mismatch.store.getState().update.mismatch, true);
  assert.equal(mismatch.store.getState().update.signing.mode, 'temporary');

  const same = setup({
    native: fakeNative({ digest: DIGEST_A.toUpperCase() }),
    fetchImpl: withSigning({ mode: 'release', digest: DIGEST_A }),
  });
  await same.store.check();
  assert.equal(same.store.getState().update.mismatch, false);

  // Sem a assinatura instalada, ou sem a linha nas notas do release.
  const unknownInstalled = setup({ fetchImpl: withSigning({ mode: 'temporary', digest: DIGEST_B }) });
  await unknownInstalled.store.check();
  assert.equal(unknownInstalled.store.getState().update.mismatch, false);
  const unknownRelease = setup({ native: fakeNative({ digest: DIGEST_A }) });
  await unknownRelease.store.check();
  assert.equal(unknownRelease.store.getState().update.mismatch, false);
});

test('falha ao ler a versão ou a assinatura instaladas não derruba o aviso', async () => {
  const native = fakeNative();
  native.getSigningDigest = async () => {
    throw new Error('ponte quebrada');
  };
  const { store } = setup({ native });
  assert.equal((await store.check()).status, 'available');
  assert.equal(store.getState().installed.digest, null);

  const broken = fakeNative();
  broken.getNativeInfo = async () => {
    throw new Error('ponte quebrada');
  };
  assert.deepEqual(await setup({ native: broken }).store.check(), { status: 'unsupported' });
});

test('openDownload abre o APK do release no navegador e marca o cartão como aberto', async () => {
  const { store, native } = setup();
  assert.equal(await store.openDownload(), false); // ainda sem versão nova
  assert.deepEqual(native.opened, []);

  await store.check();
  assert.equal(await store.openDownload(), true);
  assert.deepEqual(native.opened, [apkUrl(57)]);
  assert.equal(store.getState().opened, true);
  assert.equal(store.getState().openFailed, false);

  // Um build mais novo recomeça do aviso, sem os passos do anterior.
  const next = setup({
    fetchImpl: fakeFetch(jsonResponse(githubRelease()), jsonResponse(githubRelease({ build: 58 }))),
  });
  await next.store.check();
  await next.store.openDownload();
  await next.store.check({ manual: true });
  assert.equal(next.store.getState().update.build, 58);
  assert.equal(next.store.getState().opened, false);
});

test('openDownload avisa quando o navegador não abre', async () => {
  const { store, native } = setup({ native: fakeNative({ openFails: true }) });
  await store.check();
  assert.equal(await store.openDownload(), false);
  assert.deepEqual(native.opened, []);
  assert.equal(store.getState().opened, false);
  assert.equal(store.getState().openFailed, true);
});

test('armazenamento bloqueado ou corrompido: o aviso vale para a sessão', async () => {
  const blocked = {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('SecurityError');
    },
  };
  for (const storage of [blocked, null]) {
    const { store, fetchImpl } = setup({ storage });
    assert.equal((await store.check()).status, 'available');
    assert.deepEqual(await store.check(), { status: 'skipped' });
    store.dismiss();
    assert.equal(store.getState().dismissed, true);
    assert.equal(fetchImpl.calls.length, 1);
  }

  const corrupted = fakeStorage({ [UPDATE_STORAGE_KEY]: '{não é json' });
  assert.equal((await setup({ storage: corrupted }).store.check()).status, 'available');
});

test('o que foi guardado no aparelho é validado de novo ao ler', async () => {
  const saved = (release) =>
    fakeStorage({
      [UPDATE_STORAGE_KEY]: JSON.stringify({
        checkedAt: Date.UTC(2026, 11, 22, 14, 0),
        nextCheckAt: Date.UTC(2026, 11, 23, 2, 0),
        dismissedBuild: 'x',
        release,
      }),
    });
  const good = {
    build: 57,
    url: apkUrl(57),
    version: '1.0.0.57',
    size: 2_153_234,
    notes: '<b>Novo</b> aviso',
    signing: { mode: 'x', digest: DIGEST_A.toUpperCase() },
  };

  const { store, fetchImpl } = setup({ storage: saved(good) });
  await store.check();
  assert.equal(fetchImpl.calls.length, 0);
  assert.deepEqual(store.getState().update, {
    build: 57,
    tag: 'android-v57',
    version: '1.0.0.57',
    url: apkUrl(57),
    size: 2_153_234,
    notes: 'Novo aviso',
    signing: { mode: null, digest: DIGEST_A },
    mismatch: false,
  });
  assert.equal(store.getState().dismissed, false);

  // Link fora do repositório ou build inválido: o release guardado é descartado.
  const elsewhere = 'https://github.com/outra-pessoa/diet-tracker/releases/download/android-v57/diet-tracker.apk';
  for (const release of [
    { ...good, url: 'https://exemplo.com/diet-tracker.apk' },
    { ...good, url: elsewhere },
    { ...good, build: '57' },
    'x',
  ]) {
    const other = setup({ storage: saved(release) });
    await other.store.check();
    assert.equal(other.store.getState().update, null);
  }
});
