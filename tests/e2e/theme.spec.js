// Aparência (Ajustes → Preferências): escuro por padrão, claro ou automático, guardada no aparelho.
import { expect, openApp } from './fixtures.js';
import { seedPhotos, test, todayIn } from './photos-helpers.js';

const openSettings = (page) => page.getByRole('button', { name: 'Ajustes' }).click();
const choose = (page, name) => page.getByRole('group', { name: 'Aparência' }).getByRole('button', { name }).click();
const background = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const DARK = 'rgb(0, 0, 0)';
const LIGHT = 'rgb(248, 246, 241)';

test('o tema claro vale na hora, continua depois de recarregar e volta ao escuro', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  // O padrão é o escuro, mesmo com o aparelho no claro.
  expect(await background(page)).toBe(DARK);
  await openSettings(page);
  await choose(page, 'Claro');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect.poll(() => background(page)).toBe(LIGHT);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f8f6f1');

  // Ao reabrir, o tema já está no lugar quando a página começa a ser desenhada, antes do React.
  await page.addInitScript(() => {
    new MutationObserver((_, observer) => {
      if (!document.body) return;
      window.themeAtFirstBody = document.documentElement.dataset.theme;
      observer.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hoje' })).toBeVisible();
  expect(await page.evaluate(() => window.themeAtFirstBody)).toBe('light');
  expect(await background(page)).toBe(LIGHT);

  await openSettings(page);
  await choose(page, 'Escuro');
  await expect.poll(() => background(page)).toBe(DARK);
});

test('automático acompanha o aparelho com o app aberto', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await openSettings(page);
  await choose(page, 'Automático');
  await expect(page.getByText('Acompanha o tema do aparelho')).toBeVisible();
  expect(await background(page)).toBe(DARK);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => background(page)).toBe(LIGHT);
});

test('no tema claro, a legenda sobre a foto continua clara', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('diet-theme', 'light'));
  await openApp(page);
  await seedPhotos(page, [{ date: await todayIn(page), pose: 'front' }]);
  const caption = page.locator('[data-dark]').filter({ hasText: 'Frente' }).getByText('Frente', { exact: true });
  await expect(caption).toBeVisible();
  // Desenha a cor num canvas para ler o RGB, seja qual for o formato (oklch, rgb…).
  const light = await caption.evaluate((el) => {
    const context = document.createElement('canvas').getContext('2d');
    context.fillStyle = getComputedStyle(el).color;
    context.fillRect(0, 0, 1, 1);
    return Math.min(...context.getImageData(0, 0, 1, 1).data.slice(0, 3));
  });
  expect(light).toBeGreaterThan(200);

  // Com a foto em tela cheia (preta), a barra do navegador ou do sistema acompanha; ao fechar, volta.
  const bar = page.locator('meta[name="theme-color"]');
  await expect(bar).toHaveAttribute('content', '#f8f6f1');
  await page
    .getByRole('button', { name: /Foto de frente de/ })
    .first()
    .click();
  await expect(page.locator('[data-photo-screen]')).toBeVisible();
  await expect(bar).toHaveAttribute('content', '#000000');
  await page.keyboard.press('Escape');
  await expect(bar).toHaveAttribute('content', '#f8f6f1');
});
