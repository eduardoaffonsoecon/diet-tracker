import { readFile } from 'node:fs/promises';
import { openBackupFile } from '../../src/lib/full-backup.js';
import { bytesSource } from '../../src/lib/zip.js';
import {
  MOCK,
  expect,
  mock,
  openApp,
  openOtherExports,
  openSettingsPage,
  setWeekday,
  showWeightField,
  test,
} from './fixtures.js';

// Meta de peso com previsão e medidas corporais.
// O dia da semana vem do relógio do navegador (setWeekday), e os registros de cada teste são
// escritos em relação a esse "hoje": nada aqui depende do dia em que os testes rodam.

const SUNDAY = 0;
const WEDNESDAY = 3;

const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dayMonth = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fullDate = (iso) => `${dayMonth(iso)}/${iso.slice(0, 4)}`;
// O prazo mostra o ano quando não é o de hoje (no fuso dos testes).
const thisYear = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 4);
const deadlineDate = (iso) => (iso.slice(0, 4) === thisYear ? dayMonth(iso) : fullDate(iso));
const editName = (iso) => {
  const month = new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' });
  return new RegExp(`^Editar registro de \\S+ ${Number(iso.slice(8))} de ${month}:`);
};

const put = (path, body) => fetch(`${MOCK}/users/teste/${path}.json`, { method: 'PUT', body: JSON.stringify(body) });
const putEntries = (entries) => put('entries', entries);
const putSettings = (settings) => put('settings', settings);
const settingsWrites = async () => (await mock.log()).filter((line) => line.startsWith('PATCH'));
const entryOf = async (date) => Object.values(await mock.entries()).find((e) => e.date === date);

const entry = (date, fields = {}) => ({
  id: `${date}-1`,
  date,
  diet: true,
  exercise: null,
  exerciseMinutes: 0,
  sleepCategory: '6-8h',
  sleepOk: true,
  cheatMeal: false,
  cheatMealDesc: null,
  studied: false,
  studyHours: null,
  updatedAt: `${date}T22:00:00.000Z`,
  ...fields,
});

// Uma pesagem por semana, a mais recente 7 dias antes de `today`. `extra[i]`: campos a mais da
// i-ésima (as medidas, por exemplo).
function weekly(today, weights, extra = {}) {
  const entries = {};
  weights.forEach((weight, i) => {
    const e = entry(addDays(today, -7 * (weights.length - i)), { weight, ...extra[i] });
    entries[e.id] = e;
  });
  return entries;
}
// Nove semanas descendo perto de meio quilo por semana, até 84,5 kg.
const FALLING = [88.4, 87.9, 87.5, 86.9, 86.5, 86.0, 85.4, 85.0, 84.5];

const weighInCard = (page) => page.locator('[data-weigh-in-card]');
const goalSummary = (page) => page.locator('[data-goal-summary]');
const goalCard = (page) => page.locator('[data-goal-card]');
const goalRow = (page) => page.locator('[data-goal-row]');
const goalSheet = (page, name = 'Meta de peso') => page.getByRole('dialog', { name });
const measuresInvite = (page) => page.locator('[data-measures-invite]');
const measuresFields = (page) => page.locator('[data-measures]');
const measuresCard = (page) => page.locator('[data-measures-card]');
const measure = (page, label) => measuresFields(page).getByLabel(label, { exact: true });
const tab = (page, name) => page.getByRole('button', { name, exact: true });
const openReport = async (page) => {
  await tab(page, 'Relatório').click();
  await expect(page.getByRole('heading', { name: 'Relatório' })).toBeVisible();
};

// ---- Meta de peso --------------------------------------------------------------------------------

test('meta de peso: definir no dia da pesagem, ver a previsão e reabrir com ela', async ({ page }) => {
  const today = await setWeekday(page, SUNDAY);
  const last = addDays(today, -7);
  await putEntries(weekly(today, FALLING));
  await openApp(page);

  // Sem meta, o cartão de pesagem só convida; nada de previsão nem de número.
  const card = weighInCard(page);
  await expect(goalSummary(page)).toHaveText('Definir meta de peso');
  await card.getByRole('button', { name: 'Definir meta de peso' }).click();

  const sheet = goalSheet(page, 'Definir meta de peso');
  await expect(sheet).toBeVisible();
  const target = sheet.getByLabel('Peso desejado (kg)');
  await expect(target).toBeFocused();
  await expect(sheet).toContainText('Peso atual: 84,5 kg.');
  await expect(sheet).toContainText(`Ponto de partida: 84,5 kg em ${fullDate(last)}`);
  await expect(sheet.getByRole('button', { name: 'Salvar meta' })).toBeDisabled();
  await expect(sheet.getByRole('button', { name: 'Remover meta' })).toHaveCount(0);

  // Fora da faixa: a folha explica e não salva.
  await target.fill('20');
  await expect(sheet).toContainText('Entre 30 e 300 kg');
  await expect(sheet.getByRole('button', { name: 'Salvar meta' })).toBeDisabled();

  await target.fill('80.04');
  await expect(target).toHaveValue('80,0');
  await expect(sheet).toContainText('4,5 kg a menos que o peso atual (84,5 kg).');
  await expect(sheet).toContainText('Sem data, o app mostra só a previsão pelo seu ritmo.');
  await sheet.getByRole('button', { name: 'Salvar meta' }).click();
  await expect(sheet).toBeHidden();

  // O resumo aparece na hora, com quanto falta e a previsão em uma frase, sem dia exato.
  const summary = goalSummary(page);
  await expect(summary).toContainText('Meta 80,0 kg');
  await expect(summary).toContainText('faltam 4,5 kg');
  await expect(summary).toContainText(/No ritmo atual, por volta d[eo] (início|meados|fim) de \S+/);
  await expect(summary).not.toContainText(/\d{2}\/\d{2}/);

  // A meta vai para os ajustes sincronizados, parte por parte (sem data: nada é gravado nela).
  await expect
    .poll(async () => (await mock.settings())?.weightGoal)
    .toEqual({
      target: 80,
      startWeight: 84.5,
      startDate: last,
    });
  expect(await settingsWrites()).toEqual(['PATCH /users/teste/settings.json']);

  // O resumo acompanha a pesagem que está sendo digitada.
  await page.getByLabel('Peso (kg)').fill('83,9');
  await expect(summary).toContainText('faltam 3,9 kg');
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro salvo');

  // Relatório: progresso desde o ponto de partida, previsão com faixa e o gráfico.
  await openReport(page);
  const report = goalCard(page);
  await expect(report).toHaveAttribute('data-goal-status', 'toward');
  await expect(report.getByRole('heading', { name: 'Meta de peso' })).toBeVisible();
  await expect(report).toContainText('Sem data definida');
  await expect(report).toContainText('faltam 3,9 kg');
  await expect(report).toContainText(`Início: 84,5 kg · ${dayMonth(last)}`);
  await expect(report).toContainText('Atual: 83,9 kg · 13% do caminho');
  const forecast = report.locator('[data-goal-forecast]');
  await expect(forecast).toContainText(/^No ritmo atual, por volta d[eo] (início|meados|fim) de \S+/);
  await expect(forecast).toContainText(/Faixa provável: entre \d{2}\/\d{2} e \d{2}\/\d{2} · −0,5 kg por semana\./);
  await expect(report).toContainText('Previsão pela tendência das 9 pesagens das últimas 8 semanas.');
  // O gráfico: as pesagens, a previsão com a faixa e a linha da meta, com a tabela para leitores de tela.
  const chart = report.locator('[data-goal-chart]');
  await expect(chart.getByRole('img', { name: /^Gráfico da meta de peso/ })).toHaveAccessibleName(
    /^Gráfico da meta de peso: 10 pesagens desde \d{2}\/\d{2}, a linha da meta em 80,0 kg e a previsão/,
  );
  await expect(chart.locator('svg').getByText('meta 80,0')).toBeVisible();
  await expect(chart.locator('svg').getByText('hoje')).toBeVisible();
  await expect(chart.getByRole('table')).toContainText(`${fullDate(today)}83,9 kg`);
  await expect(chart.getByRole('table')).toContainText(/entre \d+,\d e \d+,\d kg/);
  await expect(chart).toContainText('Previsão e faixa provável');
  // Nada passa da largura da tela.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Ao reabrir (ou em outro aparelho), a meta vem da nuvem.
  await openApp(page);
  await expect(goalSummary(page)).toContainText('Meta 80,0 kg');
  await expect(goalSummary(page)).toContainText('faltam 3,9 kg');
});

test('meta de peso: cada situação é dita como é (prazo fora de alcance, poucos dados, afastando, atingida)', async ({
  page,
}) => {
  const today = await setWeekday(page, WEDNESDAY);
  const start = { startWeight: 88.4, startDate: addDays(today, -63) };
  const deadline = addDays(today, 28);
  await putEntries(weekly(today, FALLING));
  await putSettings({ weightGoal: { target: 78, date: deadline, ...start } });
  await openApp(page);
  await openReport(page);
  const card = goalCard(page);

  // Prazo que o ritmo atual não alcança: o ritmo necessário, e um aviso sem sermão quando ele é forte.
  await expect(card).toHaveAttribute('data-goal-status', 'toward');
  await expect(card).toContainText(`Até ${fullDate(deadline)}`);
  await expect(card).toContainText('faltam 6,5 kg');
  const notes = card.locator('[data-goal-notes]').getByRole('listitem');
  await expect(notes).toHaveText([
    `No ritmo atual, não chega até ${deadlineDate(deadline)}. Seria preciso −1,6 kg por semana (hoje: −0,5 kg por semana).`,
    'Esse ritmo passa de 1% do peso por semana (0,8 kg), o que costuma ser difícil de manter. Uma data mais distante deixa o caminho mais leve.',
  ]);
  await expect(card.locator('[data-goal-chart] svg').getByText('data desejada')).toBeVisible();

  // Um prazo folgado é dito com a mesma franqueza.
  const easy = addDays(today, 140);
  await putSettings({ weightGoal: { target: 80, date: easy, ...start } });
  await openApp(page);
  await openReport(page);
  await expect(notes).toHaveText([`Dentro do prazo de ${deadlineDate(easy)}, mesmo no cenário mais lento.`]);

  // Poucas pesagens: sem previsão, e o que falta para ela aparecer.
  await putSettings({ weightGoal: { target: 80, ...start } });
  await putEntries(weekly(today, FALLING.slice(-2)));
  // Como em um aparelho novo: com a cópia local, o app acharia que os outros registros sumiram da nuvem.
  await page.evaluate(() => localStorage.removeItem('diet-entries'));
  await openApp(page);
  await openReport(page);
  await expect(card).toHaveAttribute('data-goal-status', 'insufficient');
  await expect(card.locator('[data-goal-forecast]')).toHaveText(
    'Ainda sem previsãoEla aparece com 4 pesagens em 3 semanas ou mais (faltam 2 pesagens).',
  );
  await expect(card).not.toContainText('Faixa provável');
  await expect(card.locator('[data-goal-notes]')).toHaveCount(0);

  // Peso subindo com meta abaixo: o app diz que está se afastando, sem inventar uma data.
  await putEntries(weekly(today, [...FALLING].reverse()));
  await openApp(page);
  await openReport(page);
  await expect(card).toHaveAttribute('data-goal-status', 'away');
  await expect(card.locator('[data-goal-forecast]')).toHaveText(
    'O peso está se afastando da meta+0,5 kg por semana nas últimas 8 semanas.',
  );
  await expect(card).not.toContainText('por volta');

  // Peso parado: sem data prevista.
  await putEntries(
    weekly(
      today,
      FALLING.map((_, i) => 84.5 + (i % 2) * 0.1),
    ),
  );
  await openApp(page);
  await openReport(page);
  await expect(card).toHaveAttribute('data-goal-status', 'flat');
  await expect(card.locator('[data-goal-forecast]')).toHaveText(
    'Peso estável nas últimas 8 semanasNesse ritmo, a meta não tem data prevista.',
  );

  // Meta atingida.
  await putEntries(weekly(today, FALLING));
  await putSettings({ weightGoal: { target: 85, ...start } });
  await openApp(page);
  await openReport(page);
  await expect(card).toHaveAttribute('data-goal-status', 'reached');
  await expect(card).toContainText('meta atingida');
  await expect(card.locator('[data-goal-forecast]')).toHaveText(
    'Meta atingidaVocê está em 84,5 kg, 0,5 kg além da meta.',
  );
});

test('meta de peso nos Ajustes: editar a data, recomeçar e remover', async ({ page }) => {
  const today = await setWeekday(page, WEDNESDAY);
  const last = addDays(today, -7);
  const goal = { target: 80, startWeight: 88.4, startDate: addDays(today, -63) };
  await putEntries(weekly(today, FALLING));
  await putSettings({ weightGoal: goal, cheatLimitPerWeek: 3 });
  await openApp(page);
  await openSettingsPage(page, 'metas');

  const row = goalRow(page);
  await expect(row).toContainText('Meta de peso');
  await expect(row).toContainText('80,0 kg · faltam 4,5 kg');
  await expect(row).toContainText('Editar');
  await row.click();

  const sheet = goalSheet(page);
  await expect(sheet.getByLabel('Peso desejado (kg)')).toHaveValue('80');
  await expect(sheet.getByRole('button', { name: 'Salvar meta' })).toBeDisabled();
  await expect(sheet).toContainText(`Ponto de partida: 88,4 kg em ${fullDate(goal.startDate)}`);

  // A data é opcional. Uma data que já passou não serve; o botão mostra a data por extenso.
  const picker = sheet.getByRole('button', { name: /^Data desejada/ });
  await expect(picker).toHaveText('Escolher data');
  const dateInput = sheet.locator('[data-goal-date]');
  await dateInput.fill(today);
  await expect(sheet).toContainText('Escolha uma data depois de hoje.');
  await expect(sheet.getByRole('button', { name: 'Salvar meta' })).toBeDisabled();
  const deadline = addDays(today, 63);
  await dateInput.fill(deadline);
  await expect(picker).toHaveText(
    new Date(`${deadline}T12:00:00`).toLocaleDateString('pt-BR', {
      day: 'numeric',
      month: 'long',
      ...(deadline.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }),
    }),
  );
  await expect(sheet).toContainText(`Para chegar até ${deadlineDate(deadline)}: −0,5 kg por semana.`);
  await expect(sheet).not.toContainText('passa de 1%');
  // Um prazo curto mostra o ritmo que ele pede e o aviso, antes de salvar.
  await dateInput.fill(addDays(today, 21));
  await expect(sheet).toContainText('−1,5 kg por semana');
  await expect(sheet).toContainText('Isso passa de 1% do peso por semana (0,8 kg)');
  await sheet.getByRole('button', { name: 'Sem data' }).click();
  await expect(picker).toHaveText('Escolher data');
  await dateInput.fill(deadline);

  const before = (await settingsWrites()).length;
  await sheet.getByRole('button', { name: 'Salvar meta' }).click();
  await expect(sheet).toBeHidden();
  await expect(row).toContainText(`80,0 kg até ${fullDate(deadline)} · faltam 4,5 kg`);
  await expect.poll(async () => (await mock.settings()).weightGoal).toEqual({ ...goal, date: deadline });
  expect((await settingsWrites()).length).toBe(before + 1);
  // As outras metas não foram tocadas.
  expect((await mock.settings()).cheatLimitPerWeek).toBe(3);

  // Recomeçar do peso atual troca o ponto de partida.
  await row.click();
  await sheet.getByLabel('Recomeçar do peso atual (84,5 kg)').check();
  await expect(sheet).toContainText(`Ponto de partida: 84,5 kg em ${fullDate(last)}`);
  await sheet.getByRole('button', { name: 'Salvar meta' }).click();
  await expect
    .poll(async () => (await mock.settings()).weightGoal)
    .toEqual({ target: 80, date: deadline, startWeight: 84.5, startDate: last });

  // Remover: a meta some da nuvem, e a tela volta ao convite.
  await row.click();
  await sheet.getByRole('button', { name: 'Remover meta' }).click();
  await expect(sheet).toBeHidden();
  await expect(row).toContainText('Peso desejado e, se quiser, até quando');
  await expect(row).toContainText('Definir');
  await expect.poll(async () => (await mock.settings()).weightGoal ?? {}).toEqual({});
  await openApp(page);
  await tab(page, 'Relatório').click();
  await expect(goalCard(page).getByRole('button', { name: 'Definir meta' })).toBeVisible();
  await expect(goalCard(page)).not.toHaveAttribute('data-goal-status');
});

test('meta de peso definida sem conexão fica pendente e chega à nuvem depois', async ({ page }) => {
  const today = await setWeekday(page, WEDNESDAY);
  await putEntries(weekly(today, FALLING));
  await openApp(page);
  await openReport(page);

  await mock.offline(true);
  await goalCard(page).getByRole('button', { name: 'Definir meta' }).click();
  const sheet = goalSheet(page, 'Definir meta de peso');
  await sheet.getByLabel('Peso desejado (kg)').fill('82');
  // Enter no campo salva, como o botão.
  await sheet.getByLabel('Peso desejado (kg)').press('Enter');
  await expect(sheet).toBeHidden();
  await expect(goalCard(page)).toContainText('faltam 2,5 kg');
  await expect(page.getByRole('button', { name: 'Envio pendente. Sincronizar agora' })).toBeVisible();

  // Ainda sem conexão, o app é reaberto: a meta continua no aparelho.
  await page.reload();
  await expect(page.getByRole('button', { name: /Sincronizar agora/ })).toBeVisible();
  await tab(page, 'Relatório').click();
  await expect(goalCard(page)).toContainText('faltam 2,5 kg');
  expect((await mock.settings())?.weightGoal).toBeUndefined();

  await mock.offline(false);
  await page.getByRole('button', { name: /Sincronizar agora/ }).click();
  await expect(page.getByRole('button', { name: /^Sincronizado/ })).toBeVisible();
  expect((await mock.settings()).weightGoal).toEqual({
    target: 82,
    startWeight: 84.5,
    startDate: addDays(today, -7),
  });
});

// ---- Medidas corporais ---------------------------------------------------------------------------

test('medidas: o dia da pesagem convida, nada é obrigatório e os valores ficam no registro do dia', async ({
  page,
}) => {
  const today = await setWeekday(page, SUNDAY);
  const last = addDays(today, -14);
  await putEntries(weekly(today, [86, 85.6, 85.1], { 1: { measures: { waist: 91.5, hip: 104, thigh: 59.5 } } }));
  await openApp(page);

  // Só um convite, dentro do cartão de pesagem: os campos não aparecem sozinhos.
  const card = weighInCard(page);
  const invite = measuresInvite(page);
  await expect(card.locator('[data-measures-invite]')).toBeVisible();
  await expect(invite).toContainText(`Opcional · últimas em ${dayMonth(last)}`);
  await expect(measuresFields(page)).toHaveCount(0);

  // Salvar o dia sem medidas continua valendo (nada é obrigatório).
  await page.getByLabel('Peso (kg)').fill('84,7');
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro salvo');
  expect(await entryOf(today)).not.toHaveProperty('measures');

  await invite.getByRole('button', { name: 'Adicionar medidas' }).click();
  const fields = measuresFields(page);
  await expect(fields).toBeVisible();
  await expect(fields.getByRole('textbox')).toHaveCount(5);
  await expect(measure(page, 'Cintura')).toBeFocused();
  // Cada campo lembra o último registro daquela medida; as nunca medidas ficam só como opcionais.
  await expect(fields).toContainText(`última: 91,5 · ${dayMonth(last)}`);
  await expect(fields).toContainText(`última: 59,5 · ${dayMonth(last)}`);

  // Onde passar a fita, para medir sempre do mesmo jeito.
  const guideButton = fields.getByRole('button', { name: 'Onde medir' });
  await expect(guideButton).toHaveAttribute('aria-expanded', 'false');
  await guideButton.click();
  const guide = fields.locator('[data-tape-guide]');
  await expect(guide.getByRole('term')).toHaveText(['Cintura:', 'Quadril:', 'Peito:', 'Braço:', 'Coxa:']);
  await expect(guide).toContainText('Na parte mais estreita do tronco');
  await expect(guide).toContainText('Medir sempre igual importa mais que acertar o milímetro');
  await guideButton.click();
  await expect(guide).toHaveCount(0);

  // Centímetros com uma casa decimal, vírgula ou ponto; a variação aparece ao digitar.
  await measure(page, 'Cintura').fill('90.26');
  await expect(measure(page, 'Cintura')).toHaveValue('90,2');
  await expect(fields).toContainText(`−1,3 cm desde ${dayMonth(last)}`);
  await measure(page, 'Quadril').fill('104');
  await expect(fields).toContainText(`0,0 cm desde ${dayMonth(last)}`);
  // Fora da faixa: o campo avisa e o formulário não salva.
  await measure(page, 'Braço').fill('5');
  await expect(measure(page, 'Braço')).toHaveAttribute('aria-invalid', 'true');
  await expect(fields).toContainText('Entre 10 e 300 cm');
  await expect(page.getByText('Corrija as medidas para salvar.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Atualizar registro' })).toBeDisabled();
  await measure(page, 'Braço').fill('35');

  await page.getByRole('button', { name: 'Atualizar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro atualizado');
  // Só as medidas preenchidas vão para o registro (peito e coxa ficaram em branco).
  expect(await entryOf(today)).toMatchObject({ weight: 84.7, measures: { waist: 90.2, hip: 104, arm: 35 } });
  expect(Object.keys((await entryOf(today)).measures)).toEqual(['waist', 'hip', 'arm']);
  expect(await settingsWrites()).toEqual([]);

  // Ao reabrir, o dia mostra as medidas, prontas para editar.
  await openApp(page);
  await expect(measure(page, 'Cintura')).toHaveValue('90,2');
  await expect(measure(page, 'Braço')).toHaveValue('35');
  await expect(measure(page, 'Peito')).toHaveValue('');
  await expect(measuresInvite(page)).toHaveCount(0);
  await expect(measure(page, 'Cintura')).not.toBeFocused();
});

test('medidas: editar depois pelo histórico, apagar e registrar fora do dia da pesagem', async ({ page }) => {
  const today = await setWeekday(page, WEDNESDAY);
  const measured = addDays(today, -7);
  await putEntries(weekly(today, [86, 85.6, 85.1], { 2: { measures: { waist: 91.5, hip: 104 } } }));
  await openApp(page);

  // Fora do dia da pesagem, as medidas não aparecem até a pessoa pedir o peso; aí vem o link.
  await expect(measuresFields(page)).toHaveCount(0);
  await expect(measuresInvite(page)).toHaveCount(0);
  await showWeightField(page);
  await measuresInvite(page).getByRole('button', { name: 'Registrar medidas' }).click();
  await expect(measure(page, 'Cintura')).toBeFocused();
  await measure(page, 'Cintura').fill('91');
  await expect(measuresFields(page)).toContainText(`−0,5 cm desde ${dayMonth(measured)}`);
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro salvo');
  // Medidas sem peso: o dia aceita, e o registro só guarda o que foi preenchido.
  const saved = await entryOf(today);
  expect(saved.measures).toEqual({ waist: 91 });
  expect(saved).not.toHaveProperty('weight');

  // Um dia que já tem medidas abre com elas à vista, para corrigir.
  await tab(page, 'Histórico').click();
  await page.getByRole('button', { name: editName(measured) }).click();
  await expect(measure(page, 'Cintura')).toHaveValue('91,5');
  await expect(measure(page, 'Quadril')).toHaveValue('104');
  await measure(page, 'Quadril').fill('103,5');
  await measure(page, 'Coxa').fill('59');
  await page.getByRole('button', { name: 'Atualizar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro atualizado');
  expect((await entryOf(measured)).measures).toEqual({ waist: 91.5, hip: 103.5, thigh: 59 });
  expect((await entryOf(measured)).weight).toBe(85.1);

  // Apagar todos os campos tira as medidas do registro; o resto do dia fica.
  for (const label of ['Cintura', 'Quadril', 'Coxa']) await measure(page, label).fill('');
  await page.getByRole('button', { name: 'Atualizar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro atualizado');
  await expect.poll(async () => 'measures' in (await entryOf(measured))).toBe(false);
  expect(await entryOf(measured)).toMatchObject({ weight: 85.1, diet: true });
});

test('medidas no relatório: cada medida ao longo do tempo, desde o registro anterior e desde o primeiro', async ({
  page,
}) => {
  const today = await setWeekday(page, WEDNESDAY);
  const [first, second, third] = [addDays(today, -35), addDays(today, -21), addDays(today, -7)];
  await putEntries(
    weekly(today, [87, 86.6, 86.1, 85.7, 85.1], {
      0: { measures: { waist: 94, hip: 105.5, arm: 35.2 } },
      2: { measures: { waist: 92.5, hip: 105 } },
      4: { measures: { waist: 91, hip: 104, chest: 101.5 } },
    }),
  );
  await openApp(page);
  await openReport(page);

  const card = measuresCard(page);
  await expect(card.getByRole('heading', { name: 'Medidas' })).toBeVisible();
  await expect(card).toContainText('3 dias com medidas');
  // A primeira medida com registro abre em destaque.
  const detail = card.locator('[data-measure-detail]');
  await expect(detail).toHaveAttribute('data-measure-detail', 'waist');
  await expect(detail).toContainText('Cintura');
  await expect(detail).toContainText(`Atual · ${dayMonth(third)}`);
  await expect(detail).toContainText(`−1,5 cm`);
  await expect(detail).toContainText(`Desde o registro de ${dayMonth(second)}`);
  await expect(detail.getByRole('definition')).toHaveText([
    `−1,5 cmera 92,5 em ${dayMonth(second)}`,
    `−3,0 cmera 94,0 em ${dayMonth(first)}`,
  ]);
  await expect(detail.getByRole('img', { name: /^Gráfico de / })).toHaveAccessibleName(
    `Gráfico de cintura: 3 registros de ${dayMonth(first)} a ${dayMonth(third)}, de 94,0 cm a 91,0 cm.`,
  );
  await expect(detail.getByRole('table').getByRole('row')).toHaveCount(4);

  // A lista traz todas as medidas com registro, na ordem de sempre (a coxa nunca foi medida).
  const rows = card.getByRole('list', { name: /^Todas as medidas/ }).getByRole('button');
  await expect(rows).toHaveText(['Cintura91,0−1,5−3,0', 'Quadril104,0−1,0−1,5', 'Peito101,5——', 'Braço35,2——']);
  await expect(rows.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(rows.nth(1)).toHaveAccessibleName(
    'Quadril: 104,0 cm, desde o anterior: −1,0 cm, desde o primeiro: −1,5 cm',
  );
  await expect(rows.nth(2)).toHaveAccessibleName(
    'Peito: 101,5 cm, desde o anterior: sem registro para comparar, desde o primeiro: sem registro para comparar',
  );

  // Tocar em outra medida troca o destaque e o gráfico.
  await rows.nth(1).click();
  await expect(detail).toHaveAttribute('data-measure-detail', 'hip');
  await expect(rows.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(rows.nth(0)).toHaveAttribute('aria-pressed', 'false');
  await expect(detail).toContainText(`Desde o registro de ${dayMonth(second)}`);
  // Uma medida com um registro só não tem gráfico nem variação.
  await rows.nth(2).focus();
  await page.keyboard.press('Enter');
  await expect(detail).toHaveAttribute('data-measure-detail', 'chest');
  await expect(detail).toContainText('Primeiro registro');
  await expect(detail).toContainText('Só um registro de peito. A evolução aparece a partir do próximo.');
  await expect(detail.locator('[data-measure-chart]')).toHaveCount(0);
  // O braço foi medido só no primeiro dia: o valor atual dele é o daquele dia.
  await rows.nth(3).click();
  await expect(detail).toContainText(`Atual · ${dayMonth(first)}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // O resumo para o nutricionista (versão para imprimir) leva a última medida do período e a variação.
  await tab(page, 'Tudo').click();
  await page.getByRole('button', { name: 'Compartilhar' }).click();
  await page.getByRole('button', { name: /PDF \/ imprimir/ }).click();
  const printed = page.getByRole('dialog').getByRole('region', { name: 'Medidas' });
  await expect(printed.getByRole('term')).toHaveText(['Cintura', 'Quadril', 'Peito', 'Braço']);
  await expect(printed).toContainText(`−3,0 cm desde ${dayMonth(first)}`);
  await expect(printed).toContainText(`em ${dayMonth(third)}`);
});

test('sem medidas e sem meta, o relatório e o formulário ficam como antes', async ({ page }) => {
  // Os registros de sempre do mock: pesos, mas nenhuma medida e nenhuma meta.
  const today = await setWeekday(page, WEDNESDAY);
  await openApp(page);
  await expect(measuresFields(page)).toHaveCount(0);
  await expect(measuresInvite(page)).toHaveCount(0);
  await expect(goalSummary(page)).toHaveCount(0);
  await openReport(page);
  await tab(page, 'Tudo').click();
  await expect(page.getByRole('region', { name: 'Peso', exact: true })).toBeVisible();
  await expect(measuresCard(page)).toHaveCount(0);
  // A meta só convida; não mostra número nem previsão.
  await expect(goalCard(page)).toContainText('Diga aonde quer chegar');
  await expect(goalCard(page).locator('[data-goal-forecast]')).toHaveCount(0);
  // Sem nenhuma pesagem, nem o convite aparece.
  const entries = await mock.entries();
  for (const e of Object.values(entries)) delete e.weight;
  await putEntries(entries);
  await openApp(page);
  await openReport(page);
  await tab(page, 'Tudo').click();
  await expect(page.getByText(/registros no período/)).toBeVisible();
  await expect(goalCard(page)).toHaveCount(0);
  expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

// ---- Backup --------------------------------------------------------------------------------------

test('backup: a meta e as medidas vão no JSON e no backup completo; um backup antigo não apaga nada', async ({
  page,
}) => {
  const today = await setWeekday(page, WEDNESDAY);
  const measured = addDays(today, -7);
  const goal = { target: 80, date: addDays(today, 90), startWeight: 86, startDate: addDays(today, -21) };
  const measures = { waist: 91.5, hip: 104, chest: 101, arm: 35.5, thigh: 59 };
  await putEntries(weekly(today, [86, 85.6, 85.1], { 2: { measures } }));
  await putSettings({ weightGoal: goal });
  await openApp(page);
  await openSettingsPage(page, 'backup');
  await openOtherExports(page);

  // Backup em JSON.
  const [json] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Exportar backup \(JSON\)/ }).click(),
  ]);
  const backup = JSON.parse(await readFile(await json.path(), 'utf8'));
  expect(backup.settings.weightGoal).toEqual(goal);
  expect(backup.entries.find((e) => e.date === measured).measures).toEqual(measures);

  // Backup completo (.zip): o mesmo conteúdo, conferido como o app confere ao importar.
  const [zip] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Fazer backup completo (.zip)' }).click(),
  ]);
  const opened = await openBackupFile(bytesSource(new Uint8Array(await readFile(await zip.path()))));
  expect(opened.kind).toBe('full');
  expect(opened.backup.settings.weightGoal).toEqual(goal);
  expect(opened.backup.entries.find((e) => e.date === measured).measures).toEqual(measures);

  // Celular novo: a nuvem sem a meta e sem as medidas, e o arquivo traz as duas de volta.
  const bare = await mock.entries();
  for (const e of Object.values(bare)) delete e.measures;
  await putEntries(bare);
  await putSettings({});
  await openApp(page);
  await openSettingsPage(page, 'metas');
  await expect(goalRow(page)).toContainText('Definir');
  await openSettingsPage(page, 'backup');
  const importInput = page.getByLabel(/^Importar backup/);
  await importInput.setInputFiles({
    name: zip.suggestedFilename(),
    mimeType: 'application/zip',
    buffer: await readFile(await zip.path()),
  });
  const dialog = page.getByRole('dialog', { name: 'Importar backup' });
  await expect(dialog.getByRole('list', { name: 'Registros do arquivo' }).getByRole('listitem')).toHaveText([
    '0 novos',
    '1 atualizado',
    '2 sem mudança',
  ]);
  // A prévia diz que o arquivo traz uma meta de peso, junto das outras metas.
  await expect(dialog).toContainText(`meta de peso de 80,0 kg até ${fullDate(goal.date)}`);
  await dialog.getByRole('switch', { name: 'Usar também as metas do backup' }).click();
  await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await mock.settings())?.weightGoal).toEqual(goal);
  expect((await entryOf(measured)).measures).toEqual(measures);
  await openSettingsPage(page, 'metas');
  await expect(goalRow(page)).toContainText(`80,0 kg até ${fullDate(goal.date)}`);
  await openSettingsPage(page, 'backup');

  // Backup antigo, de antes da meta e das medidas existirem: importa, e não apaga nenhuma das duas.
  const day = addDays(today, -400);
  const old = {
    app: 'diet-tracker',
    version: 1,
    settings: { cheatLimitPerWeek: 3 },
    entries: [{ id: `${day}-1`, date: day, diet: true, weight: 90.2, updatedAt: `${day}T21:00:00.000Z` }],
  };
  await importInput.setInputFiles({
    name: 'antigo.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(old)),
  });
  await expect(dialog).toContainText('3 refeições livres por semana');
  await expect(dialog).not.toContainText('meta de peso');
  await dialog.getByRole('switch', { name: 'Usar também as metas do backup' }).click();
  await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await mock.settings()).cheatLimitPerWeek).toBe(3);
  expect((await mock.settings()).weightGoal).toEqual(goal);
  expect(await entryOf(day)).toMatchObject({ weight: 90.2 });
  expect((await entryOf(measured)).measures).toEqual(measures);
  await openSettingsPage(page, 'metas');
  await expect(goalRow(page)).toContainText(`80,0 kg até ${fullDate(goal.date)}`);
});
