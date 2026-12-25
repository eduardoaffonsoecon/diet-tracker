import { nextWeighInDate } from '../../src/lib/weighin.js';
import { MOCK, expect, leaveSettings, mock, openApp, openSettingsPage, test } from './fixtures.js';
import { fakeAndroid, nativeState } from './native-fake.js';

// Sono, exercício e peso do Samsung Health no Registrar (preenchidos sozinhos nos campos vazios) e
// lembrete de registro. O app Android é simulado por native-fake.js; os registros do mock não mudam
// (hoje nunca tem registro no seed; ontem tem).

const todaySP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const shift = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const ALL = { sleep: true, exercise: true, weight: true };
// O relógio: 7 h 12 de sono, 35 min de caminhada e uma pesagem de 82,44 kg.
const watchDay = () => ({ sleepMinutes: 432, exercises: [{ type: 'walking', minutes: 35 }], weightKg: 82.44 });

const form = (page) => page.locator('form');
const note = (page) => page.locator('[data-health-note]');
const tags = (page) => form(page).locator('[data-health-tag]');
const tag = (page, field) => form(page).locator(`[data-health-tag="${field}"]`);
const pressed = (page, group, name) =>
  page.getByRole('group', { name: group }).getByRole('button', { name, exact: true });
const weightInput = (page) => form(page).getByLabel(/Peso \(kg\)/);
const formStatus = (page) =>
  form(page).getByText(
    /^(Novo registro|Alterações não salvas|Registro salvo|Dados do Samsung Health ainda não salvos)$/,
  );

async function openSettings(page) {
  await openSettingsPage(page, 'passos');
}

test.describe('Samsung Health no Registrar', () => {
  test('preenche sozinho os campos vazios, com a etiqueta, sem salvar e sem contar como alteração', async ({
    page,
  }) => {
    const today = todaySP();
    await fakeAndroid(page, { health: 'granted', permissions: ALL, summaries: { [today]: watchDay() } });
    await openApp(page);

    await expect(note(page)).toHaveAttribute('data-health-note', 'filled');
    await expect(note(page)).toContainText('Sono, exercício e peso preenchidos pelo Samsung Health');
    await expect(note(page)).toContainText('sono 7 h 12 · caminhada 35 min · 82,4 kg');

    await expect(pressed(page, 'Tipo de exercício', 'Caminhada')).toHaveAttribute('aria-pressed', 'true');
    await expect(pressed(page, 'Duração do exercício', '35 min')).toHaveAttribute('aria-pressed', 'true');
    await expect(pressed(page, 'Horas de sono', '6–8 h')).toHaveAttribute('aria-pressed', 'true');
    await expect(weightInput(page)).toHaveValue('82,4');
    await expect(tags(page)).toHaveCount(3);
    await expect(tag(page, 'sleep')).toHaveText('Preenchido pelo Samsung Health');
    // A leitura foi do dia aberto.
    expect((await nativeState(page)).calls).toContain(`readDaySummary ${today}`);

    // Nada foi gravado: os valores entram quando a pessoa toca em Salvar.
    expect((await mock.entries())[today]).toBeUndefined();
    await expect(formStatus(page)).toHaveText('Novo registro');

    await page.getByRole('button', { name: 'Salvar registro' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Registro salvo' })).toBeVisible();
    expect((await mock.entries())[today]).toMatchObject({
      date: today,
      exercise: 'Caminhada',
      exerciseMinutes: 35,
      sleepCategory: '6-8h',
      sleepOk: true,
      weight: 82.4,
    });
    // Gravado: deixa de ser "preenchido" (sem etiquetas) e a linha só mostra os números.
    await expect(tags(page)).toHaveCount(0);
    await expect(note(page)).toHaveAttribute('data-health-note', 'info');
    await expect(page.getByRole('button', { name: 'Tudo salvo' })).toBeVisible();
  });

  test('nunca muda o que está gravado nem o que a pessoa escolheu; mexer tira a etiqueta', async ({ page }) => {
    const today = todaySP();
    const yesterday = shift(today, -1);
    const saved = (await mock.entries())[Object.keys(await mock.entries()).find((id) => id.startsWith(yesterday))];
    expect(saved.sleepCategory).toBeTruthy();
    await fakeAndroid(page, {
      health: 'granted',
      permissions: ALL,
      summaries: { [today]: watchDay(), [yesterday]: { sleepMinutes: 300, exercises: [], weightKg: null } },
    });
    await openApp(page);

    // Hoje: a pessoa troca o sono antes de salvar; a etiqueta some e o valor dela fica.
    await expect(tag(page, 'sleep')).toHaveCount(1);
    await pressed(page, 'Horas de sono', '> 8 h').click();
    await expect(pressed(page, 'Horas de sono', '> 8 h')).toHaveAttribute('aria-pressed', 'true');
    await expect(tag(page, 'sleep')).toHaveCount(0);
    await expect(tag(page, 'exercise')).toHaveCount(1);
    await expect(note(page)).toContainText('Exercício e peso preenchidos pelo Samsung Health');
    await expect(formStatus(page)).toHaveText('Novo registro');

    // Apaga o peso: continua vazio, mesmo quando os dados do relógio são lidos de novo.
    await weightInput(page).fill('');
    await page.evaluate((day) => {
      window.__native.summaries[day] = {
        sleepMinutes: 432,
        exercises: [{ type: 'walking', minutes: 50 }],
        weightKg: 81,
      };
      window.__native.resume();
    }, today);
    // A caminhada ainda era do Samsung Health: acompanha os 50 min.
    await expect(pressed(page, 'Duração do exercício', '50 min')).toHaveAttribute('aria-pressed', 'true');
    await expect(pressed(page, 'Horas de sono', '> 8 h')).toHaveAttribute('aria-pressed', 'true');
    await expect(weightInput(page)).toHaveValue('');
    await expect(tag(page, 'weight')).toHaveCount(0);

    // Ontem tem registro: o sono, o exercício e o peso gravados não mudam.
    await page.getByRole('group', { name: 'Escolher dia' }).getByRole('button').nth(5).click();
    await expect(form(page).locator('h2')).toHaveText('Ontem');
    await expect(note(page)).toHaveAttribute('data-health-note', 'info');
    await expect(note(page)).toContainText('sono 5 h');
    await expect(tags(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Tudo salvo' })).toBeVisible();
    await expect(formStatus(page)).toHaveText('Registro salvo');
  });

  test('sem as permissões de sono, exercício e peso, nada aparece', async ({ page }) => {
    const today = todaySP();
    await fakeAndroid(page, { health: 'granted', summaries: { [today]: watchDay() } });
    await openApp(page);
    await expect(page.locator('[data-steps-card]')).toBeVisible();
    await expect(note(page)).toHaveCount(0);
    await expect(tags(page)).toHaveCount(0);
    expect((await nativeState(page)).calls.some((call) => call.startsWith('readDaySummary'))).toBe(false);
  });

  test('na virada do dia, um formulário só com dados do Samsung Health passa para o novo dia', async ({ page }) => {
    const today = todaySP();
    await page.clock.install({ time: new Date(`${today}T23:58:00-03:00`) });
    await fakeAndroid(page, { health: 'granted', permissions: ALL, summaries: { [today]: watchDay() } });
    await openApp(page);
    await expect(note(page)).toHaveAttribute('data-health-note', 'filled');
    await expect(formStatus(page)).toHaveText('Novo registro');

    await page.clock.fastForward('03:00'); // 00:01 do dia seguinte
    await expect(page.locator('input[type="date"]')).toHaveValue(shift(today, 1));
    await expect(form(page).locator('h2')).toHaveText('Hoje');
    // O novo dia ainda não tem dados no relógio: nada preenchido.
    await expect(note(page)).toHaveCount(0);
    await expect(pressed(page, 'Tipo de exercício', 'Caminhada')).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('Conectar sono, exercício, peso e batimentos', () => {
  test('pede só os tipos que faltam e lida com a concessão parcial', async ({ page }) => {
    const today = todaySP();
    await fakeAndroid(page, {
      health: 'granted',
      notifications: 'granted',
      grantTypes: ['sleep', 'weight'],
      summaries: { [today]: watchDay() },
    });
    await openApp(page);
    await expect(note(page)).toHaveCount(0);
    await openSettings(page);

    const row = page.locator('[data-status-row="health-data"]');
    await expect(row).toContainText('Dados do relógio');
    await expect(row).toContainText('Sono, exercício e batimentos, pelo Samsung Health');
    await expect(row.getByRole('listitem')).toHaveText([
      'Sono: não conectado',
      'Exercício: não conectado',
      'Peso · opcional: não conectado',
      'Batimentos: não conectado',
    ]);
    await expect(page.locator('[data-status-row="health"]')).toContainText(
      'Conectado · passos lidos pelo Health Connect',
    );

    await row.getByRole('button', { name: 'Conectar mais dados do Samsung Health' }).click();
    await expect
      .poll(async () => (await nativeState(page)).calls)
      .toContain('requestHealthPermissions sleep,exercise,weight,heart');
    // O exercício e os batimentos foram negados: continua o botão; o resto aparece conectado.
    await expect(row.getByRole('listitem')).toHaveText([
      'Sono: conectado',
      'Exercício: não conectado',
      'Peso: conectado',
      'Batimentos: não conectado',
    ]);
    await expect(page.locator('[data-status-row="health"]')).toContainText('Conectado · passos, sono e peso');
    await expect(row).toContainText('Conecte o que falta');

    // Pedir de novo sem mudar nada: o botão passa a abrir o Health Connect.
    await row.getByRole('button', { name: 'Conectar mais dados do Samsung Health' }).click();
    await expect.poll(async () => (await nativeState(page)).calls).toContain('requestHealthPermissions exercise,heart');
    await row.getByRole('button', { name: 'Abrir o Health Connect' }).click();
    await expect.poll(async () => (await nativeState(page)).calls).toContain('openHealthSettings');

    // No Registrar, o que foi permitido já preenche (sono e peso; o exercício fica para a pessoa).
    await leaveSettings(page);
    await expect(note(page)).toContainText('Sono e peso preenchidos pelo Samsung Health');
    await expect(pressed(page, 'Tipo de exercício', 'Caminhada')).toHaveAttribute('aria-pressed', 'false');
  });

  test('sem o peso conectado, o que o relógio mede basta: o botão some', async ({ page }) => {
    await fakeAndroid(page, {
      health: 'granted',
      permissions: { sleep: true, exercise: true, weight: false, heart: true },
    });
    await openApp(page);
    await openSettings(page);
    const row = page.locator('[data-status-row="health-data"]');
    await expect(row.getByRole('listitem')).toHaveText([
      'Sono: conectado',
      'Exercício: conectado',
      'Peso · opcional: não conectado',
      'Batimentos: conectado',
    ]);
    await expect(row.getByRole('button')).toHaveText(['Conferir a ligação']);
  });
});

test.describe('Lembrete de registro', () => {
  test('liga, muda o horário, salva na nuvem parte por parte e chega ao app Android', async ({ page }) => {
    await fakeAndroid(page, { health: 'granted', notifications: 'granted' });
    await openApp(page);
    // Ao abrir: o app recebe o destino na nuvem, o plano (desligado, com a pesagem no domingo, o
    // padrão de settings.weighInDay) e os dias registrados.
    await expect.poll(async () => (await nativeState(page)).syncTarget).toEqual({ databaseUrl: MOCK, userId: 'teste' });
    await expect
      .poll(async () => (await nativeState(page)).logPlans.at(-1))
      .toEqual({ enabled: false, time: '21:00', weighInDay: 0, photosFrom: nextWeighInDate(todaySP(), 0) });
    const days = (await nativeState(page)).loggedDays;
    expect(days.length).toBeGreaterThan(0);
    expect(days).toEqual([...days].sort());
    expect(days).not.toContain(todaySP());

    await openSettings(page);
    const section = page.getByRole('group', { name: 'Lembrete de registro' });
    const toggle = section.getByRole('switch', { name: 'Lembrar de registrar o dia' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    // Desligado, só a linha que liga: o horário e o próximo aviso aparecem depois.
    await expect(section.locator('[data-next-log-reminder]')).toHaveCount(0);
    await expect(section.getByLabel('Horário', { exact: true })).toHaveCount(0);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(section).toContainText('Todo dia às 21:00, se o dia ainda não tiver registro');
    await expect(section.locator('[data-next-log-reminder]')).toContainText('Próximo lembrete:');
    // Só a parte que mudou vai para a nuvem (o horário padrão continua vindo dos ajustes).
    await expect.poll(async () => (await mock.settings())?.logReminder).toEqual({ enabled: true });
    await expect.poll(async () => (await nativeState(page)).logPlans.at(-1)?.enabled).toBe(true);

    await section.getByLabel('Horário', { exact: true }).fill('22:15');
    await expect.poll(async () => (await mock.settings())?.logReminder).toEqual({ enabled: true, time: '22:15' });
    await expect
      .poll(async () => (await nativeState(page)).logPlans.at(-1))
      .toEqual({ enabled: true, time: '22:15', weighInDay: 0, photosFrom: nextWeighInDate(todaySP(), 0) });
    const patches = (await mock.log()).filter((line) => line.startsWith('PATCH') && line.includes('settings'));
    expect(patches.length).toBeGreaterThan(0);

    // Trocar o dia da pesagem nos Ajustes chega ao lembrete (o texto do aviso muda nesse dia).
    await openSettingsPage(page, 'metas');
    const weighInDays = page.getByRole('radiogroup', { name: 'Dia da pesagem' });
    await weighInDays.locator('label').filter({ hasText: 'quarta-feira' }).click();
    await expect(weighInDays.getByRole('radio', { name: 'quarta-feira' })).toBeChecked();
    await expect
      .poll(async () => (await nativeState(page)).logPlans.at(-1))
      .toEqual({ enabled: true, time: '22:15', weighInDay: 3, photosFrom: nextWeighInDate(todaySP(), 3) });

    // Recarregar mantém (vem da nuvem).
    await page.reload();
    await expect(page.getByRole('button', { name: /Sincronizar agora/ })).toBeVisible();
    await openSettings(page);
    await expect(section.getByRole('switch', { name: 'Lembrar de registrar o dia' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(section.getByLabel('Horário', { exact: true })).toHaveValue('22:15');
  });

  test('salvar o dia avisa o app Android (o lembrete de hoje não toca)', async ({ page }) => {
    const today = todaySP();
    await fakeAndroid(page, { health: 'granted', notifications: 'granted' });
    await openApp(page);
    await expect.poll(async () => (await nativeState(page)).loggedDays?.length ?? 0).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Salvar registro' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Registro salvo' })).toBeVisible();
    await expect.poll(async () => (await nativeState(page)).loggedDays.at(-1)).toBe(today);
  });

  test('widgets da tela inicial: recebem a sequência, a meta de passos e a dieta dos últimos dias, e mudam quando o dia é salvo', async ({
    page,
  }) => {
    const today = todaySP();
    await fakeAndroid(page, { health: 'granted', notifications: 'granted' });
    await openApp(page);
    const widget = async () => (await nativeState(page)).widget;
    await expect.poll(widget).toMatchObject({ date: today, stepGoal: 8000 });
    // Só a data, a sequência, a meta e, de cada dia recente com registro, se a dieta foi cumprida:
    // nada mais sai do app para a tela inicial.
    const before = await widget();
    expect(Object.keys(before).sort()).toEqual(['date', 'dietDays', 'stepGoal', 'streak']);
    const days = Object.entries(before.dietDays);
    expect(days.length).toBeGreaterThan(0);
    expect(days.length).toBeLessThanOrEqual(14);
    for (const [date, met] of days) {
      expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(date < today).toBe(true);
      expect(typeof met).toBe('boolean');
    }
    // "Segui" já vem escolhido: salvar hoje soma um dia à sequência e marca o dia no widget Semana.
    await page.getByRole('button', { name: 'Salvar registro' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Registro salvo' })).toBeVisible();
    await expect.poll(async () => (await widget()).streak).toBe(before.streak + 1);
    expect((await widget()).dietDays[today]).toBe(true);
  });

  test('com as notificações negadas, não liga e avisa', async ({ page }) => {
    await fakeAndroid(page, { health: 'granted', notifications: 'prompt', grantNotifications: 'denied' });
    await openApp(page);
    await openSettings(page);
    const section = page.getByRole('group', { name: 'Lembrete de registro' });
    await section.getByRole('switch', { name: 'Lembrar de registrar o dia' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Permita as notificações' })).toBeVisible();
    await expect(section.getByRole('switch', { name: 'Lembrar de registrar o dia' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect((await mock.settings())?.logReminder).toBeUndefined();
  });

  test('só o canal deste lembrete bloqueado no Android: não liga, e o de caminhada continua permitido', async ({
    page,
  }) => {
    await fakeAndroid(page, { health: 'granted', notifications: 'granted', logChannelBlocked: true });
    await openApp(page);
    await openSettings(page);
    const toggle = page
      .getByRole('group', { name: 'Lembrete de registro' })
      .getByRole('switch', { name: 'Lembrar de registrar o dia' });
    await toggle.click();
    await expect(page.getByRole('status').filter({ hasText: 'Permita as notificações' })).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    const walk = page.getByRole('switch', { name: /Lembrete de caminhada/ });
    await walk.click();
    await expect(walk).toHaveAttribute('aria-checked', 'true');
  });

  test('tocar no lembrete abre o Registrar no dia dele', async ({ page }) => {
    const yesterday = shift(todaySP(), -1);
    await fakeAndroid(page, { health: 'granted', notifications: 'granted' });
    // O toque chega antes de o app começar a ouvir (abertura pelo lembrete): o evento espera.
    await page.addInitScript((day) => window.__native.openRegister(day), yesterday);
    await openApp(page);
    await expect(form(page).locator('h2')).toHaveText('Ontem');

    await openSettings(page);
    await page.evaluate((day) => window.__native.openRegister(day), todaySP());
    await expect(form(page).locator('h2')).toHaveText('Hoje');
  });

  test('no site, a seção explica que o lembrete é do app Android', async ({ page }) => {
    await openApp(page);
    await openSettings(page);
    const section = page.getByRole('group', { name: 'Lembrete de registro' });
    await section.getByRole('switch', { name: 'Lembrar de registrar o dia' }).click();
    await expect(section.locator('[data-next-log-reminder]')).toContainText('no app Android');
    await expect.poll(async () => (await mock.settings())?.logReminder?.enabled).toBe(true);
  });
});
