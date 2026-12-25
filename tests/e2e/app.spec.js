import { editHistory, expect, mock, openApp, openExport, openReportTab, test } from './fixtures.js';

const formStatus = (page) => page.locator('form').getByText(/^(Novo registro|Alterações não salvas|Registro salvo)$/);

test('registra o dia de hoje e grava só esse registro', async ({ page }) => {
  await openApp(page);
  await expect(formStatus(page)).toHaveText('Novo registro');

  await page.getByRole('button', { name: 'Musculação' }).click();
  // Nome exato: os dias da faixa da semana também são botões, com "exercício 45 min" no rótulo.
  await page.getByRole('button', { name: '45 min', exact: true }).click();
  await page.getByRole('button', { name: '6–8 h' }).click();
  await page.getByRole('switch', { name: 'Estudou hoje' }).click();
  await page.getByRole('button', { name: '2–4 h' }).click();
  await page.getByRole('switch', { name: 'Teve refeição livre' }).click();
  await page.getByLabel('O que você comeu').fill('Pizza "quatro queijos"');
  await page.getByRole('button', { name: 'Salvar registro' }).click();

  await expect(page.getByRole('status')).toContainText('Registro salvo');
  await expect(formStatus(page)).toHaveText('Registro salvo');

  const saved = Object.values(await mock.entries()).find((e) => e.cheatMealDesc === 'Pizza "quatro queijos"');
  // Registro novo: a data é o id (duas abas ou dois aparelhos não criam dois registros no dia).
  expect(saved.id).toBe(await todayIn(page));
  expect(saved).toMatchObject({
    diet: true,
    exercise: 'Musculação',
    exerciseMinutes: 45,
    sleepCategory: '6-8h',
    sleepOk: true,
    studied: true,
    studyHours: '2-4h',
    cheatMeal: true,
  });
  const writes = (await mock.log()).filter((line) => !line.startsWith('GET'));
  expect(writes).toEqual([`PUT /users/teste/entries/${saved.id}.json`]);
});

test('pilates e fisioterapia são atividades do formulário, do histórico e do relatório', async ({ page }) => {
  await openApp(page);
  await expect(page.getByRole('button', { name: 'Pilates', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Fisioterapia', exact: true }).click();
  await page.getByRole('button', { name: '60 min', exact: true }).click();
  await page.getByRole('button', { name: '6–8 h' }).click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro salvo');

  const saved = (await mock.entries())[await todayIn(page)];
  expect(saved).toMatchObject({ exercise: 'Fisioterapia', exerciseMinutes: 60 });

  // No relatório, a legenda do gráfico de exercício lista os quatro tipos.
  await openReportTab(page, 'Dia a dia');
  const legend = page.getByRole('list', { name: 'Legenda' }).filter({ hasText: 'Caminhada' });
  await expect(legend.getByRole('listitem')).toHaveText(['Caminhada', 'Musculação', 'Pilates', 'Fisioterapia']);
});

test('valida campos obrigatórios e zera a duração ao desmarcar o exercício', async ({ page }) => {
  await openApp(page);
  const save = page.getByRole('button', { name: 'Salvar registro' });

  await page.getByRole('switch', { name: 'Estudou hoje' }).click();
  await expect(page.getByText('Escolha quanto tempo você estudou.')).toBeVisible();
  await expect(save).toBeDisabled();
  await page.getByRole('switch', { name: 'Estudou hoje' }).click();

  await page.getByRole('button', { name: 'Caminhada' }).click();
  await page.getByRole('button', { name: '30 min', exact: true }).click();
  await page.getByRole('button', { name: 'Caminhada' }).click(); // desmarca
  await page.getByRole('button', { name: 'Caminhada' }).click(); // marca de novo
  await expect(page.getByRole('button', { name: '30 min', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('Escolha a duração do exercício.')).toBeVisible();
});

test('abre um dia do histórico para edição e atualiza o mesmo registro', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Histórico' })).toBeVisible();

  const before = await mock.entries();
  await page
    .getByRole('button', { name: /^Editar registro de/ })
    .first()
    .click();
  await expect(formStatus(page)).toHaveText('Registro salvo');
  await expect(page.getByRole('button', { name: 'Tudo salvo' })).toBeVisible();

  const dietButtons = ['Segui', 'Escapei'];
  const pressed = await page.getByRole('button', { name: 'Segui', exact: true }).getAttribute('aria-pressed');
  await page.getByRole('button', { name: dietButtons[pressed === 'true' ? 1 : 0], exact: true }).click();
  await expect(formStatus(page)).toHaveText('Alterações não salvas');
  await page.getByRole('button', { name: 'Atualizar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro atualizado');

  const after = await mock.entries();
  expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
});

test('exclui um registro pelo histórico', async ({ page }) => {
  await openApp(page);
  const count = Object.keys(await mock.entries()).length;
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await editHistory(page);
  await page
    .getByRole('button', { name: /^Excluir registro de/ })
    .first()
    .click();
  await expect(page.getByRole('status')).toContainText(/Registro de .+ excluído/);
  await expect.poll(async () => Object.keys(await mock.entries()).length).toBe(count - 1);
});

test('relatório mostra metas, gráficos e exporta CSV', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await expect(page.getByText('Aderência às metas')).toBeVisible();
  await page.getByRole('tab', { name: 'Dia a dia' }).click();
  await expect(page.getByText('Sono por dia')).toBeVisible();

  await page.getByRole('button', { name: 'Tudo', exact: true }).click();
  const total = Object.keys(await mock.entries()).length;
  await expect(page.getByText(`${total} de ${total} registros`)).toBeVisible();

  await page.getByRole('tab', { name: 'Resumo' }).click();
  await openExport(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^dieta_teste_\d{4}-\d{2}-\d{2}\.csv$/);
});

test('sem conexão guarda a alteração e envia quando a conexão volta', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  await mock.offline(true);
  await page.getByRole('button', { name: 'Escapei', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Sem conexão');
  await expect(page.getByRole('button', { name: /Envio pendente/ })).toBeVisible();
  expect(Object.values(await mock.entries()).some((e) => e.date === today)).toBe(false);

  await mock.offline(false);
  await page.getByRole('button', { name: /Sincronizar agora/ }).click();
  await expect(page.getByRole('button', { name: /^Sincronizado/ })).toBeVisible();
  expect(Object.values(await mock.entries()).find((e) => e.date === today)).toMatchObject({ diet: false });
});

async function todayIn(page) {
  return page.evaluate(() => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}
