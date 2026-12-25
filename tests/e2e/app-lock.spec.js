import { expect, openApp, openReportTab, openSettingsPage, test } from './fixtures.js';
import { fakeAndroid, nativeState } from './native-fake.js';
import { addDays, seedPhotos, todayIn } from './photos-helpers.js';

// Bloqueio do app (digital, rosto ou bloqueio de tela do celular), só no app Android. O Android é
// simulado por native-fake.js: `deviceLock` diz se o aparelho tem como confirmar, `auth` é a fila de
// respostas dos próximos avisos do sistema e pause()/resume() fazem o app sair da tela e voltar.
// O tempo fora do app é o do relógio do Playwright.

const PREFS_KEY = 'diet-app-lock';
const NO_SCREEN_LOCK = { available: false, reason: 'no_screen_lock' };
const MINUTE = 60_000;

const lockScreen = (page) => page.getByRole('dialog', { name: 'Áureo bloqueado' });
const unlockButton = (page) => page.getByRole('button', { name: 'Desbloquear' });
const lockStatus = (page) => lockScreen(page).getByRole('status');
const cover = (page) => page.locator('dialog[data-app-lock-screen]');
const syncButton = (page) => page.getByRole('button', { name: /Sincronizar agora/ });
const security = (page) => page.getByRole('group', { name: 'Bloqueio do app' });
const lockSwitch = (page) => security(page).getByRole('switch', { name: 'Bloquear o app' });
const recentsSwitch = (page) => security(page).getByRole('switch', { name: 'Ocultar nos apps recentes' });
const relock = (page) => security(page).getByRole('radiogroup', { name: 'Bloquear de novo' });
const toast = (page, text) => page.getByRole('status').filter({ hasText: text });
const savedPrefs = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), PREFS_KEY);
const secureCalls = async (page) =>
  (await nativeState(page)).calls.filter((call) => call.startsWith('setSecureScreen'));
const prompts = async (page) => (await nativeState(page)).authPrompts.map((prompt) => prompt.title);
const answerAuth = (page, answer = 'success') => page.evaluate((value) => window.__native.answerAuth(value), answer);
const pauseApp = (page) => page.evaluate(() => window.__native.pause());
const resumeApp = (page) => page.evaluate(() => window.__native.resume());

// O bloqueio já ligado neste aparelho, como se a pessoa o tivesse ligado antes. Só vale na primeira
// carga da aba: depois de recarregar, vale o que o app guardou.
const lockEnabled = (page, prefs = {}) =>
  page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem('lock-seeded')) return;
      sessionStorage.setItem('lock-seeded', '1');
      localStorage.setItem(key, value);
    },
    [PREFS_KEY, JSON.stringify({ enabled: true, relock: '1m', hideInRecents: true, ...prefs })],
  );

async function openSettings(page) {
  await openSettingsPage(page, 'seguranca');
}

// Fica fora do app por `ms` e volta.
async function away(page, ms) {
  await pauseApp(page);
  await page.clock.fastForward(ms);
  await resumeApp(page);
}

// Com o app coberto, só a tela de bloqueio existe para a pessoa: nada mais é pintado, nada mais
// está na árvore de acessibilidade e nenhum ponto da tela leva a outra coisa.
async function expectOnlyTheLockScreen(page, name = 'Áureo bloqueado') {
  const tree = await page.locator('body').ariaSnapshot();
  const roots = tree.split('\n').filter((line) => line.startsWith('- '));
  expect(roots, tree).toEqual([expect.stringContaining(`dialog "${name}"`)]);
  await expect(syncButton(page)).toHaveCount(0);
  await expect(page.getByRole('navigation')).toHaveCount(0);

  const outside = await page.evaluate(() => {
    const screen = document.querySelector('dialog[data-app-lock-screen]');
    const points = [0.1, 0.5, 0.9].flatMap((x) => [0.05, 0.3, 0.6, 0.95].map((y) => [x, y]));
    const stray = points.filter(([x, y]) => {
      const hit = document.elementFromPoint(window.innerWidth * x, window.innerHeight * y);
      return !screen.contains(hit);
    });
    const painted = [...document.body.children].filter(
      (element) => element !== screen && getComputedStyle(element).visibility !== 'hidden',
    );
    return { stray: stray.length, painted: painted.map((element) => element.tagName) };
  });
  expect(outside).toEqual({ stray: 0, painted: [] });
}

test.describe('no site', () => {
  test('o bloqueio não existe: nada em Ajustes e nada bloqueia, mesmo com a opção guardada', async ({ page }) => {
    await lockEnabled(page);
    await openApp(page);
    await expect(cover(page)).toHaveCount(0);
    await expect(page.locator('html')).not.toHaveAttribute('data-app-locked');

    await openSettings(page);
    await expect(page.locator('[data-private-settings]')).toBeVisible();
    await expect(security(page)).toHaveCount(0);
    await expect(page.getByText('Bloquear o app')).toHaveCount(0);
  });
});

test.describe('ligar e desligar em Ajustes', () => {
  test('ligar pede uma confirmação; cancelar deixa desligado', async ({ page }) => {
    await fakeAndroid(page, { auth: ['cancelled'] });
    await openApp(page);
    await openSettings(page);

    await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'false');
    // Desligado, as outras opções nem aparecem.
    await expect(relock(page)).toHaveCount(0);
    await expect(recentsSwitch(page)).toHaveCount(0);

    await lockSwitch(page).click();
    await expect.poll(() => prompts(page)).toEqual(['Ativar o bloqueio do app']);
    await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'false');
    expect(await savedPrefs(page)).toBeNull();
    await expect(security(page).getByRole('alert')).toHaveCount(0);

    // De novo, agora confirmando.
    await lockSwitch(page).click();
    await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'true');
    await expect(toast(page, 'Bloqueio ativado')).toBeVisible();
    expect(await prompts(page)).toHaveLength(2);
    expect(await savedPrefs(page)).toEqual({ enabled: true, relock: '1m', hideInRecents: true });
    // O app não bloqueia na hora em que é ligado.
    await expect(cover(page)).toHaveCount(0);

    // As opções aparecem com os padrões: 1 minuto e ocultar nos apps recentes.
    await expect(relock(page).getByRole('radio')).toHaveCount(3);
    await expect(relock(page).getByRole('radio', { name: '1 minuto' })).toBeChecked();
    await expect(recentsSwitch(page)).toHaveAttribute('aria-checked', 'true');
    await expect(security(page).getByText('bloqueia capturas de tela')).toBeVisible();
    await expect(security(page).getByText('o app nunca vê nem guarda a sua digital')).toBeVisible();

    // Ligado de verdade: ao abrir de novo, o app começa bloqueado.
    await page.addInitScript(() => {
      window.__native.auth = ['hold'];
    });
    await page.reload();
    await expect(lockScreen(page)).toBeVisible();
    await expect(page.locator('#root')).toBeEmpty();
    await expect.poll(() => prompts(page)).toEqual(['Desbloquear o Áureo']);
    await answerAuth(page);
    await expect(syncButton(page)).toBeVisible();
  });

  test('uma falha ao confirmar aparece na seção e o bloqueio continua desligado', async ({ page }) => {
    await fakeAndroid(page, { auth: [{ result: 'failed', reason: 'lockout' }] });
    await openApp(page);
    await openSettings(page);
    await lockSwitch(page).click();
    await expect(security(page).getByRole('alert')).toHaveText(
      'Não foi possível ativar o bloqueio. Muitas tentativas. Aguarde alguns segundos e tente de novo.',
    );
    await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'false');
  });

  test('desligar também pede uma confirmação; cancelar deixa ligado', async ({ page }) => {
    await lockEnabled(page);
    await fakeAndroid(page, { auth: ['success', 'cancelled'] });
    await page.goto('/');
    await expect(syncButton(page)).toBeVisible();
    await openSettings(page);

    await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'true');
    await lockSwitch(page).click();
    await expect.poll(() => prompts(page)).toHaveLength(2);
    expect((await prompts(page))[1]).toBe('Desativar o bloqueio do app');
    await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'true');
    expect((await savedPrefs(page)).enabled).toBe(true);

    await lockSwitch(page).click();
    await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'false');
    await expect(toast(page, 'Bloqueio do app desativado')).toBeVisible();
    expect((await savedPrefs(page)).enabled).toBe(false);
    await expect(relock(page)).toHaveCount(0);

    // Desligado de verdade: ao abrir de novo, o app entra direto.
    await page.reload();
    await expect(syncButton(page)).toBeVisible();
    expect(await prompts(page)).toEqual([]);
  });

  test('a tela protegida acompanha os dois ajustes', async ({ page }) => {
    await fakeAndroid(page);
    await openApp(page);
    // Bloqueio desligado: a tela não é protegida, e o app diz isso ao Android ao abrir.
    expect(await secureCalls(page)).toEqual(['setSecureScreen false']);

    await openSettings(page);
    await lockSwitch(page).click();
    await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => secureCalls(page)).toEqual(['setSecureScreen false', 'setSecureScreen true']);

    await recentsSwitch(page).click();
    await expect(recentsSwitch(page)).toHaveAttribute('aria-checked', 'false');
    await expect.poll(async () => (await nativeState(page)).secureScreen).toBe(false);
    expect((await savedPrefs(page)).hideInRecents).toBe(false);

    await recentsSwitch(page).click();
    await expect.poll(async () => (await nativeState(page)).secureScreen).toBe(true);

    // Ao abrir com tudo ligado, a proteção é pedida antes de qualquer outra coisa do bloqueio.
    await page.reload();
    await expect(syncButton(page)).toBeVisible();
    expect(await secureCalls(page)).toEqual(['setSecureScreen true']);

    await openSettings(page);
    await lockSwitch(page).click();
    await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'false');
    await expect.poll(async () => (await nativeState(page)).secureScreen).toBe(false);
  });

  test('o tempo para bloquear de novo é guardado no aparelho e cabe em telas estreitas', async ({ page }) => {
    await lockEnabled(page);
    await fakeAndroid(page);
    await page.goto('/');
    await openSettings(page);

    await relock(page).getByText('5 minutos').click();
    await expect(relock(page).getByRole('radio', { name: '5 minutos' })).toBeChecked();
    expect((await savedPrefs(page)).relock).toBe('5m');
    // As setas do teclado trocam a opção, como em qualquer grupo de rádio.
    await page.keyboard.press('ArrowLeft');
    await expect(relock(page).getByRole('radio', { name: '1 minuto' })).toBeChecked();
    await page.keyboard.press('ArrowLeft');
    await expect(relock(page).getByRole('radio', { name: 'Imediatamente' })).toBeChecked();
    expect((await savedPrefs(page)).relock).toBe('immediate');

    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 740 });
      const sizes = await security(page).evaluate((section) => ({
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        options: [...section.querySelectorAll('[role="radiogroup"] label')].map((label) => {
          const box = label.getBoundingClientRect();
          return { top: Math.round(box.top), height: box.height, clipped: label.scrollWidth > label.clientWidth };
        }),
      }));
      expect(sizes.overflow, `sem rolagem lateral em ${width} px`).toBe(0);
      // Nas larguras comuns de celular as três opções ficam na mesma linha; em 320 px, quebram.
      if (width >= 360)
        expect(new Set(sizes.options.map((option) => option.top)).size, `uma linha em ${width} px`).toBe(1);
      for (const option of sizes.options) {
        expect(option.height, `alvo de toque em ${width} px`).toBeGreaterThanOrEqual(44);
        expect(option.clipped, `texto inteiro em ${width} px`).toBe(false);
      }
    }
  });
});

test.describe('ao abrir o app', () => {
  test('abre bloqueado, sem nada do app na página, e o aviso do sistema aparece sozinho', async ({ page }) => {
    await lockEnabled(page);
    await fakeAndroid(page, { auth: ['hold'] });
    await page.goto('/');

    await expect(lockScreen(page)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Áureo bloqueado', level: 1 })).toBeVisible();
    await expect(lockScreen(page).getByText('Confirme que é você para ver os seus registros.')).toBeVisible();
    // O foco começa no botão, que tem a altura de toque confortável.
    await expect(unlockButton(page)).toBeFocused();
    expect((await unlockButton(page).boundingBox()).height).toBeGreaterThanOrEqual(44);
    // Um aviso só, pedido sem toque nenhum.
    await expect.poll(() => prompts(page)).toEqual(['Desbloquear o Áureo']);
    await expect(lockStatus(page)).toHaveText('Aguardando a confirmação do celular…');

    // O app nem foi montado: a página só tem a tela de bloqueio.
    await expect(page.locator('#root')).toBeEmpty();
    await expectOnlyTheLockScreen(page);
    // O Tab nunca leva a algo fora da tela de bloqueio (com um botão só, o foco sai da página e volta).
    for (let i = 0; i < 3; i += 1) {
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const active = document.activeElement;
        return active === document.body || Boolean(active.closest('dialog[data-app-lock-screen]'));
      });
      expect(focus).toBe(true);
    }

    await answerAuth(page);
    await expect(lockScreen(page)).toBeHidden();
    await expect(syncButton(page)).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-app-locked');
    // O foco vai para o título da página que apareceu.
    await expect(page.locator('main [data-page-title]')).toBeFocused();
    expect(await prompts(page)).toHaveLength(1);
  });

  test('cancelar mostra o motivo e não insiste; o botão tenta de novo', async ({ page }) => {
    await lockEnabled(page);
    await fakeAndroid(page, { auth: ['cancelled', { result: 'failed', reason: 'lockout' }, 'hold'] });
    await page.goto('/');

    await expect(lockStatus(page)).toHaveText('Desbloqueio cancelado. Toque em Desbloquear quando quiser.');
    await expect(unlockButton(page)).toBeFocused();
    await expect(page.locator('#root')).toBeEmpty();
    expect(await prompts(page)).toHaveLength(1);

    await unlockButton(page).click();
    await expect(lockStatus(page)).toHaveText(
      'Muitas tentativas. Aguarde alguns segundos e tente de novo. Toque em Desbloquear para tentar de novo.',
    );
    await expect(page.locator('#root')).toBeEmpty();
    expect(await prompts(page)).toHaveLength(2);

    // Terceira tentativa, pelo teclado; enquanto o aviso está aberto, o motivo anterior some.
    await page.keyboard.press('Enter');
    await expect(lockStatus(page)).toHaveText('Aguardando a confirmação do celular…');
    await answerAuth(page);
    await expect(lockScreen(page)).toBeHidden();
    await expect(syncButton(page)).toBeVisible();
    expect(await prompts(page)).toHaveLength(3);
  });

  test('Esc não fecha a tela de bloqueio', async ({ page }) => {
    await lockEnabled(page);
    await fakeAndroid(page, { auth: ['hold'] });
    await page.goto('/');
    await expect(lockScreen(page)).toBeVisible();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Escape');
    await expect(lockScreen(page)).toBeVisible();
    await expect(page.locator('#root')).toBeEmpty();
    await expectOnlyTheLockScreen(page);
  });

  test('o toque no lembrete de registro continua valendo depois de desbloquear', async ({ page }) => {
    await lockEnabled(page);
    await fakeAndroid(page, { auth: ['hold', 'hold'] });
    await page.clock.install();
    await page.goto('/');
    const yesterday = addDays(await todayIn(page), -1);
    // O app foi aberto pelo lembrete de ontem, e está bloqueado.
    await page.evaluate((day) => window.__native.openRegister(day), yesterday);
    await expect(lockScreen(page)).toBeVisible();
    await answerAuth(page);
    await expect(page.locator('form h2')).toHaveText('Ontem');

    // Com o app aberto em outra aba e fora da tela há um tempo: o toque no lembrete de hoje.
    await openSettings(page);
    await pauseApp(page);
    await page.clock.fastForward(5 * MINUTE);
    await page.evaluate((day) => window.__native.openRegister(day), addDays(yesterday, 1));
    await resumeApp(page);
    await expect(lockScreen(page)).toBeVisible();
    await expectOnlyTheLockScreen(page);
    await answerAuth(page);
    await expect(lockScreen(page)).toBeHidden();
    await expect(page.locator('form h2')).toHaveText('Hoje');
  });

  test('um atalho do ícone também espera a confirmação, com o app fechado ou aberto', async ({ page }) => {
    const reportPanel = page.getByRole('tabpanel', { name: 'Resumo', exact: true });
    await lockEnabled(page);
    await fakeAndroid(page, { auth: ['hold', 'hold'], launchShortcut: 'report' });
    await page.clock.install();
    await page.goto('/');
    // O app foi aberto pelo atalho Relatório, e está bloqueado: nada do Relatório aparece.
    await expect(lockScreen(page)).toBeVisible();
    await expectOnlyTheLockScreen(page);
    await answerAuth(page);
    await expect(lockScreen(page)).toBeHidden();
    await expect(reportPanel).toBeVisible();

    // Fora da tela há um tempo, a pessoa volta pelo atalho Registrar hoje.
    await pauseApp(page);
    await page.clock.fastForward(5 * MINUTE);
    await page.evaluate(() => window.__native.shortcut('register'));
    await resumeApp(page);
    await expect(lockScreen(page)).toBeVisible();
    await expectOnlyTheLockScreen(page);
    await answerAuth(page);
    await expect(lockScreen(page)).toBeHidden();
    await expect(page.locator('form h2')).toHaveText('Hoje');
  });
});

test.describe('ao voltar para o app', () => {
  test('dentro do tempo escolhido não bloqueia; depois dele, bloqueia e pede a confirmação uma vez', async ({
    page,
  }) => {
    await lockEnabled(page);
    await fakeAndroid(page, { auth: ['success', 'hold', 'hold'] });
    await page.clock.install();
    await page.goto('/');
    await expect(syncButton(page)).toBeVisible();
    await openSettings(page);

    // Fora da tela, o conteúdo fica coberto (só a marca), e volta ao reaparecer dentro do tempo.
    await pauseApp(page);
    await expect(cover(page)).toHaveAttribute('data-app-lock-screen', 'shield');
    await expectOnlyTheLockScreen(page, 'Áureo');
    await page.clock.fastForward(59_000);
    await resumeApp(page);
    await expect(cover(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Segurança e privacidade' })).toBeVisible();
    expect(await prompts(page)).toHaveLength(1);

    // Um minuto fora: bloqueado, com o aviso do sistema.
    await relock(page).getByRole('radio', { name: '1 minuto' }).focus();
    await away(page, MINUTE);
    await expect(lockScreen(page)).toBeVisible();
    await expect(unlockButton(page)).toBeFocused();
    await expect.poll(() => prompts(page)).toHaveLength(2);
    await expectOnlyTheLockScreen(page);
    // Como na vida real, coberto por mais tempo que as transições dos botões (150 ms): elas não
    // podem segurar a opção escondida quando o foco voltar para ela.
    await page.waitForTimeout(400);

    // O próprio aviso tira o app da tela e o devolve: isso não bloqueia de novo nem abre outro aviso.
    await pauseApp(page);
    await page.clock.fastForward(4000);
    await answerAuth(page);
    await resumeApp(page);
    await expect(cover(page)).toHaveCount(0);
    // O app continuou montado por baixo: a pessoa volta para onde estava, e o foco também.
    await expect(page.getByRole('heading', { name: 'Segurança e privacidade' })).toBeVisible();
    await expect(relock(page).getByRole('radio', { name: '1 minuto' })).toBeFocused();
    expect(await prompts(page)).toHaveLength(2);

    // Idas curtas a outras telas (câmera, arquivos, compartilhar) não pedem nada.
    for (let i = 0; i < 3; i += 1) {
      await page.clock.fastForward(15_000);
      await away(page, 20_000);
    }
    await expect(cover(page)).toHaveCount(0);
    expect(await prompts(page)).toHaveLength(2);

    // Cancelar o aviso ao voltar: fica bloqueado, sem outro aviso sozinho.
    await away(page, 2 * MINUTE);
    await expect.poll(() => prompts(page)).toHaveLength(3);
    await pauseApp(page);
    await answerAuth(page, 'cancelled');
    await resumeApp(page);
    await expect(lockStatus(page)).toContainText('Desbloqueio cancelado.');
    expect(await prompts(page)).toHaveLength(3);
    await unlockButton(page).click();
    await expect(cover(page)).toHaveCount(0);
    expect(await prompts(page)).toHaveLength(4);
  });

  test('"Imediatamente" bloqueia em qualquer saída, uma vez por saída', async ({ page }) => {
    await lockEnabled(page, { relock: 'immediate' });
    await fakeAndroid(page, { auth: ['success', 'hold'] });
    await page.clock.install();
    await page.goto('/');
    await expect(syncButton(page)).toBeVisible();

    await page.clock.fastForward(30_000);
    await away(page, 1000);
    await expect(lockScreen(page)).toBeVisible();
    await expect.poll(() => prompts(page)).toHaveLength(2);
    // O aviso sai da frente e a confirmação chega: desbloqueado, sem laço.
    await pauseApp(page);
    await answerAuth(page);
    await resumeApp(page);
    await expect(cover(page)).toHaveCount(0);
    await expect(syncButton(page)).toBeVisible();
    expect(await prompts(page)).toHaveLength(2);
  });

  test('uma foto aberta em tela cheia some atrás do bloqueio e volta depois de desbloquear', async ({ page }) => {
    await lockEnabled(page);
    await fakeAndroid(page, { auth: ['success', 'hold'] });
    await page.clock.install();
    await page.goto('/');
    await expect(syncButton(page)).toBeVisible();
    const today = await todayIn(page);
    await seedPhotos(page, [{ date: today, pose: 'front', color: '#703030' }]);

    await page.getByRole('button', { name: 'Histórico', exact: true }).click();
    await page.getByRole('button', { name: 'Fotos', exact: true }).click();
    await page
      .locator('[data-photos-timeline]')
      .getByRole('button', { name: /^Foto de frente de / })
      .click();
    const viewer = page.locator('[data-photo-viewer]');
    await expect(viewer).toBeVisible();
    await expect(viewer.getByRole('img').first()).toBeVisible();

    // Assim que o app sai da tela a foto já não é pintada; ao voltar depois do tempo, bloqueado.
    await pauseApp(page);
    await expect(viewer).toBeHidden();
    await page.clock.fastForward(3 * MINUTE);
    await resumeApp(page);
    await expect(lockScreen(page)).toBeVisible();
    await expect(viewer).toBeHidden();
    await expect(page.getByRole('img')).toHaveCount(0);
    await expectOnlyTheLockScreen(page);
    // As teclas não chegam ao app: o Esc não fecha a foto por baixo.
    await page.keyboard.press('Escape');
    await expect(lockScreen(page)).toBeVisible();

    await answerAuth(page);
    await expect(cover(page)).toHaveCount(0);
    await expect(viewer).toBeVisible();
    // O foco volta para dentro da tela da foto.
    expect(await page.evaluate(() => Boolean(document.activeElement.closest('[data-photo-screen]')))).toBe(true);
  });

  test('o registro privado some atrás do bloqueio, inclusive a tela cheia do histórico dele', async ({ page }) => {
    // Um nome que não aparece em nenhum outro lugar do app: se vazar, é fácil de achar.
    const label = 'Zarabatana';
    await lockEnabled(page);
    await fakeAndroid(page, { auth: ['success', 'hold'] });
    await page.clock.install();
    await page.addInitScript((name) => {
      const day = new Date().toLocaleDateString('en-CA');
      localStorage.setItem(
        'diet-private-log',
        JSON.stringify({ v: 2, days: { [day]: { on: true, at: `${day}T12:00:00.000Z` } } }),
      );
      localStorage.setItem(
        'diet-private-prefs',
        JSON.stringify({ enabled: true, hideNumbers: false, label: name, icon: 'star', named: true }),
      );
    }, label);
    await page.goto('/');
    await expect(syncButton(page)).toBeVisible();

    await openReportTab(page, 'Longo prazo');
    await page.locator('[data-private-report]').getByRole('button', { name: 'Ver histórico' }).click();
    const history = page.getByRole('dialog', { name: 'Histórico privado' });
    await expect(history).toBeVisible();
    expect(await page.locator('body').innerText()).toContain(label);

    // Fora da tela, já coberto; de volta depois do tempo, bloqueado. O nome não aparece em lugar nenhum.
    await pauseApp(page);
    await expect(history).toBeHidden();
    expect(await page.locator('body').innerText()).not.toContain(label);
    await page.clock.fastForward(2 * MINUTE);
    await resumeApp(page);
    await expect(lockScreen(page)).toBeVisible();
    await expect(history).toBeHidden();
    expect(await page.locator('body').innerText()).not.toContain(label);
    expect(await page.locator('body').ariaSnapshot()).not.toContain(label);
    await expectOnlyTheLockScreen(page);

    await answerAuth(page);
    await expect(cover(page)).toHaveCount(0);
    await expect(history).toBeVisible();
    expect(await history.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  });

  test('escolher um arquivo com o bloqueio ligado: a volta do seletor não atrapalha a importação', async ({ page }) => {
    await lockEnabled(page);
    await fakeAndroid(page);
    await page.clock.install();
    await page.goto('/');
    await expect(syncButton(page)).toBeVisible();
    await openSettingsPage(page, 'backup');

    // O seletor de arquivos do Android tira o app da tela; o arquivo chega e o app volta.
    await pauseApp(page);
    await page.clock.fastForward(20_000);
    const entry = {
      id: '2020-01-01-1600000000000',
      date: '2020-01-01',
      diet: true,
      updatedAt: '2020-01-01T21:00:00.000Z',
    };
    await page.locator('input[type="file"][accept*="json"]').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ app: 'diet-tracker', version: 1, entries: [entry] })),
    });
    await resumeApp(page);
    await expect(cover(page)).toHaveCount(0);
    const dialog = page.getByRole('dialog', { name: 'Importar backup' });
    await expect(dialog).toBeVisible();
    // O diálogo abriu enquanto o app estava coberto: o foco vai para dentro dele ao descobrir.
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    expect(await prompts(page)).toHaveLength(1);
    await dialog.getByRole('button', { name: 'Importar' }).click();
    await expect(dialog).toBeHidden();
    await expect(toast(page, 'Backup importado')).toBeVisible();
  });
});

test.describe('celular sem bloqueio de tela', () => {
  test('em Ajustes, o interruptor fica desligado e explica o que falta', async ({ page }) => {
    await fakeAndroid(page, { deviceLock: NO_SCREEN_LOCK });
    await openApp(page);
    await openSettings(page);

    await expect(lockSwitch(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'false');
    await expect(lockSwitch(page)).toHaveAccessibleDescription(
      /Este celular está sem bloqueio de tela\. Crie um PIN, um padrão ou uma senha nas configurações do Android/,
    );
    await expect(security(page).getByText('Este celular está sem bloqueio de tela.')).toBeVisible();

    // Nem o interruptor nem a linha (que é o rótulo dele) mudam nada.
    await lockSwitch(page).click({ force: true });
    await security(page).getByText('Bloquear o app').click({ force: true });
    await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'false');
    expect(await prompts(page)).toEqual([]);
    expect(await savedPrefs(page)).toBeNull();

    // A pessoa cria o bloqueio de tela nas configurações do Android e volta: já pode ligar.
    await page.evaluate(() => {
      window.__native.deviceLock = { available: true, reason: null };
      window.__native.resume();
    });
    await expect(lockSwitch(page)).not.toHaveAttribute('aria-disabled', 'true');
    await expect(security(page).getByText('Este celular está sem bloqueio de tela.')).toHaveCount(0);
    await lockSwitch(page).click();
    await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'true');
  });

  test('o bloqueio de tela foi removido depois: o app desliga o bloqueio e avisa uma vez, sem trancar ninguém', async ({
    page,
  }) => {
    await lockEnabled(page);
    await fakeAndroid(page, { deviceLock: NO_SCREEN_LOCK });
    await page.goto('/');

    const notice = page.getByRole('dialog', { name: 'Bloqueio do app desativado' });
    await expect(notice).toBeVisible();
    await expect(notice.getByText('O celular está sem bloqueio de tela (PIN, padrão ou senha).')).toBeVisible();
    await expect(notice.getByRole('button', { name: 'Entendi' })).toBeFocused();
    // Nenhum aviso do sistema foi pedido (não há com o que confirmar) e a tela deixa de ser protegida.
    expect(await prompts(page)).toEqual([]);
    expect(await secureCalls(page)).toEqual(['setSecureScreen true', 'setSecureScreen false']);
    expect((await savedPrefs(page)).enabled).toBe(false);
    await expectOnlyTheLockScreen(page, 'Bloqueio do app desativado');

    await notice.getByRole('button', { name: 'Entendi' }).click();
    await expect(notice).toBeHidden();
    await expect(syncButton(page)).toBeVisible();

    // Só uma vez: ao abrir de novo, direto para o app.
    await page.reload();
    await expect(syncButton(page)).toBeVisible();
    await expect(cover(page)).toHaveCount(0);
  });

  test('sem digital cadastrada, o bloqueio continua valendo com o PIN, o padrão ou a senha', async ({ page }) => {
    await lockEnabled(page);
    // O aparelho diz que a biometria não está disponível, mas tem bloqueio de tela.
    await fakeAndroid(page, { deviceLock: { available: false, reason: 'unavailable' }, auth: ['hold'] });
    await page.goto('/');
    await expect(lockScreen(page)).toBeVisible();
    await expect.poll(() => prompts(page)).toHaveLength(1);
    await answerAuth(page);
    await expect(syncButton(page)).toBeVisible();
    expect((await savedPrefs(page)).enabled).toBe(true);
  });
});
