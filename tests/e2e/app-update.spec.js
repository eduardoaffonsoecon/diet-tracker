import { test, expect, openApp, UPDATE_API } from './fixtures.js';
import { fakeAndroid } from './native-fake.js';

// Aviso de atualização do app Android (src/lib/app-update.js). O app de teste consulta UPDATE_API
// no lugar do GitHub (playwright.config.js) e cada teste responde ali com page.route; os links de
// download são os do repositório do app, mas nunca são abertos: o app simulado só os anota.

const REPO = 'eduardoaffonsoecon/diet-tracker';
const apkUrl = (build) => `https://github.com/${REPO}/releases/download/android-v${build}/diet-tracker.apk`;
const DIGEST_INSTALLED = 'a1'.repeat(32);
const DIGEST_OTHER = 'b2'.repeat(32);
const INSTALLED = { version: '1.0.0.56', build: '56' };

const signingLine = (mode, digest) => `<!-- diet-tracker-signing: mode=${mode} cert-sha256=${digest} -->`;

// O JSON de /releases/latest, no formato que o workflow do APK publica.
function release({ build = 57, size = 2_153_234, changes, signing, url = apkUrl(build) } = {}) {
  const notes = [
    `App Android do Diet Tracker, versão 1.0.0.${build} (build ${build}, commit 4c046c4).`,
    ...(changes ? ['## O que mudou', changes] : []),
    '## Como instalar',
    '1. No celular, baixe o arquivo.',
    '## Atualizações',
    'Instale por cima da versão anterior: os dados e as permissões continuam.',
    ...(signing ? [signing] : []),
  ];
  return {
    tag_name: `android-v${build}`,
    name: `Diet Tracker Android 1.0.0.${build}`,
    draft: false,
    prerelease: false,
    body: notes.join('\n\n'),
    assets: [{ name: 'diet-tracker.apk', state: 'uploaded', size, browser_download_url: url }],
  };
}

// Responde à consulta com `reply()` a cada vez: um JSON, { status, headers } ou 'abort' (sem rede).
// Devolve as requisições recebidas.
async function serveUpdate(page, reply) {
  const requests = [];
  await page.route(UPDATE_API, async (route) => {
    requests.push(route.request());
    const answer = await reply();
    if (answer === 'abort') return route.abort('internetdisconnected');
    const cors = { 'access-control-allow-origin': '*' };
    if (answer.status) {
      return route.fulfill({ status: answer.status, headers: { ...cors, ...answer.headers }, json: {} });
    }
    return route.fulfill({ headers: cors, json: answer });
  });
  return requests;
}

const card = (page) => page.getByRole('region', { name: 'Nova versão disponível' });
const openedUrls = (page) => page.evaluate(() => window.__native.openedUrls);

async function openSettings(page) {
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible();
}

async function openRegister(page) {
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(page.getByLabel('Anotação do dia')).toBeVisible();
}

const savedUpdate = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('diet-app-update')));

// "12 horas depois": zera o horário da próxima consulta automática e traz o app de volta à tela.
// Antes, espera a consulta anterior terminar (o horário da próxima já está guardado).
async function resumeLater(page) {
  await expect.poll(async () => (await savedUpdate(page))?.nextCheckAt ?? 0).toBeGreaterThan(0);
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('diet-app-update'));
    localStorage.setItem('diet-app-update', JSON.stringify({ ...saved, nextCheckAt: 0 }));
    window.__native.resume();
  });
}

test.describe('aviso de atualização no app Android', () => {
  test('o aviso aparece no Registrar quando sai um build mais novo', async ({ page }) => {
    await fakeAndroid(page, { info: INSTALLED });
    const requests = await serveUpdate(page, () =>
      release({ changes: 'Aviso de atualização **dentro do app** e fotos de progresso (#12)' }),
    );
    await openApp(page);

    await expect(card(page)).toBeVisible();
    await expect(card(page).getByRole('heading', { level: 2, name: 'Nova versão disponível' })).toBeVisible();
    await expect(card(page)).toContainText('Versão 1.0.0.57 · 2,1 MB');
    await expect(card(page)).toContainText(
      'O que mudou: Aviso de atualização dentro do app e fotos de progresso (#12)',
    );
    await expect(card(page)).toContainText(
      'O Android pede a sua confirmação antes de instalar e recusa um APK assinado com outra chave.',
    );
    await expect(card(page).getByRole('button', { name: 'Atualizar' })).toBeVisible();
    await expect(card(page).getByRole('button', { name: 'Depois' })).toBeVisible();
    // Sem aviso de desinstalação (as assinaturas não são conhecidas) e sem os passos antes do toque.
    await expect(card(page)).not.toContainText('Desinstale');
    await expect(card(page).getByRole('list', { name: 'Como instalar' })).toHaveCount(0);
    // O aviso chega depois da consulta: fica numa região anunciada com calma pelo leitor de tela.
    await expect(page.locator('[aria-live="polite"]').filter({ has: card(page) })).toHaveCount(1);
    // Alvos de toque de pelo menos 44 px.
    for (const name of ['Atualizar', 'Depois']) {
      const box = await card(page).getByRole('button', { name }).boundingBox();
      expect(Math.round(box.height), name).toBeGreaterThanOrEqual(44);
      expect(Math.round(box.width), name).toBeGreaterThanOrEqual(44);
    }

    // Uma consulta só, sem nada da pessoa: o endereço exato, sem login, cookie ou referrer.
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request.method()).toBe('GET');
    expect(request.url()).toBe(UPDATE_API);
    const headers = await request.allHeaders();
    expect(headers.accept).toBe('application/vnd.github+json');
    for (const name of ['authorization', 'cookie', 'referer']) expect(headers[name], name).toBeUndefined();
    expect(Object.keys(headers).filter((name) => name.startsWith('x-'))).toEqual([]);
  });

  test('"Depois" esconde o aviso mesmo depois de reabrir, e ele volta com um build mais novo', async ({ page }) => {
    await fakeAndroid(page, { info: INSTALLED });
    let latest = release({ build: 57 });
    const requests = await serveUpdate(page, () => latest);
    await openApp(page);
    await expect(card(page)).toContainText('Versão 1.0.0.57');

    await card(page).getByRole('button', { name: 'Depois' }).click();
    await expect(card(page)).toHaveCount(0);

    // Reabrir o app: o aviso continua dispensado, e a consulta nem se repete (uma a cada 12 horas).
    await page.reload();
    await expect(page.getByRole('button', { name: /Sincronizar agora/ })).toBeVisible();
    await expect(page.getByLabel('Anotação do dia')).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    expect(requests).toHaveLength(1);

    // Em Ajustes, quem vai procurar ainda encontra a versão dispensada, sem o "Depois".
    await openSettings(page);
    await expect(page.getByRole('button', { name: 'Procurar atualização' })).toContainText(
      'Nova versão disponível: 1.0.0.57 · 2,1 MB',
    );
    await expect(card(page).getByRole('button', { name: 'Atualizar' })).toBeVisible();
    await expect(card(page).getByRole('button', { name: 'Depois' })).toHaveCount(0);
    await openRegister(page);
    await expect(card(page)).toHaveCount(0);

    // Passadas as 12 horas, a mesma versão continua dispensada ao voltar para o app…
    await resumeLater(page);
    await expect.poll(() => requests.length).toBe(2);
    await expect(card(page)).toHaveCount(0);

    // …e o aviso volta quando sai um build mais novo.
    latest = release({ build: 58 });
    await resumeLater(page);
    await expect(card(page)).toContainText('Versão 1.0.0.58');
    expect(requests).toHaveLength(3);
  });

  test('"Atualizar" abre o download do APK no navegador e mostra os passos', async ({ page }) => {
    await fakeAndroid(page, { info: INSTALLED, signingDigest: DIGEST_INSTALLED });
    // A mesma assinatura do app instalado: instala por cima, sem aviso de desinstalação.
    await serveUpdate(page, () => release({ signing: signingLine('release', DIGEST_INSTALLED) }));
    await openApp(page);

    await card(page).getByRole('button', { name: 'Atualizar' }).click();
    const steps = card(page).getByRole('list', { name: 'Como instalar' }).getByRole('listitem');
    await expect(steps).toHaveText([
      /O download abre no navegador\./,
      /Toque no arquivo baixado \(diet-tracker\.apk\)\./,
      /Confirme a instalação quando o Android perguntar\./,
    ]);
    expect(await openedUrls(page)).toEqual([apkUrl(57)]);
    await expect(card(page)).not.toContainText('Desinstale');

    // O download pode ser repetido; "Depois" continua à mão.
    await card(page).getByRole('button', { name: 'Baixar de novo' }).click();
    await expect.poll(() => openedUrls(page)).toEqual([apkUrl(57), apkUrl(57)]);
    await expect(card(page).getByRole('button', { name: 'Atualizar' })).toHaveCount(0);
    await expect(card(page).getByRole('button', { name: 'Depois' })).toBeVisible();
  });

  test('sem navegador para abrir, o aviso diz onde baixar o arquivo', async ({ page }) => {
    await fakeAndroid(page, { info: INSTALLED, openUrlFails: true });
    await serveUpdate(page, () => release());
    await openApp(page);

    await card(page).getByRole('button', { name: 'Atualizar' }).click();
    await expect(card(page)).toContainText('Não foi possível abrir o navegador.');
    await expect(card(page).getByRole('list', { name: 'Como instalar' })).toHaveCount(0);
    await expect(card(page).getByRole('button', { name: 'Atualizar' })).toBeVisible();
    expect(await openedUrls(page)).toEqual([]);
  });

  test('assinatura diferente da instalada: o aviso manda desinstalar antes', async ({ page }) => {
    await fakeAndroid(page, { info: INSTALLED, signingDigest: DIGEST_INSTALLED });
    await serveUpdate(page, () => release({ signing: signingLine('temporary', DIGEST_OTHER) }));
    await openApp(page);

    await expect(card(page)).toContainText('Desinstale o app atual antes de instalar.');
    await expect(card(page)).toContainText('Os registros sincronizados ficam na nuvem');
    await expect(card(page)).toContainText(
      'faça antes o backup completo em Ajustes → Dados e guarde o arquivo fora do aparelho.',
    );
    await expect(card(page)).toContainText('Chave temporária');

    await card(page).getByRole('button', { name: 'Atualizar' }).click();
    await expect(card(page).getByRole('list', { name: 'Como instalar' }).getByRole('listitem')).toHaveText([
      /O download abre no navegador\./,
      /Desinstale o Diet Tracker atual\./,
      /Toque no arquivo baixado \(diet-tracker\.apk\)\./,
      /Confirme a instalação quando o Android perguntar\./,
    ]);
    expect(await openedUrls(page)).toEqual([apkUrl(57)]);
  });

  test('assinatura desconhecida de um dos lados: o fluxo normal, sem aviso de desinstalação', async ({ page }) => {
    // O app instalado não informa a assinatura; o release informa.
    await fakeAndroid(page, { info: INSTALLED, signingDigest: null });
    await serveUpdate(page, () => release({ signing: signingLine('release', DIGEST_OTHER) }));
    await openApp(page);
    await expect(card(page)).toContainText('Versão 1.0.0.57');
    await expect(card(page)).not.toContainText('Desinstale');
  });

  test('um APK de fora do repositório do app não vira aviso', async ({ page }) => {
    await fakeAndroid(page, { info: INSTALLED });
    let latest = release({ url: 'https://exemplo.com/diet-tracker.apk' });
    const requests = await serveUpdate(page, () => latest);
    await openApp(page);
    await expect.poll(() => requests.length).toBe(1);
    await expect(card(page)).toHaveCount(0);

    // Nem o de outro repositório do GitHub, mesmo com a tag e o nome certos.
    latest = release({
      url: 'https://github.com/outra-pessoa/diet-tracker/releases/download/android-v57/diet-tracker.apk',
    });
    await openSettings(page);
    await page.getByRole('button', { name: 'Procurar atualização' }).click();
    await expect(page.getByRole('button', { name: 'Procurar atualização' })).toContainText(
      'Você já está na versão mais recente',
    );
    await expect(card(page)).toHaveCount(0);
    expect(requests).toHaveLength(2);
  });

  test('a consulta automática que falha fica em silêncio', async ({ page }) => {
    await fakeAndroid(page, { info: INSTALLED });
    const reset = String(Math.floor(Date.now() / 1000) + 1800);
    const requests = await serveUpdate(page, () => ({
      status: 403,
      headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset },
    }));
    await openApp(page);
    await expect.poll(() => requests.length).toBe(1);
    await expect(card(page)).toHaveCount(0);
    await expect(page.getByText(/Limite de consultas|Sem conexão|GitHub/)).toHaveCount(0);

    // Nem em Ajustes: a linha continua neutra até a pessoa pedir a consulta.
    await openSettings(page);
    const row = page.getByRole('button', { name: 'Procurar atualização' });
    await expect(row).toContainText('Confere se saiu uma versão mais nova');
    await expect(page.getByText(/Limite de consultas/)).toHaveCount(0);
    // E a falha não dispara outra consulta ao voltar para o app logo depois.
    await page.evaluate(() => window.__native.resume());
    await openRegister(page);
    expect(requests).toHaveLength(1);
  });
});

test.describe('Ajustes → Procurar atualização', () => {
  test('mostra a versão instalada e avisa que o app já está na versão mais recente', async ({ page }) => {
    await fakeAndroid(page, { info: INSTALLED });
    let hold;
    const held = new Promise((resolve) => (hold = resolve));
    let manual = false;
    const requests = await serveUpdate(page, async () => {
      if (manual) await held;
      return release({ build: 56 });
    });
    await openApp(page);
    await expect.poll(() => requests.length).toBe(1);
    await expect(card(page)).toHaveCount(0);

    await openSettings(page);
    const about = page.getByRole('region', { name: 'Sobre' });
    await expect(about).toContainText('Versão do app');
    await expect(about).toContainText('Diet Tracker · build 56');
    await expect(about).toContainText('1.0.0.56');
    const row = page.getByRole('button', { name: 'Procurar atualização' });
    await expect(row).toContainText(/Última consulta: hoje às \d{2}:\d{2}/);
    expect(Math.round((await row.boundingBox()).height)).toBeGreaterThanOrEqual(44);

    // Durante a consulta: "Procurando…", e um segundo toque não dispara outra.
    manual = true;
    await row.click();
    await expect(row).toContainText('Procurando…');
    await expect(row).toHaveAttribute('aria-disabled', 'true');
    // force: o Playwright esperaria o botão deixar de estar aria-disabled; o dedo não espera.
    await row.click({ force: true });
    await expect(row).toContainText('Procurando…');
    expect(requests).toHaveLength(2);
    hold();

    await expect(row).toContainText('Você já está na versão mais recente');
    await expect(row).toHaveAttribute('aria-disabled', 'false');
    await expect(about.getByRole('status')).toHaveText('Você já está na versão mais recente');
    await expect(card(page)).toHaveCount(0);
    expect(requests).toHaveLength(2);
  });

  test('encontra a versão nova e oferece o download ali mesmo', async ({ page }) => {
    await fakeAndroid(page, { info: INSTALLED });
    let latest = release({ build: 56 });
    await serveUpdate(page, () => latest);
    await openApp(page);
    await openSettings(page);
    const row = page.getByRole('button', { name: 'Procurar atualização' });
    await expect(row).toContainText(/Última consulta/);

    // A consulta manual ignora o intervalo de 12 horas.
    latest = release({ build: 57, size: 3_460_300 });
    await row.click();
    await expect(row).toContainText('Nova versão disponível: 1.0.0.57 · 3,3 MB');
    await expect(page.getByRole('region', { name: 'Sobre' }).getByRole('status')).toHaveText(
      'Nova versão disponível: 1.0.0.57 · 3,3 MB',
    );
    await expect(card(page)).toBeInViewport();
    await expect(card(page).getByRole('heading', { level: 4, name: 'Nova versão disponível' })).toBeVisible();

    await card(page).getByRole('button', { name: 'Atualizar' }).click();
    await expect(card(page).getByRole('list', { name: 'Como instalar' })).toBeVisible();
    expect(await openedUrls(page)).toEqual([apkUrl(57)]);

    // O mesmo aviso está no Registrar.
    await openRegister(page);
    await expect(card(page)).toContainText('Versão 1.0.0.57 · 3,3 MB');
  });

  test('explica o erro: limite do GitHub, GitHub fora do ar e sem conexão', async ({ page }) => {
    await fakeAndroid(page, { info: INSTALLED });
    let answer = release({ build: 56 });
    await serveUpdate(page, () => answer);
    await openApp(page);
    await openSettings(page);
    const row = page.getByRole('button', { name: 'Procurar atualização' });
    const status = page.getByRole('region', { name: 'Sobre' }).getByRole('status');
    await expect(row).toContainText(/Última consulta/);

    answer = { status: 403, headers: { 'x-ratelimit-remaining': '0' } };
    await row.click();
    await expect(row).toContainText('Limite de consultas do GitHub atingido. Tente de novo em cerca de uma hora.');
    await expect(status).toHaveText('Limite de consultas do GitHub atingido. Tente de novo em cerca de uma hora.');

    answer = { status: 503 };
    await row.click();
    await expect(row).toContainText('O GitHub respondeu com erro (503). Tente de novo mais tarde.');

    answer = 'abort';
    await row.click();
    await expect(row).toContainText('Sem conexão. Tente de novo quando a internet voltar.');
    await expect(card(page)).toHaveCount(0);

    // Depois do erro, a consulta seguinte funciona normalmente.
    answer = release({ build: 57 });
    await row.click();
    await expect(row).toContainText('Nova versão disponível: 1.0.0.57 · 2,1 MB');
    await expect(card(page)).toBeVisible();
  });
});

test.describe('no site', () => {
  test('não há aviso nem consulta: só a versão do site em Ajustes', async ({ page }) => {
    const requests = await serveUpdate(page, () => release({ build: 999 }));
    const elsewhere = [];
    page.on('request', (request) => {
      if (/__update|api\.github\.com|releases\/latest/.test(request.url())) elsewhere.push(request.url());
    });
    await openApp(page);
    await expect(card(page)).toHaveCount(0);

    await openSettings(page);
    const about = page.getByRole('region', { name: 'Sobre' });
    await expect(about).toContainText('Versão do app');
    await expect(about).not.toContainText('build');
    await expect(page.getByRole('button', { name: 'Procurar atualização' })).toHaveCount(0);
    await expect(card(page)).toHaveCount(0);

    await openRegister(page);
    await expect(card(page)).toHaveCount(0);
    expect(requests).toHaveLength(0);
    expect(elsewhere).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('diet-app-update'))).toBeNull();
  });
});
