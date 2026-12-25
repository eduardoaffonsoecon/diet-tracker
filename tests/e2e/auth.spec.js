import { openSettingsPage } from './fixtures.js';
import { API_KEY } from './auth-constants.js';
import {
  ACCOUNT,
  MOCK,
  TOKEN_URL,
  appIsOpen,
  authMock,
  dbRequests,
  expect,
  loginForm,
  loginIsOpen,
  mock,
  openSettings,
  signIn,
  submitLogin,
  test,
} from './auth-fixtures.js';
import { fakeAndroid, nativeState } from './native-fake.js';

// Login (Firebase Authentication falso) com o banco trancado: só a conta de teste lê e grava.
// Estes testes rodam no build com chave de API (veja playwright.config.js).

const toast = (page, text) => page.getByRole('status').filter({ hasText: text });
const banner = (page) => page.locator('[data-access-banner]');
const protection = (page, state) => page.locator(`[data-protection="${state}"]`);
const session = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('diet-auth')));
const pendingQueue = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('diet-pending') ?? '{}'));
const syncButton = (page) => page.getByRole('button', { name: /Sincronizar agora/ });

async function todayIn(page) {
  return page.evaluate(() => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

// Registra o dia de hoje como "Escapei" (dieta não cumprida) e salva.
async function saveToday(page) {
  await page.getByRole('button', { name: 'Escapei', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
}

// --- Tela de login ---

test('sem sessão, a tela de login aparece no lugar do app e nada é pedido ao banco', async ({ page }) => {
  await page.goto('/');
  await loginIsOpen(page);
  await expect(page).toHaveTitle('Entrar · Áureo');
  await expect(page.getByRole('heading', { name: 'Áureo', level: 1 })).toBeVisible();
  await expect(syncButton(page)).toHaveCount(0);
  await expect(page.getByRole('navigation')).toHaveCount(0);

  // Campos que os gerenciadores de senha e o teclado do celular entendem.
  const form = loginForm(page);
  await expect(form.email).toHaveAttribute('type', 'email');
  await expect(form.email).toHaveAttribute('autocomplete', 'username');
  await expect(form.email).toHaveAttribute('inputmode', 'email');
  await expect(form.password).toHaveAttribute('type', 'password');
  await expect(form.password).toHaveAttribute('autocomplete', 'current-password');
  await expect(form.submit).toHaveText('Entrar');

  // Nenhuma requisição ao banco, nem aos serviços de login, antes de a pessoa entrar.
  expect(await mock.log()).toEqual([]);
  expect((await authMock.state()).calls).toEqual([]);
  expect(await session(page)).toBeNull();
});

test('a tela de login cabe em 360 px e no computador, com alvos de toque de 44 px', async ({ page }) => {
  for (const viewport of [
    { width: 360, height: 640 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await loginIsOpen(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `sem rolagem lateral em ${viewport.width}px`).toBeLessThanOrEqual(0);
    for (const control of await page.locator('main button, main input').all()) {
      const box = await control.boundingBox();
      expect(box.height, await control.evaluate((el) => el.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(44);
    }
    // O cartão fica centralizado e não estica no computador.
    const card = await page.locator('form').boundingBox();
    expect(card.width).toBeLessThanOrEqual(400);
    expect(Math.abs(card.x + card.width / 2 - viewport.width / 2)).toBeLessThan(2);
  }
});

test('campos vazios ou e-mail inválido: o erro aparece e o foco vai para o campo', async ({ page }) => {
  await page.goto('/');
  const form = loginForm(page);

  await form.submit.click();
  await expect(form.alert).toHaveText('Digite o seu e-mail.');
  await expect(form.email).toBeFocused();
  await expect(form.email).toHaveAttribute('aria-invalid', 'true');

  await form.email.fill('eduardo@');
  await expect(form.alert).toHaveCount(0); // corrigir o campo limpa o erro
  await form.submit.click();
  await expect(form.alert).toHaveText('Este e-mail não parece válido. Confira e tente de novo.');
  await expect(form.email).toBeFocused();

  await form.email.fill(ACCOUNT.email);
  await form.submit.click();
  await expect(form.alert).toHaveText('Digite a sua senha.');
  await expect(form.password).toBeFocused();
  await expect(form.email).not.toHaveAttribute('aria-invalid', 'true');

  // Nada foi enviado ao serviço de login.
  expect((await authMock.state()).calls).toEqual([]);
});

test('senha errada: mensagem clara, foco na senha e a pessoa continua na tela de login', async ({ page }) => {
  await page.goto('/');
  const form = loginForm(page);
  await submitLogin(page, { password: 'senha-errada' });

  await expect(form.alert).toHaveText('E-mail ou senha incorretos.');
  await expect(form.password).toBeFocused();
  await expect(form.password).toHaveAttribute('aria-invalid', 'true');
  await expect(form.password).toHaveAttribute('aria-describedby', await form.alert.getAttribute('id'));
  await expect(form.email).toHaveValue(ACCOUNT.email); // o e-mail digitado continua lá
  await loginIsOpen(page);
  expect(await session(page)).toBeNull();
  expect(await dbRequests()).toEqual([]);

  // Corrige a senha e entra com Enter.
  await form.password.fill(ACCOUNT.password);
  await form.password.press('Enter');
  await appIsOpen(page);
});

test('mostrar e ocultar a senha', async ({ page }) => {
  await page.goto('/');
  const form = loginForm(page);
  await form.password.fill('segredo123');
  const show = page.getByRole('button', { name: 'Mostrar senha' });
  await expect(show).toHaveAttribute('aria-pressed', 'false');
  await show.click();
  await expect(form.password).toHaveAttribute('type', 'text');
  await expect(form.password).toHaveValue('segredo123');
  const hide = page.getByRole('button', { name: 'Ocultar senha' });
  await expect(hide).toHaveAttribute('aria-pressed', 'true');
  await hide.click();
  await expect(form.password).toHaveAttribute('type', 'password');
});

test('sem conexão, a tela de login explica e o envio falha com uma mensagem clara', async ({ page, context }) => {
  await page.goto('/');
  const form = loginForm(page);
  await expect(page.locator('[data-offline-note]')).toHaveCount(0);

  // O aparelho ficou sem rede: o aviso aparece antes mesmo de tentar.
  await context.setOffline(true);
  await expect(page.locator('[data-offline-note]')).toContainText('Você está sem conexão.');
  await submitLogin(page);
  await expect(form.alert).toHaveText('Sem conexão. Confira a internet e tente de novo.');
  await loginIsOpen(page);

  // A rede voltou: o aviso some e o login funciona.
  await context.setOffline(false);
  await expect(page.locator('[data-offline-note]')).toHaveCount(0);
  await form.submit.click();
  await appIsOpen(page);
});

test('criar conta: valida a senha, cria e já entra no app', async ({ page }) => {
  // As regras publicadas liberam a conta que vai ser criada (o mock numera os UIDs).
  await authMock.lock('uidNovo0001');
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar conta' }).click();

  const form = loginForm(page);
  await expect(page.getByRole('heading', { name: 'Criar conta', level: 2 })).toBeFocused();
  await expect(page).toHaveTitle('Criar conta · Áureo');
  await expect(form.password).toHaveAttribute('autocomplete', 'new-password');
  await expect(form.confirm).toHaveAttribute('autocomplete', 'new-password');
  await expect(form.submit).toHaveText('Criar conta');

  await form.email.fill('Nova.Conta@exemplo.com');
  await form.password.fill('curta');
  await form.submit.click();
  await expect(form.alert).toHaveText('A senha precisa ter pelo menos 8 caracteres.');
  await expect(form.password).toBeFocused();

  await form.password.fill('senha-bem-longa');
  await expect(page.getByText('Pelo menos 8 caracteres')).toBeVisible();
  await form.submit.click();
  await expect(form.alert).toHaveText('Digite a senha de novo para confirmar.');
  await expect(form.confirm).toBeFocused();

  await form.confirm.fill('senha-bem-longo');
  await form.submit.click();
  await expect(form.alert).toHaveText('As duas senhas não são iguais.');
  await expect(form.confirm).toBeFocused();
  expect((await authMock.state()).calls).toEqual([]); // nada enviado até aqui

  await form.confirm.fill('senha-bem-longa');
  await form.confirm.press('Enter');
  await appIsOpen(page);

  const state = await authMock.state();
  expect(state.calls).toEqual(['signUp']);
  expect(state.accounts).toContainEqual({ email: 'nova.conta@exemplo.com', uid: 'uidNovo0001' });
  expect(await session(page)).toMatchObject({ uid: 'uidNovo0001', email: 'nova.conta@exemplo.com' });
  // A conta nova lê o banco com o token dela. A única requisição sem token é a que confere se o banco
  // está protegido: sem dados, e recusada.
  await expect.poll(async () => (await dbRequests()).length).toBeGreaterThan(1);
  const [probes, own] = [true, false].map((isProbe) => (list) => list.filter((r) => (r.token === 'none') === isProbe));
  await expect
    .poll(async () => probes(await dbRequests()))
    .toEqual([{ method: 'GET', path: '/users/teste.json', token: 'none', status: 401 }]);
  expect(own(await dbRequests()).length).toBeGreaterThan(0);
  expect(own(await dbRequests()).every((request) => request.token === 'valid' && request.status === 200)).toBe(true);
  await openSettings(page);
  await expect(page.locator('[data-account-email]')).toHaveText('nova.conta@exemplo.com');
});

test('criar conta com e-mail já usado, ou com os cadastros desativados, explica o que fazer', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Criar conta' }).click();
  const form = loginForm(page);
  await form.email.fill(ACCOUNT.email);
  await form.password.fill('outra-senha-qualquer');
  await form.confirm.fill('outra-senha-qualquer');
  await form.submit.click();
  await expect(form.alert).toHaveText('Já existe uma conta com este e-mail. Entre com ela ou use "Esqueci a senha".');
  await expect(form.email).toBeFocused();

  await authMock.signups(false);
  await form.email.fill('mais.um@exemplo.com');
  await form.submit.click();
  await expect(form.alert).toHaveText('Novos cadastros estão desativados. Entre com a conta que já existe.');

  // "Já tem conta? Entrar" volta para o login, sem a senha digitada.
  await page.getByRole('button', { name: 'Entrar' }).click();
  await loginIsOpen(page);
  await expect(form.password).toHaveValue('');
  await expect(form.email).toHaveValue('mais.um@exemplo.com');
});

test('esqueci a senha: pede o e-mail, envia o link e confirma com clareza', async ({ page }) => {
  await page.goto('/');
  const form = loginForm(page);
  await form.email.fill(ACCOUNT.email);
  await page.getByRole('button', { name: 'Esqueci a senha' }).click();

  await expect(page.getByRole('heading', { name: 'Nova senha', level: 2 })).toBeFocused();
  await expect(form.password).toHaveCount(0);
  await expect(form.email).toHaveValue(ACCOUNT.email); // o e-mail já digitado é aproveitado
  await expect(form.submit).toHaveText('Enviar link');
  await form.submit.click();

  const confirmation = page.getByRole('status').filter({ hasText: 'Confira o seu e-mail' });
  await expect(confirmation).toContainText(`Se existir uma conta com ${ACCOUNT.email}, enviamos um link`);
  await expect(page.getByRole('heading', { name: 'Confira o seu e-mail' })).toBeFocused();
  await expect(page).toHaveTitle('Confira o seu e-mail · Áureo');
  expect((await authMock.state()).resets).toEqual([ACCOUNT.email]);

  await page.getByRole('button', { name: 'Voltar para entrar' }).click();
  await loginIsOpen(page);
  await expect(form.email).toHaveValue(ACCOUNT.email);
});

// --- Sessão e requisições ---

test('depois de entrar: salva um registro, muda um ajuste e vê o relatório, tudo com o token', async ({ page }) => {
  await signIn(page);
  const today = await todayIn(page);

  await saveToday(page);
  await expect(toast(page, 'Registro salvo')).toBeVisible();
  expect((await mock.entries())[today]).toMatchObject({ date: today, diet: false });

  await openSettingsPage(page, 'metas');
  await page.getByRole('button', { name: 'Aumentar refeições livres por semana' }).click();
  await expect.poll(async () => (await mock.settings())?.cheatLimitPerWeek).toBe(3);

  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await expect(page.getByText('limite: 3 por semana')).toBeVisible();

  // Todas as requisições ao banco levaram um token válido, e o banco aceitou todas.
  const requests = await dbRequests();
  expect(requests.map((request) => `${request.method} ${request.path}`)).toEqual(
    expect.arrayContaining([
      'GET /users/teste/entries.json',
      'GET /users/teste/settings.json',
      `PUT /users/teste/entries/${today}.json`,
      'PATCH /users/teste/settings.json',
    ]),
  );
  const withToken = requests.filter((request) => request.token !== 'none');
  expect(withToken.every((request) => request.token === 'valid' && request.status === 200)).toBe(true);
  expect(await banner(page)).toHaveCount(0);

  // A sessão guardada no aparelho tem a conta e o refresh token, nunca a senha nem o ID token.
  const stored = await session(page);
  expect(Object.keys(stored).sort()).toEqual(['email', 'refreshToken', 'uid']);
  expect(stored).toMatchObject({ uid: ACCOUNT.uid, email: ACCOUNT.email });
  const everything = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(everything).not.toContain(ACCOUNT.password);
  expect(everything).not.toMatch(/"id-\d+\./);
});

test('recarregar a página mantém a sessão, sem pedir a senha de novo', async ({ page }) => {
  await signIn(page);
  await page.reload();
  await appIsOpen(page);
  await expect(page.getByRole('heading', { name: 'Entrar', level: 2 })).toHaveCount(0);

  // O ID token fica só na memória: depois de recarregar, o app pede outro com o refresh token.
  await expect.poll(async () => (await authMock.state()).calls).toEqual(['signIn', 'refresh']);
  const requests = (await dbRequests()).filter((request) => request.token !== 'none');
  expect(requests.every((request) => request.token === 'valid' && request.status === 200)).toBe(true);
});

test('token vencido no servidor: o app renova e repete a requisição sem a pessoa perceber', async ({ page }) => {
  await signIn(page);
  const today = await todayIn(page);
  await authMock.expire();

  await saveToday(page);
  await expect(toast(page, 'Registro salvo')).toBeVisible();
  expect((await mock.entries())[today]).toMatchObject({ date: today, diet: false });

  const puts = (await dbRequests()).filter((request) => request.method === 'PUT');
  expect(puts).toEqual([
    { method: 'PUT', path: `/users/teste/entries/${today}.json`, token: 'expired', status: 401 },
    { method: 'PUT', path: `/users/teste/entries/${today}.json`, token: 'valid', status: 200 },
  ]);
  expect((await authMock.state()).calls).toEqual(['signIn', 'refresh']);
  await expect(banner(page)).toHaveCount(0);
  await appIsOpen(page);
});

test('token perto de vencer é renovado antes de ser usado: o banco nunca vê um token vencido', async ({ page }) => {
  await authMock.ttl(120); // menos que a margem de 5 minutos
  await signIn(page);
  const today = await todayIn(page);
  await saveToday(page);
  await expect(toast(page, 'Registro salvo')).toBeVisible();
  expect((await mock.entries())[today]).toMatchObject({ date: today, diet: false });

  expect((await authMock.state()).calls).toContain('refresh');
  const requests = (await dbRequests()).filter((request) => request.token !== 'none');
  expect(requests.every((request) => request.token === 'valid' && request.status === 200)).toBe(true);
});

test('renovação recusada: a sessão termina com uma mensagem clara e os dados ficam no aparelho', async ({ page }) => {
  await signIn(page);
  const today = await todayIn(page);
  // O token vence e o Firebase não renova mais (senha trocada em outro aparelho, por exemplo).
  await authMock.expire('TOKEN_EXPIRED');

  await saveToday(page);
  await loginIsOpen(page);
  await expect(page.locator('[data-session-notice]')).toContainText(
    'Sua sessão expirou. Entre de novo para continuar. Seus dados continuam guardados neste aparelho.',
  );
  expect(await session(page)).toBeNull();
  // O registro não chegou ao banco, mas continua na fila do aparelho.
  expect((await mock.entries())[today]).toBeUndefined();
  expect(Object.keys(await pendingQueue(page))).toEqual([today]);

  // Entrando de novo, o registro pendente é enviado.
  await submitLogin(page);
  await appIsOpen(page);
  await expect.poll(async () => (await mock.entries())[today]).toMatchObject({ date: today, diet: false });
  await expect.poll(() => pendingQueue(page)).toEqual({});
});

test('conta desativada: a mensagem diz o motivo', async ({ page }) => {
  await signIn(page);
  await authMock.expire('USER_DISABLED');
  await syncButton(page).click();
  await loginIsOpen(page);
  await expect(page.locator('[data-session-notice]')).toContainText('Esta conta foi desativada');
});

test('banco recusando a conta (401): o registro fica na fila, o app avisa e envia quando liberar', async ({ page }) => {
  await signIn(page);
  const today = await todayIn(page);
  // As regras publicadas passam a liberar outra conta.
  await authMock.lock('uidDeOutraPessoa');

  await saveToday(page);
  await expect(toast(page, 'Salvo no aparelho: o banco recusou o acesso')).toBeVisible();
  await expect(banner(page)).toContainText('O banco recusou o acesso');
  await expect(banner(page)).toContainText('Suas alterações ficam guardadas neste aparelho');
  await expect(syncButton(page)).toContainText('Negado');
  expect((await mock.entries())[today]).toBeUndefined();
  expect(Object.keys(await pendingQueue(page))).toEqual([today]);
  // Tentou com o token, renovou e tentou de novo; nada além disso.
  const puts = (await dbRequests()).filter((request) => request.method === 'PUT');
  expect(puts.map((request) => request.status)).toEqual([401, 401]);
  // A sessão continua: a tela de login não aparece.
  await appIsOpen(page);
  expect(await session(page)).toMatchObject({ uid: ACCOUNT.uid });

  // Recarregar não perde o registro, e o aviso volta.
  await page.reload();
  await appIsOpen(page);
  await expect(banner(page)).toBeVisible();
  expect(Object.keys(await pendingQueue(page))).toEqual([today]);
  await expect(page.getByRole('button', { name: 'Escapei', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // O botão do aviso leva a Ajustes → Conta, que explica e traz as regras com o UID desta conta.
  await banner(page).getByRole('button', { name: 'Ver em Ajustes → Conta' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Conta' })).toBeFocused();
  const denied = protection(page, 'denied');
  await expect(denied).toContainText('O banco recusou o acesso desta conta');
  await denied.getByRole('button', { name: 'Ver regras' }).click();
  await expect(denied.locator('[data-rules]')).toContainText(`auth.uid === '${ACCOUNT.uid}'`);
  await expect(banner(page)).toHaveCount(0); // em Ajustes, o cartão da conta já diz tudo

  // As regras certas são publicadas: a próxima sincronização envia o que estava na fila.
  await authMock.lock();
  await syncButton(page).click();
  await expect.poll(async () => (await mock.entries())[today]).toMatchObject({ date: today, diet: false });
  await expect.poll(() => pendingQueue(page)).toEqual({});
  await expect(protection(page, 'denied')).toHaveCount(0);
  await expect(protection(page, 'locked')).toContainText('Seus dados estão protegidos');
  // A página veio de um atalho: "Voltar" devolve direto à aba de onde a pessoa veio, sem o menu.
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(page).toHaveTitle('Registrar · Áureo');
  await expect(page.getByRole('heading', { level: 2, name: 'Hoje' })).toBeFocused();
  await expect(banner(page)).toHaveCount(0);
});

test('outra conta neste aparelho: nada do app aparece, e ela volta ao login com o motivo', async ({ page }) => {
  await signIn(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('diet-owner-uid'))).toBe(ACCOUNT.uid);
  await openSettings(page);
  await page.getByRole('button', { name: 'Sair', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sair' }).click();
  await loginIsOpen(page);

  // Uma conta nova, criada na própria tela de login. O banco só libera a conta de sempre.
  await page.evaluate(() => {
    window.__seen = [];
    new MutationObserver(() => {
      if (document.querySelector('nav')) window.__seen.push('app');
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.getByRole('button', { name: 'Criar conta' }).click();
  const form = loginForm(page);
  await form.email.fill('intruso@exemplo.com');
  await form.password.fill('senha-qualquer');
  await form.confirm.fill('senha-qualquer');
  await form.submit.click();
  await expect(page.locator('[data-session-notice]')).toContainText(
    'Esta conta não tem acesso aos dados deste aparelho',
  );
  expect(await page.evaluate(() => window.__seen), 'o app não pode aparecer nem por um instante').toEqual([]);
  expect(await session(page)).toBeNull();

  // A conta de sempre continua entrando, com tudo no lugar.
  await submitLogin(page);
  await appIsOpen(page);
});

test('conta nova aceita pelas regras do banco passa a ser a dona do aparelho', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('diet-owner-uid', 'uidDaContaAntiga'));
  await page.reload();
  await submitLogin(page);
  await appIsOpen(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('diet-owner-uid'))).toBe(ACCOUNT.uid);
});

// --- Ajustes → Conta ---

test('banco aberto: Ajustes avisa, mostra o passo a passo e as regras com o UID, e copia', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await authMock.unlock();
  await signIn(page);
  await openSettings(page);

  await expect(page.locator('[data-account-email]')).toHaveText(ACCOUNT.email);
  const open = protection(page, 'open').filter({ hasText: 'Seu banco ainda está aberto' });
  await expect(open).toBeVisible();
  // Três passos, cada um com o seu botão grande.
  await expect(open.getByRole('listitem')).toHaveText([/Copiar regras/, /Abrir o Firebase.*Publicar/, /Conferir/]);
  for (const button of [
    open.getByRole('button', { name: 'Copiar regras' }),
    open.getByRole('link', { name: /Abrir o Firebase/ }),
    open.getByRole('button', { name: 'Conferir' }),
  ])
    // Altura do layout: a caixa na tela perde uma fração de pixel enquanto a página desliza para entrar.
    expect(await button.evaluate((el) => el.offsetHeight)).toBeGreaterThanOrEqual(48);
  // O banco de teste não é um projeto do Firebase: o link leva à página inicial do console.
  await expect(open.getByRole('link', { name: /Abrir o Firebase/ })).toHaveAttribute(
    'href',
    'https://console.firebase.google.com/',
  );

  // O texto das regras fica recolhido até a pessoa pedir.
  await expect(open.locator('[data-rules]')).toBeHidden();
  const showRules = open.getByRole('button', { name: 'Ver regras' });
  await expect(showRules).toHaveAttribute('aria-expanded', 'false');
  await showRules.click();
  await expect(open.getByRole('button', { name: 'Esconder regras' })).toHaveAttribute('aria-expanded', 'true');
  await expect(open.locator('[data-rules]')).toBeVisible();

  // As regras trazem o usuário do banco e o UID da conta conectada.
  const rules = JSON.parse(await open.locator('[data-rules]').innerText());
  const onlyThisAccount = `auth != null && auth.uid === '${ACCOUNT.uid}'`;
  expect(rules).toEqual({
    rules: {
      '.read': false,
      '.write': false,
      users: { teste: { '.read': onlyThisAccount, '.write': onlyThisAccount } },
    },
  });

  await open.getByRole('button', { name: 'Copiar regras' }).click();
  await expect(toast(page, 'Regras copiadas')).toBeVisible();
  await expect(open.getByRole('button', { name: 'Regras copiadas' })).toBeVisible();
  expect(JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))).toEqual(rules);

  // Cada conferência (ao abrir o app pela primeira vez e ao abrir a conta) é um GET ao nó do usuário (sem
  // token: só ele não aparece na lista do login), e nada foi gravado.
  const log = await mock.log();
  expect(log.filter((line) => line === 'GET /users/teste.json')).toHaveLength(2);
  expect((await dbRequests()).some((request) => request.path === '/users/teste.json')).toBe(false);
  expect(log.filter((line) => !line.startsWith('GET'))).toEqual([]);

  // Ainda aberto: conferir de novo diz que nada mudou.
  await open.getByRole('button', { name: 'Conferir' }).click();
  await expect(toast(page, 'O banco continua aberto')).toBeVisible();

  // Regras publicadas: o cartão dá lugar ao estado protegido.
  await authMock.lock();
  await open.getByRole('button', { name: 'Conferir' }).click();
  await expect(protection(page, 'locked')).toContainText('Seus dados estão protegidos');
  await expect(toast(page, 'Pronto: seus dados estão protegidos')).toBeVisible();
  await expect(protection(page, 'open')).toHaveCount(0);
  await expect(page.locator('main [data-page-title]')).toBeFocused(); // o botão tocado saiu da tela
});

test('o menu de Ajustes diz a situação da conta, com uma conferência do banco só', async ({ page }) => {
  const probes = async () => (await mock.log()).filter((line) => line === 'GET /users/teste.json').length;
  await authMock.unlock();
  await signIn(page);
  // Ao abrir o app pela primeira vez, os primeiros passos do Registrar conferem o banco uma vez.
  await expect.poll(probes).toBe(1);
  await page.getByRole('button', { name: 'Ajustes' }).click();
  const row = page.locator('[data-settings-row="conta"]');
  await expect(row).toHaveAccessibleDescription('Banco aberto: proteja seus dados');
  await expect(row).toHaveAttribute('data-tone', 'warn');
  await row.click();
  await expect(protection(page, 'open').first()).toBeVisible();
  // O menu e a página usam a mesma resposta: abrir os Ajustes custa um único GET sem token.
  expect(await probes()).toBe(2);

  await authMock.lock();
  await protection(page, 'open').getByRole('button', { name: 'Conferir' }).click();
  await expect(protection(page, 'locked')).toBeVisible();
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(row).toHaveAccessibleDescription(ACCOUNT.email);
  await expect(row).toHaveAttribute('data-tone', 'calm');
});

test('banco protegido: estado calmo, com a dica de desativar novos cadastros', async ({ page }) => {
  await signIn(page);
  await openSettings(page);
  const locked = protection(page, 'locked');
  await expect(locked).toContainText('Seus dados estão protegidos');
  await expect(locked).toContainText('O banco só aceita a sua conta');
  await expect(page.locator('[data-rules]')).toHaveCount(0);

  // As conferências (a da primeira abertura do app e a de abrir a conta) são GETs sem token, recusados
  // pelo banco.
  const probe = { method: 'GET', path: '/users/teste.json', token: 'none', status: 401 };
  const probes = async () => (await dbRequests()).filter((request) => request.token === 'none');
  await expect.poll(probes).toEqual([probe, probe]);

  const tip = page.locator('[data-signup-tip]');
  await expect(tip).toContainText('Desligar novos cadastros');
  await expect(tip).toContainText('Opcional');
  // O banco de teste não é um projeto do Firebase: o link leva à página inicial do console.
  await expect(tip.getByRole('link', { name: /Desligar novos cadastros/ })).toHaveAttribute(
    'href',
    'https://console.firebase.google.com/',
  );
  await tip.getByRole('button', { name: /Já desliguei os novos cadastros/ }).click();
  await expect(tip).toHaveCount(0);
  // Banco que se sabe protegido: reabrir o app não pergunta de novo; só a página da conta confere.
  await page.reload();
  await appIsOpen(page);
  await openSettings(page);
  await expect(protection(page, 'locked')).toBeVisible();
  await expect(page.locator('[data-signup-tip]')).toHaveCount(0);
  await expect.poll(probes).toEqual([probe, probe, probe]);
});

test('sem conexão com o banco, a proteção aparece como não conferida, e dá para conferir depois', async ({ page }) => {
  await signIn(page);
  await mock.offline(true);
  await openSettings(page);
  const unknown = protection(page, 'unknown');
  await expect(unknown).toContainText('Proteção não conferida');
  await expect(unknown).toContainText('Sem conexão com o banco');

  await mock.offline(false);
  await unknown.getByRole('button', { name: 'Conferir a proteção de novo' }).click();
  await expect(protection(page, 'locked')).toContainText('Seus dados estão protegidos');
});

test('sair: confirma, avisa das alterações não enviadas e mantém os dados no aparelho', async ({ page }) => {
  await signIn(page);
  const today = await todayIn(page);
  // Um registro salvo sem conexão fica pendente.
  await mock.offline(true);
  await saveToday(page);
  await expect(toast(page, 'Sem conexão: salvo no aparelho')).toBeVisible();

  await openSettings(page);
  await page.getByRole('button', { name: 'Sair' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sair da conta?' });
  await expect(dialog).toContainText('Seus dados continuam guardados neste aparelho.');
  await expect(dialog.locator('[data-signout-pending]')).toContainText(
    'Há 1 alteração que ainda não foi enviada. Ela fica guardada neste aparelho e é enviada quando você entrar de novo.',
  );

  // Cancelar não muda nada.
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-account-email]')).toHaveText(ACCOUNT.email);

  await page.getByRole('button', { name: 'Sair' }).click();
  await dialog.getByRole('button', { name: 'Sair' }).click();
  await loginIsOpen(page);
  await expect(page.locator('[data-session-notice]')).toHaveCount(0); // saiu porque quis: sem aviso
  expect(await session(page)).toBeNull();
  // Os dados e a fila continuam no aparelho.
  expect(Object.keys(await pendingQueue(page))).toEqual([today]);
  expect(await page.evaluate(() => localStorage.getItem('diet-entries'))).not.toBeNull();

  // De volta, com conexão: o registro pendente é enviado.
  await mock.offline(false);
  await submitLogin(page);
  await appIsOpen(page);
  await expect.poll(async () => (await mock.entries())[today]).toMatchObject({ date: today, diet: false });
});

test('sair em uma aba encerra a sessão na outra', async ({ page, context }) => {
  await signIn(page);
  const other = await context.newPage();
  await other.goto('/');
  await appIsOpen(other);

  await openSettings(other);
  await other.getByRole('button', { name: 'Sair' }).click();
  await other.getByRole('dialog', { name: 'Sair da conta?' }).getByRole('button', { name: 'Sair' }).click();
  await loginIsOpen(other);

  await loginIsOpen(page);
  await other.close();
});

// --- App Android ---

test('app Android: a sessão é entregue ao código nativo ao entrar, e retirada ao sair', async ({ page }) => {
  await fakeAndroid(page);
  await page.goto('/');
  await loginIsOpen(page);
  // Ao abrir, sem sessão: o nativo é avisado de que não há ninguém conectado.
  await expect.poll(async () => (await nativeState(page)).cloudAuth).toEqual([null]);

  await submitLogin(page);
  await appIsOpen(page);
  const stored = await session(page);
  await expect
    .poll(async () => (await nativeState(page)).cloudAuth.at(-1))
    .toEqual({ apiKey: API_KEY, tokenUrl: TOKEN_URL, refreshToken: stored.refreshToken });
  expect(TOKEN_URL.startsWith(MOCK)).toBe(true);

  // Depois de recarregar, a sessão guardada é entregue de novo.
  await page.reload();
  await appIsOpen(page);
  await expect.poll(async () => (await nativeState(page)).cloudAuth.at(-1)).toMatchObject({ apiKey: API_KEY });

  await openSettings(page);
  await page.getByRole('button', { name: 'Sair' }).click();
  await page.getByRole('dialog', { name: 'Sair da conta?' }).getByRole('button', { name: 'Sair' }).click();
  await loginIsOpen(page);
  await expect.poll(async () => (await nativeState(page)).cloudAuth.at(-1)).toBeNull();
});

test('app Android: ao voltar para a tela, a proteção do banco é conferida de novo', async ({ page }) => {
  await fakeAndroid(page);
  await authMock.unlock();
  await signIn(page);
  await page.getByRole('dialog', { name: 'Abrir com a digital?' }).getByRole('button', { name: 'Agora não' }).click();
  await openSettings(page);
  await expect(protection(page, 'open')).toBeVisible();

  // A pessoa foi ao console, publicou as regras e voltou para o app.
  await authMock.lock();
  await page.evaluate(() => window.__native.resume());
  await expect(protection(page, 'locked')).toContainText('Seus dados estão protegidos');
  await expect(toast(page, 'Pronto: seus dados estão protegidos')).toBeVisible();
});
