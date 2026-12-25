import { expect, mock, MOCK, openApp, openReportTab, test } from './fixtures.js';

// Resumo para o médico, no fim da aba Resumo do Relatório: abre ao toque, troca de período e copia o texto, sem levar as
// anotações nem a descrição das refeições.

const card = (page) => page.locator('[data-doctor-summary]');

test('abre, troca o período e copia só os números', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const entries = await mock.entries();
  for (const e of Object.values(entries)) Object.assign(e, { note: 'ZARABATANA', cheatMealDesc: 'ZARABATANA' });
  await fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: JSON.stringify(entries) });
  await openApp(page);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();

  await expect(card(page).getByText('Atividade física')).toHaveCount(0);
  await card(page).getByRole('button', { name: 'Resumo para o médico' }).click();
  await expect(card(page).getByText('Atividade física')).toBeVisible();
  const year = card(page).getByRole('button', { name: '12 meses' });
  await year.click();
  await expect(year).toHaveAttribute('aria-pressed', 'true');

  await card(page).getByRole('button', { name: 'Copiar texto' }).click();
  await expect(page.getByRole('status').getByText('Resumo copiado')).toBeAttached();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/^Resumo para consulta\nPeríodo: /);
  expect(text).toContain('ALIMENTAÇÃO');
  expect(text).not.toContain('ZARABATANA');
  await expect(card(page)).not.toContainText('ZARABATANA');

  // Mostrar a tela ao médico não pode revelar o registro privado: ele fica em outra aba, e só existe
  // na página com ela aberta.
  const privateCard = page.locator('[data-private-report]');
  await expect(privateCard).toHaveCount(0);
  await openReportTab(page, 'Longo prazo');
  await expect(privateCard).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test('sem registros no período escolhido, o resumo para o médico continua à mão', async ({ page }) => {
  const entries = await mock.entries();
  const limit = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
  const old = Object.fromEntries(Object.entries(entries).filter(([, e]) => e.date < limit));
  await fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: JSON.stringify(old) });
  await openApp(page);
  await openReportTab(page, 'Resumo');
  await page.getByRole('button', { name: '7d', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sem registros no período' })).toBeVisible();
  // Não há o que exportar do período; o resumo tem o período dele.
  await expect(page.getByRole('button', { name: 'Exportar dados' })).toHaveCount(0);
  await card(page).getByRole('button', { name: 'Resumo para o médico' }).click();
  await expect(card(page).getByText('Atividade física')).toBeVisible();
});
