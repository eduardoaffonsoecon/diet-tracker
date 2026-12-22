import { openApp } from './fixtures.js';
import { expect, liveCameraTracks, openedCameraStreams, test, trackCameraStreams } from './photos-helpers.js';

// Aparelho com duas câmeras (a câmera falsa do Chromium, sem arquivo de vídeo): o botão de trocar
// aparece, a frontal é a padrão e só uma câmera fica ligada por vez.
test.use({
  launchOptions: {
    args: ['--use-fake-device-for-media-stream=device-count=2', '--use-fake-ui-for-media-stream'],
  },
  permissions: ['camera'],
});

test('troca entre a câmera frontal (padrão, espelhada) e a traseira', async ({ page }) => {
  await trackCameraStreams(page);
  await page.addInitScript(() => {
    // Guarda o que o app pede à câmera.
    window.__constraints = [];
    const devices = navigator.mediaDevices;
    const tracked = devices.getUserMedia.bind(devices);
    devices.getUserMedia = (constraints) => {
      window.__constraints.push(constraints);
      return tracked(constraints);
    };
  });
  await openApp(page);
  await page.getByRole('button', { name: 'Tirar foto de frente' }).click();
  await page.getByRole('button', { name: 'Abrir a câmera', exact: true }).click();
  await expect(page.locator('[data-camera="ready"]')).toBeVisible();

  // Frontal por padrão, sem áudio, com a prévia espelhada.
  const preview = page.locator('[data-photo-screen] video');
  await expect(preview).toHaveAttribute('aria-label', 'Prévia da câmera frontal');
  await expect(preview).toHaveClass(/-scale-x-100/);
  expect(await page.evaluate(() => window.__constraints[0])).toMatchObject({
    audio: false,
    video: { facingMode: { ideal: 'user' } },
  });

  // Troca para a traseira: a anterior é desligada antes, e a prévia deixa de ser espelhada.
  await page.getByRole('button', { name: 'Usar a câmera traseira' }).click();
  await expect(preview).toHaveAttribute('aria-label', 'Prévia da câmera traseira');
  await expect(page.locator('[data-camera="ready"]')).toBeVisible();
  await expect(preview).not.toHaveClass(/-scale-x-100/);
  expect(await page.evaluate(() => window.__constraints.at(-1).video.facingMode)).toEqual({ ideal: 'environment' });
  expect(await openedCameraStreams(page)).toBe(2);
  expect(await liveCameraTracks(page)).toBe(1);

  // A foto da traseira sai em 3:4, sem espelhar (não há como conferir o espelho com a câmera
  // falsa sem arquivo; o teste da frontal, em photos.spec.js, confere).
  await page.getByRole('group', { name: 'Temporizador' }).getByRole('button', { name: 'Sem', exact: true }).click();
  await page.getByRole('button', { name: 'Tirar foto', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Foto de frente que acabou de ser tirada' })).toBeVisible();
  const size = await page
    .getByRole('img', { name: 'Foto de frente que acabou de ser tirada' })
    .evaluate((image) => image.decode().then(() => [image.naturalWidth, image.naturalHeight]));
  expect(size[0] / size[1]).toBeCloseTo(3 / 4, 2);
  expect(Math.max(...size)).toBeLessThanOrEqual(1600);

  // E de volta para a frontal.
  await page.getByRole('button', { name: 'Tirar outra' }).click();
  await page.getByRole('button', { name: 'Usar a câmera frontal' }).click();
  await expect(preview).toHaveAttribute('aria-label', 'Prévia da câmera frontal');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => liveCameraTracks(page)).toBe(0);
});
