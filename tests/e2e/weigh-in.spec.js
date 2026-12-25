import {
  MOCK,
  expect,
  mock,
  noteAction,
  noteArea,
  noteField,
  openApp,
  setWeekday,
  showNoteField,
  test,
} from './fixtures.js';

// Pesagem semanal: o peso aparece em destaque no dia da pesagem (domingo, por padrão), fica
// atrás de um link nos outros dias, e o relatório se adapta a pesagens espaçadas.
// O dia da semana vem do relógio do navegador, controlado pelo Playwright (setWeekday).

const SUNDAY = 0;
const MONDAY = 1;
const TUESDAY = 2;
const WEDNESDAY = 3;

const weightField = (page) => page.getByLabel('Peso (kg)');
const weighInCard = (page) => page.locator('[data-weigh-in-card]');
// "Corpo e notas" sem nenhum campo aberto: só as ações.
const bodyActions = (page) => page.locator('[data-body-actions]');
const hint = (page) => page.locator('[data-weigh-in-hint]');
const revealLink = (page) => page.getByRole('button', { name: 'Registrar peso hoje' });
const formStatus = (page) => page.locator('form').getByText(/^(Novo registro|Alterações não salvas|Registro salvo)$/);
const weightSection = (page) => page.getByRole('region', { name: 'Peso', exact: true });

const kg = (n) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dayMonth = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// Botão de edição de um registro do histórico (o nome vem do conteúdo da linha).
const editName = (iso) => {
  const month = new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' });
  return new RegExp(`^Editar registro de \\S+ ${Number(iso.slice(8))} de ${month}:`);
};

const byDate = (entries) => Object.values(entries).sort((a, b) => a.date.localeCompare(b.date));
const weighed = (entries) => byDate(entries).filter((e) => typeof e.weight === 'number');
const putEntries = (entries) =>
  fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: JSON.stringify(entries) });
const settingsWrites = async () => (await mock.log()).filter((line) => line.startsWith('PATCH'));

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

// Tira do mock os pesos de `from` em diante (os anteriores ficam: há histórico de pesagens).
async function clearWeightsSince(from) {
  const entries = await mock.entries();
  for (const e of Object.values(entries)) if (e.date >= from) delete e.weight;
  await putEntries(entries);
  return entries;
}

test('no dia de pesagem, o peso aparece em destaque no topo do formulário', async ({ page }) => {
  const today = await setWeekday(page, SUNDAY);
  const last = weighed(await mock.entries())
    .filter((e) => e.date < today)
    .at(-1);
  await openApp(page);

  const card = weighInCard(page);
  await expect(card).toBeVisible();
  await expect(card.getByRole('heading', { name: 'Peso' })).toBeVisible();
  await expect(card.getByText('Dia de pesagem', { exact: true })).toBeVisible();
  await expect(card.getByText('Pesagem da semana', { exact: true })).toBeVisible();
  // O campo já está na tela, sem link, com o último peso de referência.
  await expect(weightField(page)).toBeVisible();
  await expect(weightField(page)).toHaveValue('');
  await expect(weightField(page)).toHaveAttribute('placeholder', `último: ${kg(last.weight)} kg`);
  await expect(card).toContainText(`Última pesagem ${dayMonth(last.date)}`);
  await expect(revealLink(page)).toHaveCount(0);
  await expect(hint(page)).toHaveCount(0);
  // Abrir o app não leva o foco para o campo (o teclado não sobe sozinho).
  await expect(weightField(page)).not.toBeFocused();
  // Antes dos hábitos: o cartão de pesagem vem acima do da dieta.
  const cardBox = await card.boundingBox();
  const dietBox = await page.getByRole('heading', { name: 'Dieta', exact: true }).boundingBox();
  expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(dietBox.y);
  // Só há um campo de peso: o cartão do fim do formulário cuida só da anotação.
  await expect(weightField(page)).toHaveCount(1);
  await expect(bodyActions(page)).toHaveAccessibleName('Anotação do dia');
  await expect(bodyActions(page).getByRole('button')).toHaveCount(1);
  await expect(noteAction(page)).toBeVisible();

  await weightField(page).fill('82.35');
  await expect(weightField(page)).toHaveValue('82,3');
  await expect(card.getByText('82,3 kg', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro salvo');
  const saved = Object.values(await mock.entries()).find((e) => e.date === today);
  expect(saved).toMatchObject({ date: today, weight: 82.3 });

  // Ao reabrir, o peso salvo continua no cartão de destaque.
  await openApp(page);
  await expect(weighInCard(page).getByLabel('Peso (kg)')).toHaveValue('82,3');
  await expect(formStatus(page)).toHaveText('Registro salvo');
});

test('fora do dia de pesagem, o campo fica atrás do link "Registrar peso hoje"', async ({ page }) => {
  const today = await setWeekday(page, WEDNESDAY);
  // O domingo passou sem peso, mas já faz 3 dias: nada de lembrete, só o link.
  await clearWeightsSince(addDays(today, -3));
  await openApp(page);

  // Sem peso nem anotação, são só as duas ações, lado a lado; nenhum campo aberto.
  await expect(bodyActions(page)).toHaveAccessibleName('Corpo e notas');
  await expect(noteField(page)).toHaveCount(0);
  await expect(weightField(page)).toHaveCount(0);
  await expect(weighInCard(page)).toHaveCount(0);
  await expect(hint(page)).toHaveCount(0);
  await expect(revealLink(page)).toHaveAccessibleDescription('Próxima pesagem: domingo');
  const [weightBox, noteBox] = [await revealLink(page).boundingBox(), await noteAction(page).boundingBox()];
  expect(Math.abs(weightBox.y - noteBox.y)).toBeLessThan(5); // na mesma linha (o formulário entra com uma animação)
  expect(Math.min(weightBox.height, noteBox.height)).toBeGreaterThanOrEqual(44);

  // A anotação funciona todos os dias, sem passar pelo peso. Aberta, o peso continua à mão no cartão.
  await (await showNoteField(page)).fill('Dia sem pesagem');
  await expect(page.getByRole('heading', { name: 'Corpo e notas' })).toBeVisible();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro salvo');
  let saved = Object.values(await mock.entries()).find((e) => e.date === today);
  expect(saved).toMatchObject({ note: 'Dia sem pesagem' });
  expect(saved).not.toHaveProperty('weight');

  // Uma pesagem extra continua possível: o link abre o campo, já com o foco.
  await revealLink(page).click();
  await expect(weightField(page)).toBeVisible();
  await expect(weightField(page)).toBeFocused();
  await expect(revealLink(page)).toHaveCount(0);
  await expect(weighInCard(page)).toHaveCount(0);
  // Abrir o campo não muda o registro.
  await expect(formStatus(page)).toHaveText('Registro salvo');
  await page.keyboard.type('81,9');
  await expect(formStatus(page)).toHaveText('Alterações não salvas');
  await page.getByRole('button', { name: 'Atualizar registro' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Registro atualizado' })).toBeVisible();
  saved = Object.values(await mock.entries()).find((e) => e.date === today);
  expect(saved).toMatchObject({ note: 'Dia sem pesagem', weight: 81.9 });
});

test('um dia que já tem peso mostra o campo, editável, em qualquer dia da semana', async ({ page }) => {
  const today = await setWeekday(page, WEDNESDAY);
  // Do seed: uma pesagem de quinta a sábado (longe do domingo) e um dia sem peso, fora do domingo.
  const weekday = (e) => new Date(`${e.date}T12:00:00Z`).getUTCDay();
  const entries = await mock.entries();
  const withWeight = weighed(entries).findLast((e) => weekday(e) > WEDNESDAY);
  const without = byDate(entries).findLast((e) => typeof e.weight !== 'number' && weekday(e) !== SUNDAY);
  const sunday = byDate(entries).findLast((e) => weekday(e) === SUNDAY && e.date < addDays(today, -7));

  await openApp(page);
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await page.getByRole('button', { name: editName(withWeight.date) }).click();
  // Sem link e sem toque: o peso gravado aparece direto, no cartão "Corpo e notas".
  await expect(weightField(page)).toHaveValue(withWeight.weight.toLocaleString('pt-BR'));
  await expect(revealLink(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Registrar peso neste dia' })).toHaveCount(0);
  await expect(weighInCard(page)).toHaveCount(0);
  await expect(formStatus(page)).toHaveText('Registro salvo');

  await weightField(page).fill('80,2');
  await page.getByRole('button', { name: 'Atualizar registro' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Registro atualizado' })).toBeVisible();
  expect((await mock.entries())[withWeight.id].weight).toBe(80.2);

  // Apagar o peso não esconde o campo no meio da edição.
  await weightField(page).fill('');
  await expect(weightField(page)).toBeVisible();
  await expect(weightField(page)).toHaveValue('');
  await expect(formStatus(page)).toHaveText('Alterações não salvas');
  await weightField(page).fill('80,2');
  await expect(formStatus(page)).toHaveText('Registro salvo');

  // Um dia passado sem peso: o link fala "neste dia" e não há lembrete (ele é só para hoje).
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await page.getByRole('button', { name: editName(without.date) }).click();
  await expect(noteArea(page)).toBeVisible();
  await expect(weightField(page)).toHaveCount(0);
  await expect(hint(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Registrar peso neste dia' }).click();
  await expect(weightField(page)).toBeFocused();

  // Um domingo antigo é dia de pesagem: o cartão de destaque aparece com o que foi gravado.
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await page.getByRole('button', { name: editName(sunday.date) }).click();
  await expect(weighInCard(page).getByText('Dia de pesagem', { exact: true })).toBeVisible();
  await expect(weighInCard(page).getByLabel('Peso (kg)')).toHaveValue(
    typeof sunday.weight === 'number' ? sunday.weight.toLocaleString('pt-BR') : '',
  );
});

test('o dia da pesagem dos Ajustes fica salvo na nuvem e muda o dia em que o campo aparece', async ({ page }) => {
  const today = await setWeekday(page, WEDNESDAY);
  await clearWeightsSince(addDays(today, -3));
  await openApp(page);
  await expect(noteArea(page)).toBeVisible();
  await expect(weighInCard(page)).toHaveCount(0);
  expect(await mock.settings()).toBeUndefined();

  await page.getByRole('button', { name: 'Ajustes' }).click();
  const group = page.getByRole('radiogroup', { name: 'Dia da pesagem' });
  await expect(group.getByRole('radio')).toHaveCount(7);
  // Os dias são lidos por extenso (na tela, só a letra).
  const names = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  for (const [i, name] of names.entries()) await expect(group.getByRole('radio').nth(i)).toHaveAccessibleName(name);
  await expect(group.locator('label')).toHaveText(names.map((name) => `${name[0].toUpperCase()}${name}`));
  await expect(group.getByRole('radio', { name: 'domingo' })).toBeChecked();
  await expect(page.locator('[data-weigh-in-settings]')).toContainText('Todo domingo');

  // Os rádios ficam escondidos atrás dos botões de dia: o toque é no botão.
  await group.locator('label').filter({ hasText: 'quinta-feira' }).click();
  await expect(group.getByRole('radio', { name: 'quinta-feira' })).toBeChecked();
  await expect(group.getByRole('radio', { name: 'domingo' })).not.toBeChecked();
  await expect.poll(async () => (await mock.settings())?.weighInDay).toBe(4);
  // Pelo teclado: as setas trocam o dia, como em qualquer grupo de rádio.
  await group.getByRole('radio', { name: 'quinta-feira' }).press('ArrowLeft');
  await expect(group.getByRole('radio', { name: 'quarta-feira' })).toBeChecked();
  await expect(group.getByRole('radio', { name: 'quarta-feira' })).toBeFocused();
  await expect(page.locator('[data-weigh-in-settings]')).toContainText('Toda quarta');
  await expect.poll(async () => (await mock.settings())?.weighInDay).toBe(3);
  // Só o campo alterado vai para a nuvem, como os outros ajustes.
  expect(await mock.settings()).toEqual({ weighInDay: 3, updatedAt: expect.any(String) });
  expect(new Set(await settingsWrites())).toEqual(new Set(['PATCH /users/teste/settings.json']));

  // Hoje (quarta) passou a ser dia de pesagem: o campo aparece em destaque.
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(weighInCard(page).getByText('Dia de pesagem', { exact: true })).toBeVisible();
  await expect(weightField(page)).toBeVisible();
  await expect(revealLink(page)).toHaveCount(0);

  // Sem a cópia local (outro aparelho), o dia escolhido vem da nuvem.
  await page.evaluate(() => localStorage.clear());
  await openApp(page);
  await expect(weighInCard(page).getByText('Dia de pesagem', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await expect(weightSection(page).getByText('Próxima pesagem: hoje')).toBeVisible();

  // De volta ao domingo: a quarta volta a ter só o link.
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page
    .getByRole('radiogroup', { name: 'Dia da pesagem' })
    .locator('label')
    .filter({ hasText: 'domingo' })
    .click();
  await expect.poll(async () => (await mock.settings())?.weighInDay).toBe(0);
  await page.getByRole('button', { name: 'Voltar' }).click();
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(noteArea(page)).toBeVisible();
  await expect(weighInCard(page)).toHaveCount(0);
  await expect(revealLink(page)).toBeVisible();
});

test('pesagem atrasada: o lembrete aparece no dia seguinte e pode ser dispensado na semana', async ({ page }) => {
  const today = await setWeekday(page, MONDAY);
  const sunday = addDays(today, -1);
  await clearWeightsSince(sunday);
  await openApp(page);

  const banner = hint(page);
  await expect(banner).toBeVisible();
  await expect(banner).toHaveText('Você não se pesou no domingo. Registrar hoje?');
  await expect(weightField(page)).toHaveCount(0);
  // Uma linha só no celular.
  expect((await banner.locator('p').boundingBox()).height).toBeLessThan(24);
  // Acima dos hábitos, onde é visto ao abrir o app.
  const dietBox = await page.getByRole('heading', { name: 'Dieta', exact: true }).boundingBox();
  expect((await banner.boundingBox()).y).toBeLessThan(dietBox.y);

  // Dispensar vale para esta semana de pesagem, neste aparelho, e não grava nada na nuvem.
  const requests = (await mock.log()).length;
  await banner.getByRole('button', { name: 'Dispensar o lembrete de pesagem desta semana' }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Hoje' })).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('diet-weighin-dismissed'))).toBe(sunday);
  expect((await mock.log()).slice(requests).filter((line) => !line.startsWith('GET'))).toEqual([]);
  await openApp(page);
  await expect(noteArea(page)).toBeVisible();
  await expect(hint(page)).toHaveCount(0);
  // O link discreto continua lá, e leva à mesma pesagem da semana.
  await revealLink(page).click();
  await expect(weighInCard(page).getByText('Pesagem da semana', { exact: true })).toBeVisible();
  await expect(weightField(page)).toBeFocused();
  await expect(weightField(page)).toBeInViewport({ ratio: 1 });

  // Sem a dispensa (ex.: outro aparelho), o lembrete volta; aceitar abre o campo em destaque.
  await page.evaluate(() => localStorage.removeItem('diet-weighin-dismissed'));
  await openApp(page);
  await hint(page).getByRole('button', { name: 'Registrar hoje?' }).click();
  await expect(hint(page)).toHaveCount(0);
  const card = weighInCard(page);
  await expect(card.getByText('Pesagem da semana', { exact: true })).toBeVisible();
  await expect(card.getByText('No lugar de domingo', { exact: true })).toBeVisible();
  await expect(weightField(page)).toBeFocused();
  await expect(revealLink(page)).toHaveCount(0);
  await page.keyboard.type('82,8');
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro salvo');
  expect(Object.values(await mock.entries()).find((e) => e.date === today)).toMatchObject({ weight: 82.8 });

  // Com a pesagem feita, o lembrete não volta, e o peso continua no cartão de destaque:
  // é a pesagem da semana, feita na segunda.
  await expect(card.getByText('Pesagem da semana', { exact: true })).toBeVisible();
  await expect(card.getByLabel('Peso (kg)')).toHaveValue('82,8');
  await openApp(page);
  await expect(weighInCard(page).getByLabel('Peso (kg)')).toHaveValue('82,8');
  await expect(weighInCard(page).getByText('Pesagem da semana', { exact: true })).toBeVisible();
  await expect(weightField(page)).toHaveCount(1);
  await expect(hint(page)).toHaveCount(0);
  await expect(formStatus(page)).toHaveText('Registro salvo');
});

test('pesagem atrasada: vale por 2 dias, some com a pesagem feita e segue o dia escolhido', async ({ page }) => {
  const today = await setWeekday(page, TUESDAY);
  const sunday = addDays(today, -2);
  const entries = await clearWeightsSince(sunday);
  await openApp(page);
  // Segundo dia depois do domingo: ainda lembra.
  await expect(hint(page)).toHaveText('Você não se pesou no domingo. Registrar hoje?');

  // Com o peso de segunda (a pesagem da semana já foi feita), não há o que lembrar.
  // O peso entra no registro que a segunda já tiver (quando hoje é mesmo terça, a semente do mock
  // cobre esse dia, e dois registros na mesma data esconderiam o peso), senão num registro novo.
  const monday = addDays(today, -1);
  const withMonday = structuredClone(entries);
  const mondayEntry = Object.values(withMonday).find((e) => e.date === monday);
  if (mondayEntry) mondayEntry.weight = 82.4;
  else withMonday[`${monday}-1`] = entry(monday, { weight: 82.4 });
  await putEntries(withMonday);
  await openApp(page);
  await expect(noteArea(page)).toBeVisible();
  await expect(hint(page)).toHaveCount(0);
  await expect(revealLink(page)).toBeVisible();

  // Pesagem na segunda-feira (pelos Ajustes de outro aparelho) e sem peso desde então:
  // a terça é o dia seguinte, e o lembrete fala em segunda.
  await putEntries(entries);
  await fetch(`${MOCK}/users/teste/settings.json`, { method: 'PUT', body: JSON.stringify({ weighInDay: 1 }) });
  await openApp(page);
  await expect(hint(page)).toHaveText('Você não se pesou na segunda. Registrar hoje?');

  // Quem nunca registrou peso não é lembrado.
  for (const e of Object.values(entries)) delete e.weight;
  await putEntries(entries);
  await openApp(page);
  await expect(noteArea(page)).toBeVisible();
  await expect(hint(page)).toHaveCount(0);
});

test('relatório com pesagens só semanais: pontos ligados, tendência, ritmo e próxima pesagem', async ({ page }) => {
  const today = await setWeekday(page, WEDNESDAY);
  // Oito domingos seguidos, 0,5 kg a menos por semana, e nenhum outro peso.
  const lastSunday = addDays(today, -3);
  const sundays = Array.from({ length: 8 }, (_, i) => addDays(lastSunday, -7 * (7 - i)));
  const weights = sundays.map((_, i) => 86 - i * 0.5);
  const entries = await mock.entries();
  for (const e of Object.values(entries)) delete e.weight;
  sundays.forEach((date, i) => {
    const existing = Object.values(entries).find((e) => e.date === date);
    if (existing) existing.weight = weights[i];
    else entries[`${date}-1`] = entry(date, { weight: weights[i] });
  });
  await putEntries(entries);

  await openApp(page);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  const section = weightSection(page);
  const tile = (label) =>
    section
      .locator('dl > div')
      .filter({ has: page.getByRole('term').filter({ hasText: new RegExp(`^${label}$`) }) })
      .getByRole('definition');

  // 60 dias: as 8 pesagens.
  await page.getByRole('button', { name: '60d', exact: true }).click();
  await expect(section).toContainText('8 pesagens no período');
  await expect(section).toContainText('82,5kg');
  await expect(section).toContainText(`Atual · ${dayMonth(lastSunday)}`);
  await expect(section).toContainText('Variação desde a pesagem anterior: −0,5 kg');
  await expect(section).toContainText(`Desde a pesagem de ${dayMonth(sundays[6])}`);
  await expect(tile('No período')).toHaveText(`−3,5 kg desde ${dayMonth(sundays[0])}`);
  await expect(tile('Ritmo')).toHaveText('−0,5 kg por semana');
  await expect(tile('Mínimo')).toHaveText(`82,5 kg ${dayMonth(lastSunday)}`);
  await expect(tile('Máximo')).toHaveText(`86,0 kg ${dayMonth(sundays[0])}`);
  await expect(section.getByText('Próxima pesagem: domingo')).toBeVisible();

  // Pontos ligados e a reta de tendência no lugar da média móvel de 7 dias.
  await expect(section.locator('.recharts-line')).toHaveCount(2);
  await expect(section.locator('.recharts-line-dots circle')).toHaveCount(8);
  await expect(section.getByText('Tendência', { exact: true }).last()).toBeVisible();
  await expect(section.getByText('Média de 7 dias')).toHaveCount(0);
  await expect(section.getByRole('img', { name: /^Gráfico do peso de / })).toHaveAccessibleName(
    /com a linha de tendência: −0,5 kg por semana\.$/,
  );
  // A tabela para leitores de tela segue o mesmo formato: data, peso e a linha de contexto.
  const table = section.getByRole('table');
  await expect(table.getByRole('columnheader')).toHaveText(['Data', 'Peso', 'Tendência']);
  await expect(table.getByRole('row')).toHaveCount(9);
  await expect(table.getByRole('row').last()).toContainText(/^Domingo, .*82,5 kg82,5 kg$/);

  // 14 dias: duas pesagens ligadas por uma linha, sem tendência nem ritmo (aparecem com mais dados).
  await page.getByRole('button', { name: '14d', exact: true }).click();
  await expect(section).toContainText('2 pesagens no período');
  await expect(section.locator('.recharts-line')).toHaveCount(1);
  await expect(section.locator('.recharts-line-dots circle')).toHaveCount(2);
  await expect(section.getByText('Tendência')).toHaveCount(0);
  await expect(section.getByRole('table').getByRole('columnheader')).toHaveText(['Data', 'Peso']);
  await expect(tile('No período')).toHaveText(`−0,5 kg desde ${dayMonth(sundays[6])}`);
  await expect(tile('Ritmo')).toContainText('em um período maior');

  // 7 dias: uma pesagem só. Sem gráfico, mas a variação da semana continua lá.
  await page.getByRole('button', { name: '7d', exact: true }).click();
  await expect(section).toContainText('1 pesagem no período');
  await expect(section).toContainText('Variação desde a pesagem anterior: −0,5 kg');
  await expect(section).toContainText('Só uma pesagem no período. Escolha um período maior para ver o gráfico.');
  await expect(section.locator('.recharts-line')).toHaveCount(0);
  await expect(tile('No período')).toContainText('só uma pesagem');

  // O formulário de hoje (quarta) mostra a mesma "próxima pesagem".
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(revealLink(page)).toHaveAccessibleDescription('Próxima pesagem: domingo');
});

test('relatório: o histórico diário que virou semanal troca a média móvel pela tendência', async ({ page }) => {
  const today = await setWeekday(page, WEDNESDAY);
  // Vinte dias seguidos de pesagem, até 31 dias atrás, e depois só os 4 últimos domingos.
  const entries = await mock.entries();
  for (const e of Object.values(entries)) delete e.weight;
  const setWeight = (date, weight) => {
    const existing = Object.values(entries).find((e) => e.date === date);
    if (existing) existing.weight = weight;
    else entries[`${date}-1`] = entry(date, { weight });
  };
  for (let ago = 50; ago >= 31; ago--) setWeight(addDays(today, -ago), 85 + (ago % 3) / 10);
  const lastSunday = addDays(today, -3);
  [84, 83.7, 83.4, 83.1].forEach((weight, i) => setWeight(addDays(lastSunday, -7 * (3 - i)), weight));
  await putEntries(entries);

  await openApp(page);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  const section = weightSection(page);

  // Últimos 30 dias: só as pesagens semanais.
  await page.getByRole('button', { name: '30d', exact: true }).click();
  await expect(section).toContainText('4 pesagens no período');
  await expect(section.getByText('Tendência', { exact: true }).last()).toBeVisible();
  await expect(section.getByText('Média de 7 dias')).toHaveCount(0);
  await expect(section).toContainText('−0,3 kg por semana');

  // Todo o histórico: as diárias ainda são maioria, e o gráfico fica como sempre foi.
  await page.getByRole('button', { name: 'Tudo', exact: true }).click();
  await expect(section).toContainText('24 pesagens no período');
  await expect(section.getByText('Média de 7 dias', { exact: true }).last()).toBeVisible();
  await expect(section.getByText('Tendência', { exact: true })).toHaveCount(0);
  await expect(section.getByRole('table').getByRole('columnheader')).toHaveText(['Data', 'Peso', 'Média de 7 dias']);
});
