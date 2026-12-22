import { MOCK, expect, mock, openApp, test } from './fixtures.js';

// Resumo para o médico no Relatório: abre ao toque, troca de período e copia o texto, sem levar as
// anotações nem a descrição das refeições.

const card = (page) => page.getByRole('region', { name: 'Resumo para o médico' });

test('abre, troca o período e copia só os números', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const entries = await mock.entries();
  for (const e of Object.values(entries)) Object.assign(e, { note: 'ZARABATANA', cheatMealDesc: 'ZARABATANA' });
  await fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: JSON.stringify(entries) });
  await openApp(page);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();

  await expect(card(page).getByText('Atividade física')).toHaveCount(0);
  await card(page).getByRole('button', { name: 'Ver o resumo para o médico' }).click();
  await expect(card(page).getByText('Atividade física')).toBeVisible();
  await card(page).getByText('12 meses').click();
  await expect(card(page).getByRole('radio', { name: '12 meses' })).toBeChecked();

  await card(page).getByRole('button', { name: 'Copiar texto' }).click();
  await expect(page.getByText('Resumo copiado')).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/^Resumo para consulta\nPeríodo: /);
  expect(text).toContain('ALIMENTAÇÃO');
  expect(text).not.toContain('ZARABATANA');
  await expect(card(page)).not.toContainText('ZARABATANA');
});
