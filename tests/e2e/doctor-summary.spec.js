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

  // Mostrar a tela ao médico não pode revelar o registro privado: há outro cartão entre os dois.
  const between = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('main section')].map((el) => el.getBoundingClientRect().top);
    const top = document.querySelector('[data-doctor-summary]').getBoundingClientRect().top;
    const index = document.querySelector('[data-routine-index]').getBoundingClientRect().top;
    return { next: Math.min(...cards.filter((y) => y > top)), index };
  });
  expect(between.next).toBe(between.index);
});
