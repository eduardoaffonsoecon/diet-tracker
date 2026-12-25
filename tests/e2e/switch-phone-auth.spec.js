import { zipSync } from '../../src/lib/zip.js';
import {
  ACCOUNT,
  MOCK,
  appIsOpen,
  authMock,
  expect,
  loginIsOpen,
  mock,
  signIn,
  submitLogin,
  test,
} from './auth-fixtures.js';
import { openSettingsPage } from './fixtures.js';
import { fakeAndroid } from './native-fake.js';
import { makeJpeg, storedPhotos } from './photos-helpers.js';

// "Os dados não somem" no build com login: as boas-vindas de um aparelho novo ("Seus dados
// voltaram"), a ordem delas com a pergunta da digital, e o painel "Seus dados" com uma conta.

const ENTRIES = `${MOCK}/users/teste/entries.json`;
const welcome = (page) => page.getByRole('dialog', { name: 'Seus dados voltaram' });
const offer = (page) => page.getByRole('dialog', { name: 'Abrir com a digital?' });
const steps = (page) => page.locator('[data-first-steps]');
const panel = (page) => page.locator('[data-safety]');
const row = (page, id) => panel(page).locator(`[data-safety-row="${id}"]`);
const sheet = (page) => page.getByRole('dialog', { name: 'Trocar de celular' });
const synced = (page) => page.getByRole('button', { name: /^Sincronizado/ });
// Fechar uma folha desfaz a entrada dela no histórico (back-stack.js); recarregar antes disso
// aborta a navegação.
const closeWelcome = async (page) => {
  await welcome(page).getByRole('button', { name: 'Agora não' }).click();
  await expect(welcome(page)).toHaveCount(0);
  await page.waitForFunction(() => (window.history.state?.backDepth ?? 0) === 0);
};
const seen = (page) => page.evaluate(() => localStorage.getItem('diet-welcome-back'));
const toast = (page, text) => page.getByRole('status').filter({ hasText: text });

// Entra sem esperar pelo app: logo depois do login pode haver uma folha por cima dele.
const enter = async (page) => {
  await page.goto('/');
  await submitLogin(page);
};

// "44 dias registrados, desde novembro de 2026.", a partir do que está na nuvem.
async function cloudSummary() {
  const dates = Object.values(await mock.entries()).map((entry) => entry.date);
  const first = dates.reduce((a, b) => (a < b ? a : b));
  const month = new Date(`${first}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return `${dates.length} dias registrados, desde ${month}.`;
}

test.describe('num aparelho novo', () => {
  test.use({ welcomeBack: true });

  test('a nuvem trouxe os registros: "Seus dados voltaram", uma vez só', async ({ page }) => {
    await enter(page);
    await expect(welcome(page)).toBeVisible();
    await expect(welcome(page)).toHaveAccessibleDescription(await cloudSummary());
    await expect(welcome(page)).toContainText('Registros, passos, batimentos e metas vieram da sua conta.');
    // Este aparelho não tem fotos nem registro privado: a folha oferece trazê-los.
    await expect(welcome(page)).toContainText(
      'As fotos e o registro privado não ficam nela: traga do backup que você guardou.',
    );
    await expect(welcome(page).getByRole('button')).toHaveText(['Trazer fotos e registro privado', 'Agora não']);
    await expect(welcome(page).getByRole('button', { name: 'Trazer fotos e registro privado' })).toBeFocused();
    for (const button of await welcome(page).getByRole('button').all()) {
      expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }

    await welcome(page).getByRole('button', { name: 'Agora não' }).click();
    await expect(welcome(page)).toHaveCount(0);
    await appIsOpen(page);
    await expect(page.locator('main [data-page-title]')).toBeFocused();
    expect(await seen(page)).toBe('seen');

    // Reabrir o app, ou sair e entrar de novo, não repete as boas-vindas.
    await page.reload();
    await expect(synced(page)).toBeVisible();
    await expect(welcome(page)).toHaveCount(0);
    await openSettingsPage(page, 'conta');
    await page.getByRole('button', { name: 'Sair', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Sair' }).click();
    await loginIsOpen(page);
    await submitLogin(page);
    await expect(synced(page)).toBeVisible(); // a nuvem já respondeu: é quando a folha apareceria
    await expect(welcome(page)).toHaveCount(0);
  });

  test('"Trazer fotos e registro privado" abre Ajustes já no arquivo de backup', async ({ page }) => {
    await enter(page);
    await expect(welcome(page)).toBeVisible();
    const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
    const photo = new Uint8Array(await makeJpeg(page, { label: 'frente' }));

    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      welcome(page).getByRole('button', { name: 'Trazer fotos e registro privado' }).click(),
    ]);
    await expect(welcome(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'Backup e fotos' })).toBeVisible();
    expect(await seen(page)).toBe('seen');

    // O arquivo escolhido segue o caminho de sempre: a prévia e a importação.
    await chooser.setFiles({
      name: 'backup.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(zipSync([{ name: `${today}_frente.jpg`, data: photo }])),
    });
    const dialog = page.getByRole('dialog', { name: 'Importar backup' });
    await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
    await expect(toast(page, 'Backup importado: 1 foto')).toBeVisible();
    expect(Object.keys(await storedPhotos(page))).toEqual([`${today}|front`]);
    // Com uma foto só aqui, o painel passa a pedir uma cópia dela.
    await expect(row(page, 'device')).toHaveAttribute('data-tone', 'warn');
  });

  test('conta nova e vazia: nada de boas-vindas, nem depois do primeiro registro', async ({ page }) => {
    await authMock.unlock();
    await fetch(ENTRIES, { method: 'DELETE' });
    await authMock.lock();
    await signIn(page);
    await expect(page.getByText('Novo registro').first()).toBeVisible();
    await expect(welcome(page)).toHaveCount(0);
    // A decisão fica gravada: o primeiro registro feito aqui não é um dado que "voltou".
    await expect.poll(() => seen(page)).toBe('seen');
    await page.getByRole('button', { name: 'Escapei', exact: true }).click();
    await page.getByRole('button', { name: 'Salvar registro' }).click();
    await expect(toast(page, 'Registro salvo')).toBeVisible();
    await expect(welcome(page)).toHaveCount(0);
    await page.reload();
    await appIsOpen(page);
    await expect(page.getByRole('button', { name: 'Escapei', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(welcome(page)).toHaveCount(0);
  });

  test('sem conexão na primeira abertura, as boas-vindas esperam a nuvem responder', async ({ page }) => {
    await enter(page);
    await closeWelcome(page);
    await appIsOpen(page);
    // Como um aparelho novo que entra e perde a conexão antes de carregar: nada de festa sem dados.
    await page.evaluate(() => {
      for (const key of ['diet-welcome-back', 'diet-synced-once', 'diet-entries']) localStorage.removeItem(key);
    });
    await mock.offline(true);
    await page.reload();
    await expect(page.getByRole('button', { name: /Offline/ })).toBeVisible();
    await expect(welcome(page)).toHaveCount(0);
    expect(await seen(page)).toBeNull();
    await mock.offline(false);
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(welcome(page)).toBeVisible();
  });

  test('app Android: primeiro a pergunta da digital, depois as boas-vindas, e o cartão continua lá', async ({
    page,
  }) => {
    await fakeAndroid(page);
    await enter(page);
    await expect(offer(page)).toBeVisible();
    // Uma folha por vez: enquanto a pergunta está na tela, as boas-vindas esperam.
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(welcome(page)).toHaveCount(0);
    expect(await seen(page)).toBeNull();

    await offer(page).getByRole('button', { name: 'Agora não' }).click();
    await expect(offer(page)).toHaveCount(0);
    await expect(welcome(page)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(welcome(page)).toHaveAccessibleDescription(await cloudSummary());

    await welcome(page).getByRole('button', { name: 'Agora não' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('main [data-page-title]')).toBeFocused();
    // O cartão dos primeiros passos não foi atropelado por nenhuma das duas folhas.
    await expect(steps(page)).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('diet-lock-offer'))).toBe('1');
  });

  test('app Android sem bloqueio de tela: sem pergunta da digital, as boas-vindas vêm direto', async ({ page }) => {
    await fakeAndroid(page, { deviceLock: { available: false, reason: 'no_screen_lock' } });
    await enter(page);
    await expect(welcome(page)).toBeVisible();
    await expect(offer(page)).toHaveCount(0);
  });

  test('em 320 px, a folha de boas-vindas cabe sem rolagem lateral', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await enter(page);
    await expect(welcome(page)).toBeVisible();
    expect(await welcome(page).evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth)).toBeLessThanOrEqual(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    ).toBeLessThanOrEqual(0);
  });
});

test.describe('aparelho que já usava o app', () => {
  test.use({ welcomeBack: true });

  test('sem a marca das boas-vindas, ao atualizar o app a folha não aparece', async ({ page }) => {
    await page.goto('/');
    await submitLogin(page);
    await expect(welcome(page)).toBeVisible();
    await closeWelcome(page);
    // Como num aparelho que já usava o app antes de a folha existir: sem a marca, mas com os
    // registros já carregados uma vez. Não é um aparelho novo.
    await page.evaluate(() => localStorage.removeItem('diet-welcome-back'));
    await page.reload();
    await expect(synced(page)).toBeVisible();
    await expect(welcome(page)).toHaveCount(0);
    expect(await seen(page)).toBeNull();
  });
});

test('com a conta: "Na nuvem, na sua conta", e a troca de celular mostra o e-mail', async ({ page }) => {
  await signIn(page);
  const total = Object.keys(await mock.entries()).length;
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const menuRow = page.locator('[data-settings-row="backup"]');
  await expect(menuRow).toHaveAccessibleDescription('Tudo guardado na nuvem');
  await menuRow.click();

  await expect(row(page, 'cloud').locator('[data-safety-place]')).toHaveText('Na nuvem, na sua conta');
  await expect(row(page, 'cloud').locator('[data-safety-detail]')).toHaveText('Tudo enviado');
  await expect(row(page, 'cloud')).toHaveAttribute('data-tone', 'good');

  await panel(page).locator('[data-switch-phone]').click();
  await expect(sheet(page).locator('[data-new-phone-steps] > li')).toHaveText([
    /Instale o Áureo/,
    new RegExp(`Entre com a mesma conta.*${ACCOUNT.email.replace('.', '\\.')}`),
    /Traga as fotos/,
  ]);
  await sheet(page).locator('[data-prepare-switch]').click();
  await expect(sheet(page).locator('[data-prep-item="cloud"]')).toContainText(
    `Na nuvem, na sua conta: ${total} dias registrados`,
  );
  await expect(sheet(page).locator('[data-prep-verdict]')).toHaveText('Pronto. Pode trocar de celular.');
});

test('banco recusando a conta: o painel avisa em vermelho e leva à página Conta', async ({ page }) => {
  await signIn(page);
  await authMock.lock('uidDeOutraPessoa');
  await page.getByRole('button', { name: 'Escapei', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.locator('[data-access-banner]')).toBeVisible();

  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const menuRow = page.locator('[data-settings-row="backup"]');
  await expect(menuRow).toHaveAccessibleDescription('O banco recusou o acesso desta conta');
  await expect(menuRow).toHaveAttribute('data-tone', 'error');
  await menuRow.click();
  await expect(row(page, 'cloud').locator('[data-safety-place]')).toHaveText('O banco recusou o acesso desta conta');
  await expect(row(page, 'cloud').locator('[data-safety-detail]')).toHaveText('1 alteração guardada só neste aparelho');
  await expect(row(page, 'cloud')).toHaveAttribute('data-tone', 'error');

  // A troca de celular não dá a nuvem por certa, e o arquivo leva o que ficou aqui.
  await panel(page).locator('[data-switch-phone]').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    sheet(page).locator('[data-prepare-switch]').click(),
  ]);
  expect(download.suggestedFilename()).toContain('diet-tracker-backup');
  await expect(sheet(page).locator('[data-prep-item="cloud"]')).toContainText(
    'O banco recusou o acesso desta conta. Veja em Ajustes, na página Conta. O backup que você guardou leva tudo.',
  );
  await sheet(page).getByRole('button', { name: 'Fechar' }).click();

  await row(page, 'cloud').getByRole('button', { name: 'Abrir Conta' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Conta' })).toBeFocused();
});
