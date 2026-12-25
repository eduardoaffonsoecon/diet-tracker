import { readFile } from 'node:fs/promises';
import { addDays } from '../../src/lib/dates.js';
import { formatSteps, normalizeSteps, stepsChartData, summarizeSteps } from '../../src/lib/steps.js';
import { MOCK, expect, leaveSettings, mock, openApp, openOtherExports, openSettingsPage, test } from './fixtures.js';
import { fakeAndroid, nativeState } from './native-fake.js';

// Passos (lidos do Samsung Health pelo app Android) e plano de caminhada.
// Os valores esperados saem do seed do mock (passos de 44 dias atrás até hoje), nunca de números fixos.

const GOAL = 8000; // meta padrão
const APK = 'https://github.com/eduardoaffonsoecon/diet-tracker/releases/latest/download/diet-tracker.apk';

const seedSteps = async () => normalizeSteps(await mock.steps());
const writes = async () => (await mock.log()).filter((line) => !line.startsWith('GET'));
const putSteps = (date, count) =>
  fetch(`${MOCK}/users/teste/steps/${date}.json`, {
    method: 'PUT',
    body: JSON.stringify({ count, source: 'health-connect', updatedAt: new Date().toISOString() }),
  });

// "Hoje" no fuso dos testes (o mesmo do mock), para montar os dados antes de abrir o app.
const todaySP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const monthName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' });

async function todayIn(page) {
  return page.evaluate(() => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

const stepsCard = (page) => page.locator('[data-steps-card]');
const stripDay = (page, index) => page.getByRole('group', { name: 'Escolher dia' }).getByRole('button').nth(index);

const openSettings = (page) => openSettingsPage(page, 'passos');

test('Registrar mostra os passos do dia, com o progresso até a meta e a fonte', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const steps = await seedSteps();
  const count = steps[today].count;
  expect(count).toBeLessThan(GOAL);

  const card = stepsCard(page);
  await expect(card).toBeVisible();
  await expect(card.getByRole('heading', { name: 'Passos' })).toBeVisible();
  await expect(card).toContainText(`${formatSteps(count)}passos`);
  await expect(card).toContainText(
    `${Math.round((count / GOAL) * 100)}% da meta · faltam ${formatSteps(GOAL - count)}`,
  );
  // A fonte e a hora da atualização, em uma linha só.
  await expect(card.getByText(/^Samsung Health · atualizado às \d\d:\d\d$/)).toBeVisible();
  await expect(card).not.toContainText('Meta atingida');
  // No site não há botão de ler de novo (só o app Android lê o Health Connect).
  await expect(card.getByRole('button')).toHaveCount(0);

  // Ontem, acima da meta (gravado pelo "celular" antes de abrir o dia).
  await putSteps(addDays(today, -1), 9120);
  await page.reload();
  await stripDay(page, 5).click();
  await expect(card).toContainText('9.120passos');
  await expect(card).toContainText('Meta atingida');
  await expect(card).toContainText('Meta de 8.000 · +1.120');
});

test('sem nenhum passo sincronizado, o site não mostra o cartão de passos', async ({ page }) => {
  await fetch(`${MOCK}/users/teste/steps.json`, { method: 'DELETE' });
  await openApp(page);
  await expect(page.getByRole('heading', { name: 'Dieta', exact: true })).toBeVisible();
  await expect(stepsCard(page)).toHaveCount(0);
  await expect(page.getByText(/passos/i)).toHaveCount(0);

  // Com passos em outros dias, um dia sem dado mostra só uma linha discreta.
  const today = await todayIn(page);
  await putSteps(addDays(today, -3), 7000);
  await page.reload();
  await expect(page.getByText('Os passos de hoje aparecem quando o app Android sincronizar.')).toBeVisible();
  await expect(stepsCard(page)).toHaveCount(0);
});

test('Histórico mostra os passos em cada registro e no detalhe do calendário', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const steps = await seedSteps();
  const entries = Object.values(await mock.entries()).sort((a, b) => b.date.localeCompare(a.date));
  const latest = entries[0];
  const reached = entries.find((e) => steps[e.date].count >= GOAL);

  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  const rows = page.getByRole('button', { name: /^Editar registro de / });
  await expect(rows.first()).toContainText(`${formatSteps(steps[latest.date].count)} passos`);
  // A etiqueta fica logo depois da dieta, e a meta batida é falada.
  const row = page.getByRole('button', {
    name: new RegExp(`^Editar registro de \\S+ ${Number(reached.date.slice(8))} de ${monthName(reached.date)}:`),
  });
  await expect(row).toHaveAccessibleName(
    new RegExp(`: Dieta (não )?cumprida,\\s*${formatSteps(steps[reached.date].count)} passos, meta de passos atingida`),
  );

  // Calendário: hoje ainda não tem registro, mas tem passos; ontem tem os dois.
  await page.getByRole('button', { name: 'Calendário', exact: true }).click();
  const detail = page.getByRole('region', { name: /^Detalhes de / });
  const stepsRow = detail.getByRole('listitem').filter({ hasText: 'Passos' });
  await page.locator(`[data-day="${today}"]`).click();
  await expect(stepsRow).toContainText(`${formatSteps(steps[today].count)} de 8.000`);

  if (latest.date.slice(0, 7) !== today.slice(0, 7)) await page.getByRole('button', { name: 'Mês anterior' }).click();
  await page.locator(`[data-day="${latest.date}"]`).click();
  const count = steps[latest.date].count;
  await expect(stepsRow).toContainText(
    count >= GOAL ? `${formatSteps(count)} · meta atingida` : `${formatSteps(count)} de 8.000`,
  );
});

test('Relatório mostra os passos por dia, a média e os dias na meta', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const steps = await seedSteps();

  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  for (const [range, button] of [
    [14, '14d'],
    ['all', 'Tudo'],
  ]) {
    await page.getByRole('button', { name: button, exact: true }).click();
    const from = range === 'all' ? null : addDays(today, -(range - 1));
    const summary = summarizeSteps(steps, from, today, GOAL);
    const data = stepsChartData(steps, from, today, GOAL);

    const figure = page.getByRole('figure', { name: /^Passos por dia/ });
    await expect(figure).toBeVisible();
    await expect(figure).toContainText('meta: 8.000');
    await expect(figure.getByRole('definition').first()).toHaveText(`${formatSteps(summary.average)}passos`);
    await expect(figure.getByRole('definition').nth(1)).toHaveText(`${summary.atGoal}de ${summary.days}`);
    // Tabela para leitores de tela: um dia por linha, com a meta batida dita por extenso.
    const table = figure.getByRole('table');
    await expect(table.getByRole('row')).toHaveCount(data.length + 1);
    const best = data.filter((d) => d.reached).at(-1);
    const [y, m, d] = best.date.split('-');
    await expect(table.getByRole('row', { name: new RegExp(`${d}/${m}/${y}`) })).toContainText(
      `${formatSteps(best.steps)} passos · meta atingida`,
    );
    // A meta é uma linha tracejada no gráfico.
    await expect(figure.locator('.recharts-reference-line line')).toHaveAttribute('stroke-dasharray', '5 4');
  }
});

test('o plano de caminhada e a meta de passos ficam salvos na nuvem', async ({ page }) => {
  await openApp(page);
  const section = await openSettings(page);

  // Padrões: meta de 8.000 e o lembrete desligado, só com a linha que o liga.
  const goal = section.getByRole('group', { name: 'Meta de passos por dia' });
  await expect(goal.locator('output')).toHaveText('8.000');
  const reminder = section.getByRole('switch', { name: 'Lembrete de caminhada' });
  const onlyBelow = section.getByRole('switch', { name: 'Só se eu ainda não bati a meta' });
  await expect(reminder).toHaveAttribute('aria-checked', 'false');
  await expect(section.locator('[data-next-reminder]')).toHaveCount(0);
  await expect(section.getByRole('group', { name: /^Dias de caminhada/ })).toHaveCount(0);
  await expect(onlyBelow).toHaveCount(0);

  // Ligado, aparece o plano: segunda, quarta e sexta às 18:00, só abaixo da meta.
  await reminder.click();
  await expect(reminder).toHaveAttribute('aria-checked', 'true');
  await expect(section.getByLabel('Horário', { exact: true })).toHaveValue('18:00');
  await expect(onlyBelow).toHaveAttribute('aria-checked', 'true');
  const days = section.getByRole('group', { name: /^Dias de caminhada/ });
  for (const [name, pressed] of [
    ['domingo', false],
    ['segunda-feira', true],
    ['terça-feira', false],
    ['quarta-feira', true],
    ['quinta-feira', false],
    ['sexta-feira', true],
    ['sábado', false],
  ]) {
    await expect(days.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', String(pressed));
  }

  await section.getByRole('button', { name: 'Aumentar meta de passos por dia' }).click();
  await expect(goal.locator('output')).toHaveText('8.500');
  await days.getByRole('button', { name: 'segunda-feira' }).click();
  await days.getByRole('button', { name: 'terça-feira' }).click();
  await section.getByLabel('Horário', { exact: true }).fill('07:30');
  await onlyBelow.click();

  await expect
    .poll(async () => (await mock.settings())?.walkPlan)
    .toEqual({ enabled: true, days: [2, 3, 5], time: '07:30', onlyIfBelowGoal: false });
  expect((await mock.settings()).stepGoal).toBe(8500);
  expect(new Set(await writes())).toEqual(new Set(['PATCH /users/teste/settings.json']));
  await expect(section.locator('[data-next-reminder]')).toHaveText(
    /^Próximo lembrete: (hoje|amanhã|terça|quarta|sexta)(-feira)?, 07:30.* · no app Android$/,
  );
  await expect(section.getByText('Terça, quarta e sexta, às 07:30')).toBeVisible();

  // Sem a cópia local (outro aparelho), tudo volta da nuvem.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const again = await openSettings(page);
  await expect(again.getByRole('group', { name: 'Meta de passos por dia' }).locator('output')).toHaveText('8.500');
  await expect(again.getByRole('button', { name: 'terça-feira' })).toHaveAttribute('aria-pressed', 'true');
  await expect(again.getByRole('button', { name: 'segunda-feira' })).toHaveAttribute('aria-pressed', 'false');
  await expect(again.getByLabel('Horário', { exact: true })).toHaveValue('07:30');
  await expect(again.getByRole('switch', { name: 'Lembrete de caminhada' })).toHaveAttribute('aria-checked', 'true');
  await expect(again.getByRole('switch', { name: 'Só se eu ainda não bati a meta' })).toHaveAttribute(
    'aria-checked',
    'false',
  );

  // A nova meta vale no Registrar.
  await leaveSettings(page);
  const todaySteps = (await seedSteps())[await todayIn(page)].count;
  await expect(stepsCard(page)).toContainText(`faltam ${formatSteps(8500 - todaySteps)}`);
});

test('o backup leva os passos, e importar devolve só os dias novos ou diferentes', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const steps = await seedSteps();
  await openSettingsPage(page, 'backup');
  await openOtherExports(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Exportar backup \(JSON\)/ }).click(),
  ]);
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(normalizeSteps(exported.steps)).toEqual(steps);
  await expect(page.getByRole('status').filter({ hasText: 'Backup exportado' })).toContainText(
    `e passos de ${Object.keys(steps).length} dias`,
  );

  // Só passos: um dia igual ao da nuvem, um diferente e um que a nuvem não tem.
  const [same, changed, missing] = [addDays(today, -1), addDays(today, -2), addDays(today, -60)];
  const backup = {
    app: 'diet-tracker',
    version: 1,
    exportedAt: new Date().toISOString(),
    entries: [],
    steps: {
      [same]: steps[same],
      [changed]: { ...steps[changed], count: steps[changed].count + 500 },
      [missing]: { count: 6100, source: 'health-connect', updatedAt: `${missing}T23:00:00.000Z` },
    },
  };
  await page.getByLabel(/^Importar backup/).setInputFiles({
    name: 'passos.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  const dialog = page.getByRole('dialog', { name: 'Importar backup' });
  await expect(dialog).toHaveAccessibleDescription(/^passos de 3 dias · exportado em /);
  await expect(dialog).toContainText('Passos de 3 dias: 2 dias novos ou diferentes entram no lugar dos atuais.');
  await dialog.getByRole('button', { name: 'Importar' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Backup importado' })).toContainText(
    'Backup importado: passos de 2 dias',
  );
  expect((await writes()).sort()).toEqual(
    [`PUT /users/teste/steps/${changed}.json`, `PUT /users/teste/steps/${missing}.json`].sort(),
  );
  const after = await mock.steps();
  expect(after[changed].count).toBe(steps[changed].count + 500);
  expect(after[missing]).toEqual(backup.steps[missing]);
});

test('no site, Ajustes convida a instalar o app Android', async ({ page }) => {
  await openApp(page);
  const section = await openSettings(page);
  const card = section.locator('[data-install-card]');
  await expect(card.getByRole('heading', { name: 'Instale o app Android' })).toBeVisible();
  await expect(card.getByRole('link', { name: 'Baixar o app Android' })).toHaveAttribute('href', APK);
  // A situação do Health Connect e das notificações só existe no app.
  await expect(section.getByText('Samsung Health', { exact: true })).toHaveCount(0);
});

test.describe('no app Android (simulado)', () => {
  test('conectar o Samsung Health grava só os dias que mudaram e agenda os lembretes', async ({ page }) => {
    const today = todaySP();
    const cloud = await seedSteps();
    // O Health Connect tem os mesmos passos da nuvem, exceto hoje (mais passos) e anteontem.
    const days = Object.fromEntries(Object.entries(cloud).map(([date, day]) => [date, day.count]));
    days[today] = 6240;
    days[addDays(today, -2)] = cloud[addDays(today, -2)].count + 15;
    await fakeAndroid(page, { health: 'needs_permission', notifications: 'prompt', days });
    await openApp(page);

    // O plano vai para o app nativo a cada abertura, mesmo desligado (reinstalar o app o recupera).
    await expect
      .poll(async () => (await nativeState(page)).plans)
      .toEqual([{ enabled: false, days: [1, 3, 5], time: '18:00', onlyIfBelowGoal: true, stepGoal: 8000 }]);
    // Sem permissão: convite para conectar, no lugar do cartão.
    await expect(stepsCard(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Conectar Samsung Health' }).click();

    const card = stepsCard(page);
    await expect(card).toContainText('6.240passos');
    await expect(card.getByRole('button', { name: 'Ler os passos de novo' })).toBeVisible();
    await expect
      .poll(async () => (await writes()).filter((line) => line.includes('/steps/')).sort())
      .toEqual([`PUT /users/teste/steps/${addDays(today, -2)}.json`, `PUT /users/teste/steps/${today}.json`].sort());
    const saved = await mock.steps();
    expect(saved[today]).toEqual({ count: 6240, source: 'health-connect', updatedAt: expect.any(String) });
    const state = await nativeState(page);
    expect(state.calls).toContain(`readDailySteps ${addDays(today, -29)} ${today}`);

    // De volta ao app, lê de novo e grava só hoje.
    await page.evaluate(() => {
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      window.__native.days[`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`] = 7010;
      window.__native.resume();
    });
    await expect(card).toContainText('7.010passos');
    await expect.poll(async () => (await writes()).filter((line) => line.includes('/steps/')).length).toBe(3);

    // Ajustes: situação no celular e o lembrete, que pede as notificações antes de ligar.
    const section = await openSettings(page);
    await expect(section.locator('[data-status-row="health"]')).toContainText('Conectado');
    await expect(section.locator('[data-status-row="notifications"]')).toContainText('Ainda não permitidas');
    await expect(section.locator('[data-install-card]')).toHaveCount(0);
    await expect(section.getByText(/Alarmes e lembretes/)).toBeHidden();
    await section.getByText('Lembrete atrasado ou sumindo?').click();
    await expect(section.getByText(/Alarmes e lembretes/)).toBeVisible();

    await section.getByRole('switch', { name: 'Lembrete de caminhada' }).click();
    await expect(section.getByRole('switch', { name: 'Lembrete de caminhada' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(section.locator('[data-status-row="notifications"]')).toContainText('Permitidas');
    await expect.poll(async () => (await mock.settings())?.walkPlan?.enabled).toBe(true);
    const after = await nativeState(page);
    expect(after.calls.indexOf('requestNotificationPermission')).toBeLessThan(
      after.calls.lastIndexOf('scheduleWalkReminders'),
    );
    expect(after.plans.at(-1)).toEqual({
      enabled: true,
      days: [1, 3, 5],
      time: '18:00',
      onlyIfBelowGoal: true,
      stepGoal: 8000,
    });
    await expect(section.locator('[data-next-reminder]')).toHaveText(/^Próximo lembrete: .+, 18:00/);

    // Mudar a meta reagenda com a nova meta.
    await section.getByRole('button', { name: 'Aumentar meta de passos por dia' }).click();
    await expect.poll(async () => (await nativeState(page)).plans.at(-1).stepGoal).toBe(8500);
  });

  test('depois de recusas, o convite passa a abrir o Health Connect', async ({ page }) => {
    await fakeAndroid(page, { health: 'needs_permission', grantHealth: 'needs_permission' });
    await openApp(page);
    await page.getByRole('button', { name: 'Conectar Samsung Health' }).click();
    const open = page.getByRole('button', { name: 'Abrir o Health Connect' });
    await expect(open).toBeVisible();
    await expect(page.getByText(/Permissões de apps → Áureo/)).toBeVisible();
    await open.click();
    await expect.poll(async () => (await nativeState(page)).calls).toContain('openHealthSettings');
  });

  test('Health Connect ausente leva à instalação', async ({ page }) => {
    await fakeAndroid(page, { health: 'not_installed' });
    await openApp(page);
    await page.getByRole('button', { name: 'Instalar o Health Connect' }).click();
    await expect.poll(async () => (await nativeState(page)).calls).toContain('openHealthSettings');
    const section = await openSettings(page);
    await expect(section.locator('[data-status-row="health"]')).toContainText('Instale o Health Connect');
    await expect(section.getByRole('button', { name: 'Instalar o Health Connect' })).toBeVisible();
  });

  test('com as notificações negadas, o lembrete não liga', async ({ page }) => {
    await fakeAndroid(page, { health: 'granted', notifications: 'prompt', grantNotifications: 'denied' });
    await openApp(page);
    const section = await openSettings(page);
    const reminder = section.getByRole('switch', { name: 'Lembrete de caminhada' });
    await reminder.click();
    await expect(page.getByRole('status').filter({ hasText: 'Permita as notificações' })).toBeVisible();
    await expect(reminder).toHaveAttribute('aria-checked', 'false');
    await expect(section.locator('[data-status-row="notifications"]')).toContainText('Bloqueadas');
    await expect(section.getByRole('button', { name: 'Abrir os ajustes de notificação' })).toBeVisible();
    expect((await mock.settings())?.walkPlan).toBeUndefined();
  });

  test('lembrete ligado no site, sem notificações permitidas no celular: aviso no lugar do próximo lembrete', async ({
    page,
  }) => {
    await fetch(`${MOCK}/users/teste/settings.json`, {
      method: 'PUT',
      body: JSON.stringify({ walkPlan: { enabled: true, days: [1, 3, 5], time: '18:00', onlyIfBelowGoal: true } }),
    });
    await fakeAndroid(page, { health: 'granted', notifications: 'prompt' });
    await openApp(page);
    const section = await openSettings(page);
    await expect(section.getByRole('switch', { name: 'Lembrete de caminhada' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(section.locator('[data-next-reminder]')).toContainText('as notificações não estão permitidas');
    await expect.poll(async () => (await nativeState(page)).plans.at(-1)?.enabled).toBe(true);
  });

  test('ao voltar para o app, o plano alterado em outro aparelho chega aos lembretes', async ({ page }) => {
    await fetch(`${MOCK}/users/teste/settings.json`, {
      method: 'PUT',
      body: JSON.stringify({ walkPlan: { enabled: true, days: [1, 3, 5], time: '18:00', onlyIfBelowGoal: true } }),
    });
    await fakeAndroid(page, { health: 'granted', notifications: 'granted' });
    await openApp(page);
    await expect.poll(async () => (await nativeState(page)).plans.at(-1)?.time).toBe('18:00');

    // No site: só o horário muda (PATCH de um caminho, como o app faz).
    await fetch(`${MOCK}/users/teste/settings.json`, {
      method: 'PATCH',
      body: JSON.stringify({ 'walkPlan/time': '07:00' }),
    });
    await page.evaluate(() => window.__native.resume());
    await expect.poll(async () => (await nativeState(page)).plans.at(-1)?.time).toBe('07:00');
    expect((await nativeState(page)).plans.at(-1).days).toEqual([1, 3, 5]);
  });
});
