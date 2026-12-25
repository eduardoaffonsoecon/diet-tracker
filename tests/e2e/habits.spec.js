import { readFile } from 'node:fs/promises';
import {
  expect,
  leaveSettings,
  MOCK,
  mock,
  openApp,
  openExport,
  openReportTab,
  openSettingsPage,
  test,
} from './fixtures.js';

// Hábitos personalizados (src/lib/habits.js): criar em Ajustes → Metas e peso, marcar no Registrar
// com um toque, ver no Histórico e no Relatório, arquivar sem perder o histórico.

const AGUA = { name: 'Água', icon: 'water', type: 'count', goal: 8, step: 1, unit: 'copos', order: 0 };
const LEITURA = { name: 'Leitura', icon: 'book', type: 'check', order: 1 };

const writes = async () => (await mock.log()).filter((line) => !line.startsWith('GET'));
const todayIn = (page) =>
  page.evaluate(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()));
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const overflow = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// Hábitos que já existem na nuvem (criados antes, ou em outro aparelho).
const seedHabits = (habits) =>
  fetch(`${MOCK}/users/teste/settings.json`, { method: 'PATCH', body: JSON.stringify({ habits }) });
// Valores dos hábitos gravados direto nos registros da nuvem: { [data]: { [id]: valor } }.
async function seedValues(byDate) {
  const entries = await mock.entries();
  for (const entry of Object.values(entries)) {
    if (byDate[entry.date]) entry.habits = byDate[entry.date];
  }
  await fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: JSON.stringify(entries) });
}
const entryOf = async (date) => Object.values(await mock.entries()).find((entry) => entry.date === date);
// O id do hábito com esse nome, na nuvem.
const idOf = async (name) =>
  Object.entries((await mock.settings())?.habits ?? {}).find(([, habit]) => habit.name === name)?.[0];

const card = (page) => page.locator('[data-habits-card]');
const check = (page, name) => card(page).getByRole('button', { name, exact: true });
const add = (page, name) => card(page).getByRole('button', { name: new RegExp(`^${name}: .+ Somar`) });
const less = (page, name) => card(page).getByRole('button', { name: `Diminuir ${name}`, exact: true });
const settingsList = (page) => page.locator('[data-habits-settings]');
const habitRow = (page, name) => settingsList(page).locator('[data-habit-row]').filter({ hasText: name });
const formStatus = (page) => page.locator('form').getByText(/^(Novo registro|Alterações não salvas|Registro salvo)$/);
const nav = (page, name) => page.getByRole('navigation').getByRole('button', { name, exact: true });

async function openHistory(page) {
  await nav(page, 'Histórico').click();
  await expect(page.getByRole('heading', { name: 'Histórico' })).toBeVisible();
}

test('cria por sugestão, marca com um toque num dia novo e o toque sobe com o registro', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  // Sem hábito nenhum: só o convite, que leva a Ajustes → Metas e peso.
  await expect(card(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Criar um hábito' }).click();
  const screen = page.locator('[data-settings-page="metas"]');
  await expect(screen).toBeVisible();
  await expect(screen.getByRole('heading', { name: 'Meus hábitos' })).toBeVisible();

  // Um toque na sugestão cria o hábito, já com meta e unidade.
  await page.getByRole('button', { name: 'Criar o hábito Água' }).click();
  await expect(habitRow(page, 'Água')).toContainText('Meta: 8 copos por dia');
  await expect(habitRow(page, 'Água')).toBeFocused();
  await page.getByRole('button', { name: 'Criar o hábito Leitura' }).click();
  await expect(habitRow(page, 'Leitura')).toContainText('Sim ou não');
  await expect(page.getByRole('button', { name: 'Criar o hábito Água' })).toHaveCount(0);
  await expect(settingsList(page)).toContainText('2 de 6 ativos');

  await expect.poll(async () => Object.keys((await mock.settings())?.habits ?? {}).length).toBe(2);
  const agua = await idOf('Água');
  const leitura = await idOf('Leitura');
  expect((await mock.settings()).habits).toEqual({
    [agua]: { ...AGUA, order: 1, since: today },
    [leitura]: { ...LEITURA, order: 2, since: today },
  });
  // Só os ajustes foram gravados: nenhum registro nasce ao criar um hábito.
  expect(new Set(await writes())).toEqual(new Set(['PATCH /users/teste/settings.json']));

  // "Voltar" leva direto ao Registrar, de onde o convite saiu. Lá, um chip por hábito: um toque
  // marca; na contagem, cada toque soma.
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(page.locator('[data-settings-menu]')).toHaveCount(0);
  await expect(card(page)).toBeVisible();
  // Os dois entram no anel do dia, depois dos quatro fixos, e na frase do cabeçalho.
  const arc = (id) => page.locator(`[data-day-ring] [data-arc="habit-${id}"]`);
  await expect(page.locator('[data-day-ring] [data-arc]')).toHaveCount(6);
  const progress = page.locator('[data-day-progress]');
  await expect(progress).toHaveText(/^\d de 6 hábitos hoje$/);
  const doneBefore = Number((await progress.textContent()).split(' ')[0]); // os fixos que o dia já traz
  await expect(arc(leitura)).toHaveAttribute('data-state', 'empty');
  await expect(check(page, 'Leitura')).toHaveAttribute('aria-pressed', 'false');
  await check(page, 'Leitura').click();
  await expect(check(page, 'Leitura')).toHaveAttribute('aria-pressed', 'true');
  await expect(arc(leitura)).toHaveAttribute('data-state', 'done');
  await expect(progress).toHaveText(`${doneBefore + 1} de 6 hábitos hoje`);
  await expect(less(page, 'Água')).toHaveCount(0);
  for (let i = 0; i < 3; i++) await add(page, 'Água').click();
  await expect(card(page).locator(`[data-habit="${agua}"]`)).toContainText('3/8');
  // A contagem só fecha o arco dela ao chegar à meta.
  await expect(arc(agua)).toHaveAttribute('data-state', 'empty');
  await expect(add(page, 'Água')).toHaveAccessibleName('Água: 3 de 8 copos. Somar 1');
  // O dia ainda não tem registro: os toques esperam no aparelho, e o card avisa.
  await expect(card(page).locator('[data-habits-hint]')).toHaveText('Entra no registro ao salvar o dia.');
  await expect(formStatus(page)).toHaveText('Novo registro');
  expect(await entryOf(today)).toBeUndefined();

  // Recarregar não perde os toques.
  await page.reload();
  await expect(check(page, 'Leitura')).toHaveAttribute('aria-pressed', 'true');
  await expect(card(page).locator(`[data-habit="${agua}"]`)).toContainText('3/8');

  // Salvar o dia leva os hábitos junto, no mesmo registro.
  await page.getByRole('button', { name: '6–8 h' }).click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro salvo');
  await expect.poll(async () => (await entryOf(today))?.habits).toEqual({ [agua]: 3, [leitura]: true });
  await expect(card(page).locator('[data-habits-hint]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('diet-habit-draft'))).toBeNull();

  // Com o dia salvo, cada toque grava na hora, sem passar pelo botão de salvar.
  const before = (await mock.log()).length;
  await add(page, 'Água').click();
  await expect.poll(async () => (await entryOf(today)).habits[agua]).toBe(4);
  await less(page, 'Água').click();
  await less(page, 'Água').click();
  await expect.poll(async () => (await entryOf(today)).habits[agua]).toBe(2);
  await check(page, 'Leitura').click();
  await expect.poll(async () => (await entryOf(today)).habits).toEqual({ [agua]: 2 });
  await expect(formStatus(page)).toHaveText('Registro salvo');
  await expect(page.getByRole('button', { name: 'Tudo salvo' })).toBeVisible();
  expect((await mock.log()).slice(before).filter((line) => !line.startsWith('GET'))).toEqual(
    Array(4).fill(`PUT /users/teste/entries/${today}.json`),
  );
  // O resto do registro continua como foi salvo.
  expect(await entryOf(today)).toMatchObject({ id: today, date: today, sleepCategory: '6-8h', diet: true });

  // Em outro aparelho (sem nada guardado aqui), os hábitos e os valores vêm da nuvem.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(card(page).locator(`[data-habit="${agua}"]`)).toContainText('2/8');
  await expect(check(page, 'Leitura')).toHaveAttribute('aria-pressed', 'false');
});

test('num dia já salvo, o toque grava só os hábitos e não desfaz o que está por salvar', async ({ page }) => {
  await seedHabits({ hagua0001: AGUA, hleitura2: LEITURA });
  await openApp(page);
  const yesterday = addDays(await todayIn(page), -1);
  const original = await entryOf(yesterday);
  await openHistory(page);
  await page
    .getByRole('button', { name: /^Editar registro de/ })
    .first()
    .click();
  await expect(formStatus(page)).toHaveText('Registro salvo');

  // Uma alteração ainda não salva no formulário…
  const other = original.diet ? 'Escapei' : 'Segui';
  await page.getByRole('button', { name: other, exact: true }).click();
  await expect(formStatus(page)).toHaveText('Alterações não salvas');

  // …e um toque num hábito: vai para a nuvem na hora, sem levar a alteração pendente.
  await check(page, 'Leitura').click();
  await expect.poll(async () => (await entryOf(yesterday)).habits).toEqual({ hleitura2: true });
  expect((await entryOf(yesterday)).diet).toBe(original.diet);
  expect((await entryOf(yesterday)).id).toBe(original.id);
  // O formulário não foi montado de novo: a alteração continua lá, por salvar.
  await expect(page.getByRole('button', { name: other, exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(formStatus(page)).toHaveText('Alterações não salvas');

  // Salvar o formulário depois mantém o hábito marcado.
  await page.getByRole('button', { name: 'Atualizar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro atualizado');
  await expect.poll(async () => (await entryOf(yesterday)).diet).toBe(!original.diet);
  expect((await entryOf(yesterday)).habits).toEqual({ hleitura2: true });
  await expect(check(page, 'Leitura')).toHaveAttribute('aria-pressed', 'true');
});

test('sem conexão, o toque fica guardado e sobe quando a internet volta', async ({ page }) => {
  await seedHabits({ hagua0001: AGUA });
  await openApp(page);
  const yesterday = addDays(await todayIn(page), -1);
  await openHistory(page);
  await page
    .getByRole('button', { name: /^Editar registro de/ })
    .first()
    .click();
  await expect(card(page)).toBeVisible();

  await mock.offline(true);
  await add(page, 'Água').click();
  await add(page, 'Água').click();
  await expect(card(page).locator('[data-habit="hagua0001"]')).toContainText('2/8');
  await expect(page.getByRole('button', { name: 'Envio pendente. Sincronizar agora' })).toBeVisible();
  expect((await entryOf(yesterday)).habits).toBeUndefined();

  // Recarregar não perde a contagem: a fila sobe quando a conexão volta.
  await mock.offline(false);
  await page.reload();
  await expect.poll(async () => (await entryOf(yesterday)).habits).toEqual({ hagua0001: 2 });
});

test('toques de um dia sem registro entram no registro que chega de outro aparelho', async ({ page }) => {
  await seedHabits({ hagua0001: AGUA, hleitura2: LEITURA });
  await openApp(page);
  const today = await todayIn(page);
  await add(page, 'Água').click();
  await add(page, 'Água').click();
  await check(page, 'Leitura').click();
  await expect(card(page).locator('[data-habits-hint]')).toBeVisible();

  // Outro aparelho salva o dia, já com a leitura marcada e sem a água.
  const other = {
    id: today,
    date: today,
    diet: false,
    exercise: null,
    exerciseMinutes: 0,
    sleepCategory: '6-8h',
    sleepOk: true,
    cheatMeal: false,
    cheatMealDesc: null,
    studied: false,
    studyHours: null,
    habits: { hleitura2: true },
    updatedAt: new Date().toISOString(),
  };
  await fetch(`${MOCK}/users/teste/entries/${today}.json`, { method: 'PUT', body: JSON.stringify(other) });
  await page.getByRole('button', { name: /Sincronizar agora/ }).click();

  // O registro de lá aparece aqui, e a água que só este aparelho tinha entra nele.
  await expect(formStatus(page)).toHaveText('Registro salvo');
  await expect(card(page).locator('[data-habits-hint]')).toHaveCount(0);
  await expect(card(page).locator('[data-habit="hagua0001"]')).toContainText('2/8');
  await expect.poll(async () => (await entryOf(today)).habits).toEqual({ hagua0001: 2, hleitura2: true });
  expect(await entryOf(today)).toMatchObject({ diet: false, sleepCategory: '6-8h' });
  expect(await page.evaluate(() => localStorage.getItem('diet-habit-draft'))).toBeNull();
});

test('o histórico e o relatório mostram os hábitos, e arquivar não apaga o que já foi marcado', async ({ page }) => {
  await seedHabits({ hagua0001: AGUA, hleitura2: LEITURA });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  // Ontem e anteontem têm registro no seed (os buracos são nos dias 4, 13, 22…).
  const d1 = addDays(today, -1);
  const d2 = addDays(today, -2);
  const d3 = addDays(today, -3);
  await seedValues({
    [d1]: { hagua0001: 8, hleitura2: true },
    [d2]: { hagua0001: 5 },
    [d3]: { hleitura2: true },
  });
  await openApp(page);

  // Histórico: os hábitos do dia, com o mesmo desenho dos outros itens.
  await openHistory(page);
  const rows = page.getByRole('button', { name: /^Editar registro de/ });
  await expect(rows.nth(0)).toContainText('Água 8/8');
  await expect(rows.nth(0)).toContainText('Leitura');
  await expect(rows.nth(0)).toHaveAccessibleName(/Água: 8 de 8 copos, meta atingida/);
  await expect(rows.nth(0)).toHaveAccessibleName(/Leitura: feito/);
  await expect(rows.nth(1)).toContainText('Água 5/8');
  await expect(rows.nth(1)).not.toContainText('Leitura');
  await expect(rows.nth(2)).toContainText('Leitura');
  await expect(rows.nth(2)).not.toContainText('Água');
  await expect(rows.nth(3)).not.toContainText(/Água|Leitura/);

  // No calendário, o detalhe do dia tem uma linha por hábito.
  await page.getByRole('button', { name: 'Calendário', exact: true }).click();
  if ((await page.locator(`[data-day="${d1}"]`).count()) === 0) {
    await page.getByRole('button', { name: 'Mês anterior' }).click();
  }
  await page.locator(`[data-day="${d1}"]`).click();
  const detail = page.getByRole('region', { name: /^Detalhes de / });
  await expect(detail.getByRole('listitem').filter({ hasText: 'Água' })).toContainText('8 de 8 copos · meta atingida');
  await expect(detail.getByRole('listitem').filter({ hasText: 'Leitura' })).toContainText('Feito');
  await page.getByRole('button', { name: 'Lista', exact: true }).click();

  // Relatório, Dia a dia: a aderência de cada hábito no período.
  await openReportTab(page, 'Dia a dia');
  const report = page.locator('[data-habits-report]');
  await expect(report.getByRole('heading', { name: 'Meus hábitos' })).toBeVisible();
  const days = Object.values(await mock.entries()).filter((entry) => entry.date > addDays(today, -7)).length;
  await page.getByRole('button', { name: '7d', exact: true }).click();
  await expect(report.locator('[data-habit-summary="hagua0001"]')).toContainText(`1 de ${days} dias`);
  // Média entre os dias registrados do período: (8 + 5) / dias.
  const average = (13 / days).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  await expect(report.locator('[data-habit-summary="hagua0001"]')).toContainText(
    `Dias na meta de 8 copos · média de ${average} por dia`,
  );
  await expect(report.locator('[data-habit-summary="hleitura2"]')).toContainText(`2 de ${days} dias`);

  // Arquivar: pede confirmação, e o hábito sai do Registrar e do Relatório.
  await openSettingsPage(page, 'metas');
  await habitRow(page, 'Leitura').click();
  const sheet = page.getByRole('dialog', { name: 'Editar hábito' });
  await expect(sheet.getByLabel('Nome')).toHaveValue('Leitura');
  // O tipo não muda depois de criado: os dias marcados são de um ou de outro.
  await expect(sheet.getByRole('group', { name: 'Como marcar' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Arquivar hábito' }).click();
  const confirm = page.getByRole('dialog', { name: 'Arquivar "Leitura"?' });
  await expect(confirm).toContainText('Os dias já marcados continuam no Histórico');
  // Cancelar não arquiva.
  await confirm.getByRole('button', { name: 'Cancelar' }).click();
  await expect(habitRow(page, 'Leitura')).toBeVisible();
  await habitRow(page, 'Leitura').click();
  await sheet.getByRole('button', { name: 'Arquivar hábito' }).click();
  await confirm.getByRole('button', { name: 'Arquivar', exact: true }).click();
  await expect(habitRow(page, 'Leitura')).toHaveCount(0);
  await expect.poll(async () => (await mock.settings()).habits.hleitura2.archived).toBe(true);
  // O outro hábito e os registros não mudaram.
  expect((await mock.settings()).habits.hagua0001).toEqual(AGUA);
  expect((await entryOf(d1)).habits).toEqual({ hagua0001: 8, hleitura2: true });
  const archivedToggle = settingsList(page).getByRole('button', { name: '1 hábito arquivado' });
  await expect(archivedToggle).toBeFocused();
  // Arquivado, o nome volta a ser sugerido? Não: a sugestão some enquanto o hábito existir.
  await expect(page.getByRole('button', { name: 'Criar o hábito Leitura' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(report.locator('[data-habit-summary]')).toHaveCount(1);
  await expect(report).not.toContainText('Leitura');
  await nav(page, 'Registrar').click();
  await expect(check(page, 'Leitura')).toHaveCount(0);
  await expect(add(page, 'Água')).toBeVisible();
  // O histórico continua mostrando os dias em que ele foi marcado.
  await openHistory(page);
  await expect(rows.nth(0)).toContainText('Leitura');
  await expect(rows.nth(2)).toContainText('Leitura');

  // Reativar devolve o hábito ao Registrar, com o que já estava marcado.
  await openSettingsPage(page, 'metas');
  await settingsList(page).getByRole('button', { name: '1 hábito arquivado' }).click();
  await page.getByRole('button', { name: 'Reativar Leitura' }).click();
  await expect(habitRow(page, 'Leitura')).toBeFocused();
  await expect.poll(async () => (await mock.settings()).habits.hleitura2).toEqual(LEITURA);
  await expect(settingsList(page).getByRole('button', { name: /arquivado/ })).toHaveCount(0);
});

test('cria e edita um hábito de contagem pela folha, com os limites', async ({ page }) => {
  await seedHabits({ hagua0001: AGUA });
  await openApp(page);
  await openSettingsPage(page, 'metas');
  await settingsList(page)
    .getByRole('button', { name: /^Novo hábito/ })
    .click();
  const sheet = page.getByRole('dialog', { name: 'Novo hábito' });
  const create = sheet.getByRole('button', { name: 'Criar hábito' });
  const name = sheet.getByLabel('Nome');
  await expect(name).toBeFocused();
  await expect(create).toBeDisabled();

  // Nome repetido (sem diferenciar maiúsculas e acentos) não entra.
  await name.fill('agua');
  await expect(sheet.getByText('Já existe um hábito com esse nome.')).toBeVisible();
  await expect(create).toBeDisabled();

  await name.fill('Caminhar');
  await sheet.getByRole('button', { name: 'Bicicleta' }).click();
  await expect(sheet.getByRole('button', { name: 'Bicicleta' })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('group', { name: 'Como marcar' }).getByRole('button', { name: 'Contagem' }).click();
  await sheet.getByLabel('Meta').fill('0');
  await expect(sheet.getByText('A meta do dia vai de 1 a 10.000.')).toBeVisible();
  await expect(create).toBeDisabled();
  await sheet.getByLabel('Meta').fill('3000');
  await sheet.getByLabel('Unidade').fill('m');
  await sheet.getByLabel('Por toque').fill('500');
  await create.click();
  await expect(sheet).toBeHidden();
  await expect(habitRow(page, 'Caminhar')).toContainText('Meta: 3.000 m por dia · 500 por toque');
  await expect.poll(() => idOf('Caminhar')).toBeTruthy();
  const id = await idOf('Caminhar');
  expect((await mock.settings()).habits[id]).toMatchObject({
    name: 'Caminhar',
    icon: 'bike',
    type: 'count',
    goal: 3000,
    step: 500,
    unit: 'm',
    order: 1,
  });

  // Editar muda a meta sem mexer no resto (nem no outro hábito).
  await habitRow(page, 'Caminhar').click();
  const edit = page.getByRole('dialog', { name: 'Editar hábito' });
  await edit.getByLabel('Meta').fill('4000');
  await edit.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(habitRow(page, 'Caminhar')).toContainText('Meta: 4.000 m por dia');
  await expect.poll(async () => (await mock.settings()).habits[id].goal).toBe(4000);
  expect((await mock.settings()).habits.hagua0001).toEqual(AGUA);

  // No Registrar, cada toque soma 500 e o "−" desfaz um toque.
  await leaveSettings(page);
  await add(page, 'Caminhar').click();
  await add(page, 'Caminhar').click();
  await expect(card(page).locator(`[data-habit="${id}"]`)).toContainText('1.000/4.000');
  await less(page, 'Caminhar').click();
  await expect(card(page).locator(`[data-habit="${id}"]`)).toContainText('500/4.000');
  await less(page, 'Caminhar').click();
  // Zerou: o "−" some e o foco fica no chip.
  await expect(less(page, 'Caminhar')).toHaveCount(0);
  await expect(add(page, 'Caminhar')).toBeFocused();
});

test('o limite é de 6 hábitos ativos', async ({ page }) => {
  const six = Object.fromEntries(
    ['Um', 'Dois', 'Três', 'Quatro', 'Cinco', 'Seis'].map((name, order) => [
      `hlimite${order}`,
      { name, icon: 'target', type: 'check', order },
    ]),
  );
  await seedHabits(six);
  await openApp(page);
  await expect(card(page).getByRole('button')).toHaveCount(6);
  await openSettingsPage(page, 'metas');
  await expect(settingsList(page).locator('[data-habit-row]')).toHaveCount(6);
  // Sem vaga: nem sugestões, nem a folha de criação.
  await expect(page.getByRole('button', { name: /^Criar o hábito/ })).toHaveCount(0);
  const novo = settingsList(page).locator('[data-habit-new]');
  await expect(novo).toHaveAttribute('aria-disabled', 'true');
  await expect(novo).toContainText('Limite de 6 ativos: arquive um para criar outro');
  await novo.click({ force: true });
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('um hábito criado em outro aparelho aparece aqui, e criar um aqui não desfaz o de lá', async ({ page }) => {
  await openApp(page);
  await openSettingsPage(page, 'metas');
  // Outro aparelho cria um hábito depois que este já carregou os ajustes.
  await seedHabits({ hleitura2: LEITURA });
  await page.getByRole('button', { name: 'Criar o hábito Água' }).click();
  await expect.poll(() => idOf('Água')).toBeTruthy();
  // Cada hábito vai pelo seu caminho: o de lá continua na nuvem.
  expect((await mock.settings()).habits.hleitura2).toEqual(LEITURA);

  // Na próxima sincronização, o de lá aparece aqui.
  await page.getByRole('button', { name: /Sincronizar agora/ }).click();
  await expect(habitRow(page, 'Leitura')).toBeVisible();
  await expect(habitRow(page, 'Água')).toBeVisible();
  await leaveSettings(page);
  await expect(check(page, 'Leitura')).toBeVisible();
  await expect(add(page, 'Água')).toBeVisible();
});

test('valores e definições inválidos vindos da nuvem não quebram as telas', async ({ page }) => {
  await fetch(`${MOCK}/users/teste/settings.json`, {
    method: 'PATCH',
    body: JSON.stringify({
      habits: {
        hagua0001: AGUA,
        hleitura2: LEITURA,
        'id inválido': { name: 'Fora', type: 'check' },
        hsemnome1: { type: 'check' },
        htipo0001: { name: 'Tipo estranho', type: 'foguete' },
        hlixo0001: 'texto',
      },
    }),
  });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const d1 = addDays(today, -1);
  const d2 = addDays(today, -2);
  await seedValues({
    [d1]: { hagua0001: -3, hleitura2: 'sim', hsumiu999: 4, 'outra coisa': { a: 1 } },
    [d2]: 'lixo',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await openApp(page);

  // Só os dois hábitos válidos aparecem.
  await expect(card(page).getByRole('listitem')).toHaveCount(2);
  await openHistory(page);
  const rows = page.getByRole('button', { name: /^Editar registro de/ });
  await expect(rows.first()).toBeVisible();
  await expect(rows.nth(0)).not.toContainText(/Água|Leitura/);
  await rows.first().click();
  // Valor inválido conta como nada: o chip parte do zero.
  await expect(add(page, 'Água')).toHaveAccessibleName('Água: 0 de 8 copos. Somar 1');
  await expect(check(page, 'Leitura')).toHaveAttribute('aria-pressed', 'false');
  await add(page, 'Água').click();
  // O que é gravado de volta já vai limpo.
  await expect.poll(async () => (await entryOf(d1)).habits).toEqual({ hagua0001: 1, hsumiu999: 4 });

  await openReportTab(page, 'Dia a dia');
  await expect(page.locator('[data-habits-report] [data-habit-summary]')).toHaveCount(2);
  await openSettingsPage(page, 'metas');
  await expect(settingsList(page).locator('[data-habit-row]')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('o CSV ganha uma coluna por hábito com dados, e o backup leva e traz os hábitos', async ({ page }) => {
  await seedHabits({
    hagua0001: AGUA,
    hleitura2: LEITURA,
    hvazio003: { name: 'Meditação', icon: 'lotus', type: 'check', order: 2 },
  });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const d1 = addDays(today, -1);
  const d2 = addDays(today, -2);
  await seedValues({ [d1]: { hagua0001: 8, hleitura2: true }, [d2]: { hagua0001: 5 } });
  await openApp(page);

  await openReportTab(page, 'Resumo');
  await page.getByRole('button', { name: 'Tudo', exact: true }).click();
  await openExport(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar CSV' }).click(),
  ]);
  const csv = (await readFile(await download.path(), 'utf8')).replace(/^\uFEFF/, '');
  const lines = csv.split('\n');
  // Depois das colunas de sempre; o hábito sem nenhum dia marcado não ganha coluna.
  expect(lines[0]).toMatch(/,"Passos","Água \(copos\)","Leitura"$/);
  expect(csv).not.toContain('Meditação');
  const row = (date) => lines.find((line) => line.startsWith(`"${date}",`));
  expect(row(d1)).toMatch(/,"8","Sim"$/);
  expect(row(d2)).toMatch(/,"5","Não"$/);
  expect(row(addDays(today, -3))).toMatch(/,"0","Não"$/);

  // Backup em JSON: as definições vão nos ajustes, e os valores, nos registros.
  await openSettingsPage(page, 'backup');
  const others = page.locator('[data-other-exports]');
  await others.getByText('Outras exportações').click();
  const [json] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Exportar backup \(JSON\)/ }).click(),
  ]);
  const backup = JSON.parse(await readFile(await json.path(), 'utf8'));
  expect(backup.settings.habits).toMatchObject({ hagua0001: AGUA, hleitura2: LEITURA });
  expect(backup.entries.find((entry) => entry.date === d1).habits).toEqual({ hagua0001: 8, hleitura2: true });

  // Conta zerada (outra conta, ou a nuvem apagada): o backup devolve os registros com os valores e,
  // mesmo sem "usar as metas do backup", os hábitos que faltam.
  await fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: '{}' });
  await fetch(`${MOCK}/users/teste/settings.json`, { method: 'DELETE' });
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole('button', { name: /Sincronizar agora/ })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await openSettingsPage(page, 'backup');
  await page.getByLabel(/^Importar backup/).setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  const dialog = page.getByRole('dialog', { name: 'Importar backup' });
  await expect(dialog.locator('[data-new-habits]')).toHaveText(
    'Hábitos novos do arquivo: Água, Leitura, Meditação. Entram em Meus hábitos.',
  );
  await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Backup importado' })).toContainText('3 hábitos novos');
  await expect
    .poll(async () => Object.keys((await mock.settings())?.habits ?? {}).sort())
    .toEqual(['hagua0001', 'hleitura2', 'hvazio003']);
  expect((await mock.settings()).habits.hagua0001).toEqual(AGUA);
  // As metas do aparelho não foram trocadas pelas do arquivo.
  expect((await mock.settings()).cheatLimitPerWeek).toBeUndefined();
  await expect.poll(async () => (await entryOf(d1))?.habits).toEqual({ hagua0001: 8, hleitura2: true });
  await openHistory(page);
  await expect(page.getByRole('button', { name: /^Editar registro de/ }).first()).toContainText('Água 8/8');
});

test.describe('em 320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('nada rola na horizontal e os alvos de toque têm 44 px', async ({ page }) => {
    // Seis hábitos, com nomes no limite de tamanho e contagens grandes.
    await seedHabits({
      hagua0001: AGUA,
      hleitura2: LEITURA,
      hlongo003: { name: 'Alongamento matinal', icon: 'sun', type: 'check', order: 2 },
      hlongo004: {
        name: 'Caminhada no parque',
        icon: 'bike',
        type: 'count',
        goal: 10000,
        step: 1000,
        unit: 'passos',
        order: 3,
      },
      hlongo005: { name: 'Suplemento', icon: 'pill', type: 'check', order: 4 },
      hlongo006: {
        name: 'Meditação guiada 10m',
        icon: 'lotus',
        type: 'count',
        goal: 10,
        step: 1,
        unit: 'min',
        order: 5,
      },
    });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    await seedValues({ [addDays(today, -1)]: { hagua0001: 8, hleitura2: true, hlongo004: 10000, hlongo006: 7 } });
    await openApp(page);
    expect(await page.evaluate(() => innerWidth)).toBe(320);

    // Registrar: chips com contagem em andamento e cumprida.
    await add(page, 'Caminhada no parque').click();
    await add(page, 'Água').click();
    await check(page, 'Alongamento matinal').click();
    await expect(less(page, 'Água')).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    for (const button of await card(page).getByRole('button').all()) {
      const box = await button.boundingBox();
      expect(box.height, await button.getAttribute('aria-label')).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(40);
    }

    await openHistory(page);
    await expect(page.getByRole('button', { name: /^Editar registro de/ }).first()).toContainText('Água 8/8');
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    await openReportTab(page, 'Dia a dia');
    await expect(page.locator('[data-habits-report] [data-habit-summary]')).toHaveCount(6);
    await page.locator('[data-habits-report]').scrollIntoViewIfNeeded();
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    await openSettingsPage(page, 'metas');
    await expect(settingsList(page).locator('[data-habit-row]')).toHaveCount(6);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    for (const row of await settingsList(page).getByRole('button').all()) {
      expect((await row.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    await habitRow(page, 'Caminhada no parque').click();
    const sheet = page.getByRole('dialog', { name: 'Editar hábito' });
    await expect(sheet.getByLabel('Por toque')).toHaveValue('1000');
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    for (const button of await sheet.getByRole('button').all()) {
      // (A folha sobe com uma transição: a medida vem com casas decimais.)
      expect(Math.round((await button.boundingBox()).height)).toBeGreaterThanOrEqual(44);
    }
  });
});

test('com 4 hábitos, o card do Registrar fica com cerca de 120 px de altura', async ({ page }) => {
  await seedHabits({
    hagua0001: AGUA,
    hleitura2: LEITURA,
    hmedita03: { name: 'Meditação', icon: 'lotus', type: 'check', order: 2 },
    hsuple004: { name: 'Suplemento', icon: 'pill', type: 'check', order: 3 },
  });
  await openApp(page);
  await expect(card(page).getByRole('listitem')).toHaveCount(4);
  expect((await card(page).boundingBox()).height).toBeLessThanOrEqual(122);
  // O teclado alcança cada chip, e Espaço marca.
  await check(page, 'Leitura').focus();
  await page.keyboard.press('Space');
  await expect(check(page, 'Leitura')).toHaveAttribute('aria-pressed', 'true');
  await add(page, 'Água').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(add(page, 'Água')).toHaveAccessibleName('Água: 2 de 8 copos. Somar 1');
  // Depois de somar, o "−" é o próximo no Tab.
  await page.keyboard.press('Tab');
  await expect(less(page, 'Água')).toBeFocused();
});
