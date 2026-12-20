import { expect, mock, openApp, test } from './fixtures.js';

// Este teste precisa do service worker do PWA (os demais o bloqueiam).
test.use({ serviceWorkers: 'allow' });

test('abre sem internet com o app em cache e os dados salvos no aparelho', async ({ page, context }) => {
  await openApp(page);
  await expect(page.getByRole('status')).toContainText('Pronto para usar offline');

  // Espera o service worker assumir a página (clientsClaim) depois de pré-carregar o app.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
      );
    }
  });

  await context.setOffline(true);
  await page.reload();

  await expect(page.getByRole('button', { name: 'Registrar', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Hoje' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Offline/ })).toBeVisible();

  // Os registros vêm da cópia local, e o relatório (carregado sob demanda) também está no cache.
  const total = Object.keys(await mock.entries()).length;
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await expect(page.getByText(`${total} dias registrados`)).toBeVisible();
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await expect(page.getByText('Aderência às metas')).toBeVisible();

  await context.setOffline(false);
});
