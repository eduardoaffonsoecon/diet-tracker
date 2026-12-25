import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesSource, openZip } from '../../src/lib/zip.js';
import { openApp, openOtherExports, openSettingsPage } from './fixtures.js';
import { fakeAndroid } from './native-fake.js';
import { formatDayMonth } from '../../src/lib/dates.js';
import { nextPhotoDate } from '../../src/lib/photo-schedule.js';
import {
  addDays,
  denyCamera,
  expect,
  fakeNativeFiles,
  jpegFile,
  liveCameraTracks,
  longDate,
  makeJpeg,
  mock,
  nativeFiles,
  openedCameraStreams,
  seedPhotos,
  storedPhotos,
  storedTombstones,
  test,
  todayIn,
  trackCameraStreams,
} from './photos-helpers.js';

// Fotos de progresso: câmera do app (com a câmera falsa do Chromium), caminho sem câmera pelo
// seletor de arquivo, cartão do Registrar, linha do tempo, antes e depois e o backup em .zip.
// Em todos os testes, a fixture `network` (photos-helpers.js) confere que nenhuma requisição
// levou dados de foto: o app não as envia.

// Vídeo da câmera falsa: metade esquerda vermelha, metade direita azul (para conferir o espelho).
// Y4M sem compressão, escrito aqui mesmo.
const CAMERA_FILE = join(tmpdir(), 'diet-tracker-e2e-camera.y4m');
{
  const width = 640;
  const height = 480;
  const RED = [76, 85, 255]; // Y, U, V
  const BLUE = [29, 255, 107];
  const plane = (index, w, h) => {
    const data = Buffer.alloc(w * h);
    for (let y = 0; y < h; y++) {
      data.fill(RED[index], y * w, y * w + w / 2);
      data.fill(BLUE[index], y * w + w / 2, (y + 1) * w);
    }
    return data;
  };
  const frame = Buffer.concat([
    Buffer.from('FRAME\n'),
    plane(0, width, height),
    plane(1, width / 2, height / 2),
    plane(2, width / 2, height / 2),
  ]);
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F30:1 Ip A1:1 C420jpeg\n`);
  writeFileSync(CAMERA_FILE, Buffer.concat([header, frame, frame]));
}

test.use({
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-video-capture=${CAMERA_FILE}`,
    ],
  },
  permissions: ['camera'],
});

const formStatus = (page) => page.locator('form').getByText(/^(Novo registro|Alterações não salvas|Registro salvo)$/);
const card = (page) => page.locator('[data-photos-card]');
const slot = (page, pose) => page.locator(`[data-photo-slot="${pose}"]`);
const capture = (page, pose = 'frente') => page.getByRole('dialog', { name: `Foto de ${pose}` });
const cameraReady = (page) => page.locator('[data-camera="ready"]');
const galleryInput = (page) => page.locator('[data-photo-screen] input[data-photo-input="gallery"]');
const systemCameraInput = (page) => page.locator('[data-photo-screen] input[data-photo-input="camera"]');

async function openPhotosTab(page) {
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await page.getByRole('button', { name: 'Fotos', exact: true }).click();
}

// Cor média de uma faixa da foto guardada (0 a 1 da largura), para conferir o espelhamento.
const storedColorAt = (page, key, at) =>
  page.evaluate(
    async ({ key, at }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('diet-photos');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const bytes = await new Promise((resolve, reject) => {
        const request = db.transaction('full').objectStore('full').get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0);
      const [r, g, b] = context.getImageData(Math.floor(bitmap.width * at), Math.floor(bitmap.height / 2), 1, 1).data;
      return { r, g, b, width: bitmap.width, height: bitmap.height };
    },
    { key, at },
  );

test('uma vez a cada duas semanas: no meio do caminho, só a data das próximas e "Tirar agora"', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const last = addDays(today, -5);
  await seedPhotos(page, [
    { date: last, pose: 'front' },
    { date: last, pose: 'side' },
  ]);
  const waiting = page.locator('[data-photos-waiting]');
  await expect(waiting).toContainText(`Próximas em ${formatDayMonth(nextPhotoDate(last, 0))}`);
  await expect(slot(page, 'front')).toHaveCount(0);
  expect((await waiting.boundingBox()).height).toBeLessThan(90);

  // Quem quiser uma foto extra ainda pode.
  await waiting.getByRole('button', { name: 'Tirar agora' }).click();
  await expect(page.getByRole('button', { name: 'Tirar foto de frente' })).toBeVisible();
  await expect(waiting).toHaveCount(0);
});

test('passadas as duas semanas, o cartão volta a convidar', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  await seedPhotos(page, [{ date: addDays(today, -20), pose: 'front' }]);
  await expect(card(page)).toContainText('Uma vez a cada duas semanas');
  await expect(page.getByRole('button', { name: 'Tirar foto de frente' })).toBeVisible();
});

test('câmera do app: guia, contagem de 3 s, foto guardada na hora e espelhada como na prévia', async ({ page }) => {
  await trackCameraStreams(page);
  await openApp(page);
  const today = await todayIn(page);
  await expect(formStatus(page)).toHaveText('Novo registro');

  // Cartão vazio: as duas silhuetas e um botão por pose.
  await expect(card(page).getByRole('heading', { name: 'Fotos de progresso' })).toBeVisible();
  await expect(card(page).locator('[data-pose-figure]')).toHaveCount(2);
  await expect(card(page).getByText('Ficam neste aparelho. O backup leva junto.')).toBeVisible();
  const frontSlot = page.getByRole('button', { name: 'Tirar foto de frente' });
  await expect(page.getByRole('button', { name: 'Tirar foto de lado' })).toBeVisible();
  // Sem foto, os dois convites ficam em uma linha baixa, com alvos de toque confortáveis.
  const [frontBox, sideBox] = [await slot(page, 'front').boundingBox(), await slot(page, 'side').boundingBox()];
  expect(Math.abs(frontBox.y - sideBox.y)).toBeLessThan(5); // (o formulário entra com uma animação)
  for (const box of [frontBox, sideBox]) {
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeLessThanOrEqual(80);
  }

  // Primeira vez: as poses e as dicas antes da câmera, que ainda não foi ligada.
  await frontSlot.click();
  await expect(capture(page)).toBeVisible();
  await expect(capture(page).getByText('De frente para a câmera, pés na largura dos ombros')).toBeVisible();
  for (const tip of [
    'Mesmo lugar, mesma luz',
    'Celular na altura do peito',
    'Corpo inteiro no quadro',
    'Mesma roupa',
    'Mesmo horário',
  ]) {
    await expect(capture(page).getByText(tip)).toBeVisible();
  }
  expect(await openedCameraStreams(page)).toBe(0);
  await expect(page.getByRole('button', { name: 'Abrir a câmera', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Abrir a câmera', exact: true }).click();

  // Prévia ligada, com a silhueta da pose por cima e a câmera frontal espelhada.
  await expect(cameraReady(page)).toBeVisible();
  await expect(page.locator('[data-pose-overlay="front"] [data-pose-figure="front"]')).toBeVisible();
  await expect(page.getByLabel('Prévia da câmera frontal')).toHaveClass(/-scale-x-100/);
  expect(await liveCameraTracks(page)).toBe(1);

  // Temporizador: 10 s por padrão; com 3 s, os números grandes contam 3, 2, 1.
  const timer = page.getByRole('group', { name: 'Temporizador' });
  await expect(timer.getByRole('button', { name: '10 s' })).toHaveAttribute('aria-pressed', 'true');
  await timer.getByRole('button', { name: '3 s' }).click();
  await expect(timer.getByRole('button', { name: '3 s' })).toHaveAttribute('aria-pressed', 'true');

  // O disparo funciona pelo teclado; Esc durante a contagem só cancela a contagem.
  await page.getByRole('button', { name: 'Tirar foto em 3 segundos' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-countdown]')).toHaveText('3');
  await expect(page.getByRole('button', { name: 'Cancelar a contagem' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-countdown]')).toHaveCount(0);
  await expect(capture(page)).toBeVisible();

  await page.getByRole('button', { name: 'Tirar foto em 3 segundos' }).click();
  await expect(page.locator('[data-countdown]')).toHaveText('3');
  await expect(page.locator('[data-countdown]')).toHaveText('2');
  await expect(page.locator('[data-countdown]')).toHaveText('1');

  // Revisão: usar ou tirar outra. Nada foi guardado ainda.
  await expect(page.getByRole('img', { name: 'Foto de frente que acabou de ser tirada' })).toBeVisible();
  expect(Object.keys(await storedPhotos(page))).toEqual([]);
  await page.getByRole('button', { name: 'Tirar outra' }).click();
  await expect(cameraReady(page)).toBeVisible();
  await timer.getByRole('button', { name: 'Sem', exact: true }).click();
  await page.getByRole('button', { name: 'Tirar foto', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Usar foto' })).toBeFocused();
  await page.getByRole('button', { name: 'Usar foto' }).click();

  // Guardada na hora; depois da de frente, oferece a de lado. A câmera já foi desligada.
  await expect(page.getByText('Foto de frente guardada')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tirar a de lado' })).toBeFocused();
  await expect.poll(() => liveCameraTracks(page)).toBe(0);
  await page.getByRole('button', { name: 'Agora não' }).click();
  await expect(capture(page)).toBeHidden();

  // De volta ao cartão: miniatura com texto alternativo, foco no mesmo botão, formulário intacto.
  const alt = `Foto de frente de ${longDate(today, today)}`;
  await expect(slot(page, 'front')).toBeFocused();
  await expect(slot(page, 'front').getByRole('img', { name: alt })).toBeVisible();
  await expect(card(page).getByText('1 de 2 fotos')).toBeVisible();
  await expect(formStatus(page)).toHaveText('Novo registro');

  // A foto: retrato 3:4 e espelhada (o vermelho da esquerda da câmera foi para a direita).
  const stored = await storedPhotos(page);
  expect(Object.keys(stored)).toEqual([`${today}|front`]);
  expect(stored[`${today}|front`]).toMatchObject({ date: today, pose: 'front', width: 360, height: 480 });
  expect(stored[`${today}|front`].thumbStored).toBeGreaterThan(200);
  const left = await storedColorAt(page, `${today}|front`, 0.15);
  const right = await storedColorAt(page, `${today}|front`, 0.85);
  expect(left.b, 'azul à esquerda').toBeGreaterThan(left.r + 60);
  expect(right.r, 'vermelho à direita').toBeGreaterThan(right.b + 60);

  // Continua lá depois de recarregar, e nada foi para o registro do dia.
  await page.reload();
  await expect(slot(page, 'front').getByRole('img', { name: alt })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tirar foto de lado' })).toBeVisible();
  await expect(formStatus(page)).toHaveText('Novo registro');
});

test('a câmera desliga quando o app vai para o segundo plano e ao fechar a tela', async ({ page }) => {
  await trackCameraStreams(page);
  await openApp(page);
  await page.getByRole('button', { name: 'Tirar foto de lado' }).click();
  await page.getByRole('button', { name: 'Abrir a câmera', exact: true }).click();
  await expect(cameraReady(page)).toBeVisible();
  await expect(page.locator('[data-pose-overlay="side"] [data-pose-figure="side"]')).toBeVisible();
  expect(await liveCameraTracks(page)).toBe(1);

  // Segundo plano: a câmera é solta e a contagem, cancelada.
  await page.getByRole('button', { name: 'Tirar foto em 10 segundos' }).click();
  await expect(page.locator('[data-countdown]')).toBeVisible();
  const setVisibility = (state) =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await setVisibility('hidden');
  await expect.poll(() => liveCameraTracks(page)).toBe(0);
  await expect(page.locator('[data-countdown]')).toHaveCount(0);

  // De volta: a prévia religa sozinha.
  await setVisibility('visible');
  await expect(cameraReady(page)).toBeVisible();
  expect(await liveCameraTracks(page)).toBe(1);

  // "Voltar" do aparelho fecha a câmera (sem sair do app) e a desliga.
  await page.goBack();
  await expect(capture(page, 'lado')).toBeHidden();
  await expect.poll(() => liveCameraTracks(page)).toBe(0);
  await expect(card(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tirar foto de lado' })).toBeFocused();

  // Da segunda vez a câmera abre direto (o guia já foi visto); o botão de dicas o traz de volta.
  await page.getByRole('button', { name: 'Tirar foto de lado' }).click();
  await expect(cameraReady(page)).toBeVisible();
  await page.getByRole('button', { name: 'Poses e dicas' }).click();
  const guide = page.getByRole('dialog', { name: 'Como tirar as fotos' });
  await expect(guide.getByText('Mesma roupa')).toBeVisible();
  await page.keyboard.press('Escape'); // fecha só o guia
  await expect(guide).toBeHidden();
  await expect(capture(page, 'lado')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Poses e dicas' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(capture(page, 'lado')).toBeHidden();
  await expect.poll(() => liveCameraTracks(page)).toBe(0);
  expect(Object.keys(await storedPhotos(page))).toEqual([]);
});

test('sem permissão para a câmera: câmera do celular e galeria pelo seletor de arquivo', async ({ page }) => {
  await denyCamera(page);
  await openApp(page);
  const today = await todayIn(page);
  const front = await makeJpeg(page, { width: 1200, height: 2400, color: '#7a4b4b', label: 'frente' });
  const side = await makeJpeg(page, { width: 900, height: 1200, color: '#4b7a55', label: 'lado' });

  await page.getByRole('button', { name: 'Tirar foto de frente' }).click();
  await page.getByRole('button', { name: 'Abrir a câmera', exact: true }).click();

  // A câmera do app não abriu: aviso, as poses e as dicas, e os dois caminhos pelo sistema.
  await expect(capture(page).getByRole('status').filter({ hasText: 'sem permissão para usar a câmera' })).toBeVisible();
  await expect(capture(page).locator('[data-pose-figure]')).toHaveCount(2);
  await expect(capture(page).getByText('Mesmo lugar, mesma luz')).toBeVisible();
  await expect(capture(page).getByText('Abrir a câmera do celular')).toBeVisible();
  await expect(capture(page).getByText('Escolher da galeria')).toBeVisible();
  await expect(systemCameraInput(page)).toHaveAttribute('capture', 'user');
  await expect(systemCameraInput(page)).toHaveAttribute('accept', 'image/*');
  await expect(galleryInput(page)).toHaveAttribute('accept', 'image/*');
  expect(await galleryInput(page).getAttribute('capture')).toBeNull();

  // Um arquivo que não é imagem é recusado com um aviso.
  await galleryInput(page).setInputFiles({ name: 'nota.txt', mimeType: 'text/plain', buffer: Buffer.from('oi') });
  await expect(capture(page).getByRole('alert')).toHaveText('Escolha um arquivo de imagem.');

  // Câmera do celular -> revisão -> usar.
  await systemCameraInput(page).setInputFiles(jpegFile(front, 'IMG_0001.jpg'));
  await expect(page.getByRole('img', { name: 'Foto de frente que acabou de ser tirada' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Escolher outra' })).toBeVisible();
  await page.getByRole('button', { name: 'Usar foto' }).click();

  // Depois da de frente, direto para a de lado, pela galeria.
  await page.getByRole('button', { name: 'Tirar a de lado' }).click();
  await expect(capture(page, 'lado')).toBeVisible();
  await galleryInput(page).setInputFiles(jpegFile(side, 'galeria.jpg'));
  await expect(page.getByRole('img', { name: 'Foto de lado que acabou de ser tirada' })).toBeVisible();
  await page.getByRole('button', { name: 'Usar foto' }).click();
  await expect(capture(page, 'lado')).toBeHidden();

  // As duas no cartão; a foto grande foi reduzida (maior lado 1600) sem cortar, com miniatura.
  await expect(card(page).getByText('Frente e lado prontas')).toBeVisible();
  await expect(
    slot(page, 'front').getByRole('img', { name: `Foto de frente de ${longDate(today, today)}` }),
  ).toBeVisible();
  await expect(
    slot(page, 'side').getByRole('img', { name: `Foto de lado de ${longDate(today, today)}` }),
  ).toBeVisible();
  const stored = await storedPhotos(page);
  expect(stored[`${today}|front`]).toMatchObject({ width: 800, height: 1600 });
  expect(stored[`${today}|side`]).toMatchObject({ width: 900, height: 1200 });
  expect(stored[`${today}|front`].thumbBytes).toBeLessThan(stored[`${today}|front`].bytes);

  // Miniaturas de volta depois de recarregar.
  await page.reload();
  await expect(slot(page, 'front').getByRole('img')).toBeVisible();
  await expect(slot(page, 'side').getByRole('img')).toBeVisible();
  await expect(card(page).getByText('Frente e lado prontas')).toBeVisible();
  // Com foto, o quadro é a miniatura grande, e onde elas ficam passa a ser assunto dos Ajustes.
  expect((await slot(page, 'front').boundingBox()).height).toBeGreaterThan(150);
  await expect(card(page)).not.toContainText('Ficam neste aparelho');
});

test('navegador sem câmera no app: só as opções do sistema', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, get: () => undefined });
  });
  await openApp(page);
  await page.getByRole('button', { name: 'Tirar foto de frente' }).click();
  await expect(capture(page).getByText('Este navegador não abre a câmera dentro do app')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abrir a câmera', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tentar a câmera de novo' })).toHaveCount(0);
  await expect(capture(page).getByText('Abrir a câmera do celular')).toBeVisible();
  await expect(capture(page).getByText('Escolher da galeria')).toBeVisible();

  // Tab fica preso na tela cheia; Esc fecha e devolve o foco.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement.closest('[data-photo-screen]')))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(capture(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Tirar foto de frente' })).toBeFocused();
});

test('as fotos não entram no registro nem em requisição alguma, mesmo salvando o dia', async ({ page, network }) => {
  await denyCamera(page);
  await openApp(page);
  const today = await todayIn(page);

  for (const [pose, name] of [
    ['front', 'frente'],
    ['side', 'lado'],
  ]) {
    await slot(page, pose).click();
    // Na primeira vez o guia aparece antes; depois o app tenta a câmera direto (e ela é negada).
    if (pose === 'front') await page.getByRole('button', { name: 'Abrir a câmera', exact: true }).click();
    await expect(capture(page, name).getByText(/sem permissão para usar a câmera/)).toBeVisible();
    await galleryInput(page).setInputFiles(jpegFile(await makeJpeg(page, { label: name })));
    await page.getByRole('button', { name: 'Usar foto' }).click();
    if (pose === 'front') await page.getByRole('button', { name: 'Agora não' }).click();
    await expect(capture(page, name)).toBeHidden();
  }
  await expect(card(page).getByText('Frente e lado prontas')).toBeVisible();
  await expect(formStatus(page)).toHaveText('Novo registro');

  // Salva o registro do dia com as fotos no aparelho.
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(formStatus(page)).toHaveText('Registro salvo');
  await expect(slot(page, 'front').getByRole('img')).toBeVisible();

  // Passa pelas telas que leem e mostram as fotos.
  await openPhotosTab(page);
  await expect(page.locator('[data-photo-day]')).toHaveCount(1);
  await openSettingsPage(page, 'backup');
  await expect(page.locator('[data-photos-settings]').getByText(/^2 fotos em 1 dia · /)).toBeVisible();

  // O registro gravado tem só os campos de sempre.
  const saved = Object.values(await mock.entries()).find((entry) => entry.date === today);
  expect(saved).toBeTruthy();
  expect(JSON.stringify(saved)).not.toMatch(/photo|foto|thumb|image|blob/i);
  expect(JSON.stringify((await mock.settings()) ?? {})).not.toMatch(/photo|foto|thumb/i);
  const writes = network.filter((request) => request.method !== 'GET' && request.body);
  expect(writes.length, 'houve gravação no Firebase falso').toBeGreaterThan(0);

  // No aparelho, fora do IndexedDB, só as preferências da câmera e a contagem de fotos que o aparelho
  // guarda (um número, para avisar quando o app volta sem elas). Nenhuma imagem no localStorage.
  const local = await page.evaluate(() => Object.entries(localStorage));
  for (const [key, value] of local) {
    expect(value, `localStorage.${key}`).not.toMatch(/data:image|\/9j\//);
    if (/photo|foto/i.test(key)) expect(['diet-photo-prefs', 'diet-photos-here']).toContain(key);
    if (key === 'diet-photos-here') expect(value).toMatch(/^\d{1,6}$/);
  }
  expect(Object.keys(await storedPhotos(page)).sort()).toEqual([`${today}|front`, `${today}|side`]);
});

test('visualizador no Registrar: ampliar, refazer e excluir com confirmação', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const yesterday = addDays(today, -1);
  await seedPhotos(page, [
    { date: today, pose: 'front' },
    { date: today, pose: 'side' },
    { date: yesterday, pose: 'front' },
  ]);
  const alt = `Foto de frente de ${longDate(today, today)}`;
  const viewer = page.getByRole('dialog', { name: alt });

  // Tocar na miniatura abre a foto inteira; Esc fecha e o foco volta para a miniatura.
  await slot(page, 'front').click();
  await expect(viewer.getByRole('img', { name: alt })).toBeVisible();
  await expect(viewer.getByRole('button', { name: /Dia (anterior|seguinte)/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  await expect(slot(page, 'front')).toBeFocused();

  // Excluir pede confirmação; cancelar (ou Esc) mantém a foto e a tela.
  await slot(page, 'front').click();
  await viewer.getByRole('button', { name: 'Excluir' }).click();
  const confirm = page.getByRole('dialog', { name: 'Excluir esta foto?' });
  await expect(
    confirm.getByText(`A foto de frente de ${longDate(today, today)} será apagada deste aparelho`),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(viewer.getByRole('img', { name: alt })).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Excluir' })).toBeFocused();

  // "Voltar" do aparelho com a confirmação aberta fecha só a confirmação.
  await viewer.getByRole('button', { name: 'Excluir' }).click();
  await expect(confirm).toBeVisible();
  await page.goBack();
  await expect(confirm).toBeHidden();
  await expect(viewer).toBeVisible();

  // Confirmando, a foto some do aparelho e o quadro volta a pedir a foto.
  await viewer.getByRole('button', { name: 'Excluir' }).click();
  await confirm.getByRole('button', { name: 'Excluir' }).click();
  await expect(viewer).toBeHidden();
  await expect(page.getByRole('button', { name: 'Tirar foto de frente' })).toBeFocused();
  await expect(card(page).getByText('1 de 2 fotos')).toBeVisible();
  expect(Object.keys(await storedPhotos(page)).sort()).toEqual([`${yesterday}|front`, `${today}|side`]);

  // Refazer leva à câmera daquela pose; fechar sem tirar mantém a foto antiga.
  const before = (await storedPhotos(page))[`${today}|side`].sha;
  await slot(page, 'side').click();
  await page.getByRole('button', { name: 'Refazer' }).click();
  await expect(capture(page, 'lado')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(capture(page, 'lado')).toBeHidden();
  expect((await storedPhotos(page))[`${today}|side`].sha).toBe(before);

  // Refazendo de verdade, a foto do dia é trocada (a de ontem não muda).
  await slot(page, 'side').click();
  await page.getByRole('button', { name: 'Refazer' }).click();
  await galleryInput(page).setInputFiles(jpegFile(await makeJpeg(page, { color: '#225588', label: 'nova' })));
  await page.getByRole('button', { name: 'Usar foto' }).click();
  await expect(capture(page, 'lado')).toBeHidden();
  const after = await storedPhotos(page);
  expect(after[`${today}|side`].sha).not.toBe(before);
  expect(Object.keys(after).sort()).toEqual([`${yesterday}|front`, `${today}|side`]);

  // Em um dia passado o cartão mostra as fotos daquele dia; excluída continua excluída ao recarregar.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Tirar foto de frente' })).toBeVisible();
  await expect(slot(page, 'side').getByRole('img')).toBeVisible();
});

test('Histórico > Fotos: linha do tempo por mês e visualizador que passa pelos dias', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const [d1, d2, d3] = [addDays(today, -40), addDays(today, -5), today];
  await seedPhotos(page, [
    { date: d1, pose: 'front', color: '#703030' },
    { date: d1, pose: 'side', color: '#703030' },
    { date: d2, pose: 'front', color: '#307030' },
    { date: d3, pose: 'front', color: '#303070' },
    { date: d3, pose: 'side', color: '#303070' },
  ]);
  const alt = (date, pose = 'frente') => `Foto de ${pose} de ${longDate(date, today)}`;

  await openPhotosTab(page);
  const timeline = page.locator('[data-photos-timeline]');
  await expect(timeline.getByText('5 fotos')).toBeVisible();
  await expect(timeline.getByText(/em 3 dias · /)).toBeVisible();

  // Um grupo por mês (do mais recente para o mais antigo) e um cartão por dia, com frente e lado.
  const monthLabel = (date) => {
    const text = new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const months = [...new Set([d3, d2, d1].map(monthLabel))];
  for (const month of months) await expect(timeline.getByRole('region', { name: month })).toBeVisible();
  await expect(timeline.locator('[data-photo-day]')).toHaveCount(3);
  expect(
    await timeline.locator('[data-photo-day]').evaluateAll((days) => days.map((day) => day.dataset.photoDay)),
  ).toEqual([d3, d2, d1]);
  await expect(timeline.locator(`[data-photo-day="${d3}"]`).getByText('Hoje')).toBeVisible();

  // Miniaturas com texto alternativo, carregadas quando chegam perto da tela (lazy).
  const thumb = timeline.getByRole('button', { name: alt(d1), exact: true });
  await thumb.scrollIntoViewIfNeeded();
  await expect(thumb.getByRole('img', { name: alt(d1) })).toHaveAttribute('loading', 'lazy');
  // A pose que faltou naquele dia pode ser completada depois.
  await expect(
    timeline.getByRole('button', { name: `Adicionar foto de lado de ${longDate(d2, today)}` }),
  ).toBeVisible();

  // Abre a mais antiga e passa pelos dias com as setas do teclado.
  await thumb.click();
  const viewer = page.locator('[data-photo-viewer]');
  const full = viewer.locator('[data-photo-full]');
  await expect(full).toHaveAttribute('alt', alt(d1));
  await expect(viewer.getByText('1 de 3', { exact: true })).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Dia anterior' })).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(full).toHaveAttribute('alt', alt(d2));
  await page.keyboard.press('ArrowRight');
  await expect(full).toHaveAttribute('alt', alt(d3));
  await expect(viewer.getByText('3 de 3', { exact: true })).toBeVisible();
  await page.keyboard.press('ArrowRight'); // não há mais para onde ir
  await expect(full).toHaveAttribute('alt', alt(d3));
  await expect(viewer.getByRole('button', { name: 'Dia seguinte' })).toBeDisabled();
  await page.keyboard.press('ArrowLeft');
  await expect(full).toHaveAttribute('alt', alt(d2));
  await expect(viewer.getByRole('status')).toHaveText(`${alt(d2)}, 2 de 3`);

  // Deslizar: para a direita volta um dia; para a esquerda avança.
  const box = await viewer.locator('[data-photo-stage]').boundingBox();
  const swipe = async (from, to) => {
    await page.mouse.move(box.x + box.width * from, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * to, box.y + box.height / 2 + 6, { steps: 4 });
    await page.mouse.up();
  };
  await swipe(0.3, 0.7);
  await expect(full).toHaveAttribute('alt', alt(d1));
  await swipe(0.7, 0.3);
  await expect(full).toHaveAttribute('alt', alt(d2));
  // E os botões.
  await viewer.getByRole('button', { name: 'Dia seguinte' }).click();
  await expect(full).toHaveAttribute('alt', alt(d3));

  // Frente | Lado no mesmo dia; as setas passam só pelos dias que têm aquela pose.
  await viewer.getByRole('group', { name: 'Pose' }).getByRole('button', { name: 'Lado' }).click();
  await expect(full).toHaveAttribute('alt', alt(d3, 'lado'));
  await expect(viewer.getByText('2 de 2', { exact: true })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(full).toHaveAttribute('alt', alt(d1, 'lado'));

  // Excluir na linha do tempo segue para a foto vizinha; Esc fecha e o foco volta à miniatura.
  await viewer.getByRole('button', { name: 'Excluir' }).click();
  await page.getByRole('dialog', { name: 'Excluir esta foto?' }).getByRole('button', { name: 'Excluir' }).click();
  await expect(full).toHaveAttribute('alt', alt(d3, 'lado'));
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  await expect(thumb).toBeFocused();
  await expect(timeline.getByText('4 fotos')).toBeVisible();
  await expect(
    timeline.getByRole('button', { name: `Adicionar foto de lado de ${longDate(d1, today)}` }),
  ).toBeVisible();

  // A escolha "Fotos" é lembrada ao voltar para a aba.
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Fotos', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(timeline).toBeVisible();
});

test('Histórico > Fotos sem fotos: as poses e um botão para tirar as de hoje', async ({ page }) => {
  await denyCamera(page);
  await openApp(page);
  await openPhotosTab(page);
  const empty = page.locator('[data-photos-empty]');
  await expect(empty.getByRole('heading', { name: 'Suas fotos de progresso' })).toBeVisible();
  await expect(empty.locator('[data-pose-figure]')).toHaveCount(2);
  await expect(empty.getByText('Frente', { exact: true })).toBeVisible();
  await expect(empty.getByText('Lado', { exact: true })).toBeVisible();

  await empty.getByRole('button', { name: 'Tirar as fotos de hoje' }).click();
  await expect(capture(page)).toBeVisible();
  await page.getByRole('button', { name: 'Abrir a câmera', exact: true }).click();
  await galleryInput(page).setInputFiles(jpegFile(await makeJpeg(page, { label: 'hoje' })));
  await page.getByRole('button', { name: 'Usar foto' }).click();
  await page.getByRole('button', { name: 'Agora não' }).click();

  // A linha do tempo aparece; com uma foto só, ainda não há o que comparar.
  await expect(page.locator('[data-photo-day]')).toHaveCount(1);
  await expect(page.locator('[data-photo-compare]').getByText('Só há uma foto de frente.')).toBeVisible();
  await expect(page.getByRole('slider')).toHaveCount(0);
});

test('antes e depois: datas padrão, divisor pelo teclado e pelo arrasto, lado a lado e poses', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const [d1, d2, d3] = [addDays(today, -42), addDays(today, -15), today];
  await seedPhotos(page, [
    { date: d1, pose: 'front', color: '#803030' },
    { date: d2, pose: 'front', color: '#308030' },
    { date: d3, pose: 'front', color: '#303080' },
    { date: d2, pose: 'side', color: '#308030' },
    { date: d3, pose: 'side', color: '#303080' },
  ]);
  await openPhotosTab(page);
  const compare = page.locator('[data-photo-compare]');
  const before = compare.getByLabel('Antes', { exact: true });
  const after = compare.getByLabel('Depois', { exact: true });
  const slider = compare.getByRole('slider', { name: 'Divisor entre o antes e o depois' });
  const frame = compare.locator('[data-compare-frame]');

  // Padrão: a primeira foto e a mais recente; mostra as datas e os dias entre elas.
  await expect(compare.getByRole('heading', { name: 'Antes e depois' })).toBeVisible();
  await expect(before).toHaveValue(d1);
  await expect(after).toHaveValue(d3);
  await expect(compare.locator('[data-compare-span]')).toHaveText('42 dias entre as fotos · 6 semanas');
  await expect(frame.getByRole('img', { name: `Antes: foto de frente de ${longDate(d1, today)}` })).toBeVisible();
  const afterImage = frame.getByRole('img', { name: `Depois: foto de frente de ${longDate(d3, today)}` });
  await expect(afterImage).toBeVisible();
  await expect(frame).toContainText('Antes');
  await expect(frame).toContainText('Depois');

  // O divisor é um slider de verdade, operável pelo teclado.
  await expect(slider).toHaveAttribute('aria-valuemin', '0');
  await expect(slider).toHaveAttribute('aria-valuemax', '100');
  await expect(slider).toHaveAttribute('aria-valuenow', '50');
  await expect(slider).toHaveAttribute('aria-valuetext', '50% da foto de antes, 50% da foto de depois');
  await slider.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveAttribute('aria-valuenow', '48');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuenow', '58');
  expect(await afterImage.evaluate((el) => el.style.clipPath)).toBe('inset(0px 0px 0px 58%)');
  await page.keyboard.press('PageDown');
  await expect(slider).toHaveAttribute('aria-valuenow', '48');
  await page.keyboard.press('Home');
  await expect(slider).toHaveAttribute('aria-valuenow', '0');
  await page.keyboard.press('ArrowLeft'); // não passa do limite
  await expect(slider).toHaveAttribute('aria-valuenow', '0');
  await page.keyboard.press('End');
  await expect(slider).toHaveAttribute('aria-valuenow', '100');
  await expect(slider).toHaveAttribute('aria-valuetext', '100% da foto de antes, 0% da foto de depois');
  await expect(slider).toBeFocused();

  // Arrastando (ou tocando) em qualquer ponto da foto.
  await frame.scrollIntoViewIfNeeded();
  const box = await frame.boundingBox();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.3, { steps: 5 });
  await page.mouse.up();
  await expect(slider).toHaveAttribute('aria-valuenow', '25');

  // Trocar as datas: cada lista só oferece o que mantém "antes" antes de "depois".
  expect(await before.locator('option').evaluateAll((options) => options.map((o) => o.value))).toEqual([d1, d2]);
  expect(await after.locator('option').evaluateAll((options) => options.map((o) => o.value))).toEqual([d2, d3]);
  await before.selectOption(d2);
  await expect(compare.locator('[data-compare-span]')).toHaveText('15 dias entre as fotos · 2 semanas e 1 dia');
  await expect(frame.getByRole('img', { name: `Antes: foto de frente de ${longDate(d2, today)}` })).toBeVisible();
  expect(await after.locator('option').evaluateAll((options) => options.map((o) => o.value))).toEqual([d3]);

  // Lado a lado.
  await compare.getByRole('button', { name: 'Lado a lado' }).click();
  await expect(compare.getByRole('slider')).toHaveCount(0);
  const side = compare.locator('[data-compare-side]');
  await expect(side.getByRole('img', { name: `Antes: foto de frente de ${longDate(d2, today)}` })).toBeVisible();
  await expect(side.getByRole('img', { name: `Depois: foto de frente de ${longDate(d3, today)}` })).toBeVisible();
  await expect(compare.getByRole('button', { name: 'Lado a lado' })).toHaveAttribute('aria-pressed', 'true');

  // Frente | Lado: cada pose com as suas datas (as de lado são só duas).
  await compare.getByRole('group', { name: 'Pose da comparação' }).getByRole('button', { name: 'Lado' }).click();
  await expect(before).toHaveValue(d2);
  await expect(after).toHaveValue(d3);
  await expect(side.getByRole('img', { name: `Antes: foto de lado de ${longDate(d2, today)}` })).toBeVisible();
  await expect(side.getByRole('img', { name: `Depois: foto de lado de ${longDate(d3, today)}` })).toBeVisible();
  await compare.getByRole('button', { name: 'Deslizar' }).click();
  await expect(compare.getByRole('slider')).toBeVisible();
});

test('Ajustes: exporta só as fotos em .zip e importa de volta, mesclando sem apagar nada', async ({ page }) => {
  await denyCamera(page);
  await openApp(page);
  const today = await todayIn(page);
  const old = addDays(today, -7);
  await seedPhotos(page, [
    { date: old, pose: 'front', color: '#705030' },
    { date: today, pose: 'front', color: '#305070' },
    { date: today, pose: 'side', color: '#507030' },
  ]);
  const original = await storedPhotos(page);

  await openSettingsPage(page, 'backup');
  const block = page.locator('[data-photos-settings]');
  await expect(page.getByRole('heading', { name: 'Fotos', exact: true })).toBeVisible();
  await expect(block.getByText(/^3 fotos em 2 dias · \d+(,\d)? (kB|MB)$/)).toBeVisible();
  // O aviso de que elas se perdem sem backup fica à vista; o detalhe, em "Saiba mais".
  const warning = page.getByText('As fotos ficam só neste aparelho e se perdem sem backup.');
  await expect(warning).toBeVisible();
  const detail = page.getByText(/Se o app for desinstalado ou os dados dele forem limpos, elas somem\./);
  await expect(detail).toBeHidden();
  await warning.click();
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('O backup completo leva todas em um arquivo, para guardar em outro lugar');

  const exports = await openOtherExports(page);
  // Exportar só as fotos (em Outras exportações): um download com todas elas, o manifesto
  // e um leia-me.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    exports.getByRole('button', { name: /Exportar fotos \(\.zip\)/ }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`diet-tracker-fotos-${today}.zip`);
  await expect(page.getByText(/^3 fotos exportadas \(/).first()).toBeVisible();
  const zipPath = await download.path();
  const zipBytes = readFileSync(zipPath);
  const zip = await openZip(bytesSource(new Uint8Array(zipBytes)));
  expect(zip.entries.map((entry) => entry.name)).toEqual([
    `${old}_frente.jpg`,
    `${today}_frente.jpg`,
    `${today}_lado.jpg`,
    'manifest.json',
    'LEIA-ME.txt',
  ]);
  const manifest = JSON.parse(new TextDecoder().decode(await zip.read(zip.entries[3])));
  expect(manifest).toMatchObject({ app: 'diet-tracker', kind: 'progress-photos', version: 1 });
  expect(manifest.photos.map((photo) => `${photo.date}|${photo.pose}`)).toEqual(Object.keys(original).sort());
  // O arquivo abre em qualquer descompactador.
  expect(execFileSync('unzip', ['-t', zipPath]).toString()).toMatch(/No errors detected/);

  // Apaga duas fotos pelo app (a linha do tempo e o visualizador).
  await openPhotosTab(page);
  for (const [date, pose] of [
    [old, 'frente'],
    [today, 'lado'],
  ]) {
    await page.getByRole('button', { name: `Foto de ${pose} de ${longDate(date, today)}`, exact: true }).click();
    await page.locator('[data-photo-viewer]').getByRole('button', { name: 'Excluir' }).click();
    const confirm = page.getByRole('dialog', { name: 'Excluir esta foto?' });
    await confirm.getByRole('button', { name: 'Excluir' }).click();
    await expect(confirm).toBeHidden();
    // Com outra foto daquela pose, o visualizador segue para ela; sem, fecha sozinho.
    if (await page.locator('[data-photo-viewer]').isVisible()) await page.keyboard.press('Escape');
    await expect(page.locator('[data-photo-viewer]')).toBeHidden();
  }
  expect(Object.keys(await storedPhotos(page))).toEqual([`${today}|front`]);
  // Cada exclusão deixa uma lápide (data, pose e hora), sem imagem: é o que uma sincronização
  // futura usa para levar a exclusão a outro aparelho.
  const tombstones = await storedTombstones(page);
  expect(Object.keys(tombstones).sort()).toEqual([`${old}|front`, `${today}|side`].sort());
  expect(Date.parse(tombstones[`${old}|front`])).toBeGreaterThan(Date.parse(original[`${old}|front`].updatedAt));

  // Uma foto nova, que não está no zip: a importação não pode mexer nela.
  await page.getByRole('button', { name: `Adicionar foto de lado de ${longDate(today, today)}` }).click();
  await page.getByRole('button', { name: 'Abrir a câmera', exact: true }).click();
  await galleryInput(page).setInputFiles(jpegFile(await makeJpeg(page, { color: '#aa2222', label: 'nova' })));
  await page.getByRole('button', { name: 'Usar foto' }).click();
  await expect(capture(page, 'lado')).toBeHidden();
  const edited = await storedPhotos(page);
  expect(edited[`${today}|side`].sha).not.toBe(original[`${today}|side`].sha);

  // Importar: mostra o que entra e o que fica; nada é apagado nem substituído.
  await openSettingsPage(page, 'backup');
  await expect(block.getByText(/^2 fotos em 1 dia · /)).toBeVisible();
  await page.locator('input[data-backup-import]').setInputFiles(zipPath);
  const dialog = page.getByRole('dialog', { name: 'Importar backup' });
  await expect(dialog.getByText(/^3 fotos · exportado em \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
  await expect(dialog.getByRole('listitem').filter({ hasText: 'Fotos novas, que serão adicionadas' })).toContainText(
    '1',
  );
  await expect(dialog.getByRole('listitem').filter({ hasText: 'Fotos que já estão no aparelho' })).toContainText('2');
  await expect(dialog.getByText('Nenhuma foto do aparelho é apagada ou substituída.')).toBeVisible();
  // Um zip só de fotos não fala de registros.
  await expect(dialog.getByRole('list', { name: 'Registros do arquivo' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Backup importado: 1 foto', { exact: true }).first()).toBeVisible();
  await expect(block.getByText(/^3 fotos em 2 dias · /)).toBeVisible();

  // A que voltou é idêntica à original (mesmos bytes); as do aparelho ficaram como estavam.
  const restored = await storedPhotos(page);
  expect(Object.keys(restored).sort()).toEqual(Object.keys(original).sort());
  expect(restored[`${old}|front`].sha).toBe(original[`${old}|front`].sha);
  expect(restored[`${old}|front`].takenAt).toBe(original[`${old}|front`].takenAt);
  expect(restored[`${today}|front`].sha).toBe(original[`${today}|front`].sha);
  expect(restored[`${today}|side`].sha).toBe(edited[`${today}|side`].sha);
  // A foto que não mudou mantém o carimbo; a que voltou do zip vale mais do que a exclusão dela;
  // tirar de novo ou importar apaga a lápide.
  expect(restored[`${today}|front`].updatedAt).toBe(original[`${today}|front`].updatedAt);
  expect(Date.parse(restored[`${old}|front`].updatedAt)).toBeGreaterThan(Date.parse(tombstones[`${old}|front`]));
  expect(await storedTombstones(page)).toEqual({});

  // Importar o mesmo arquivo de novo: nada a fazer.
  await page.locator('input[data-backup-import]').setInputFiles(zipPath);
  await expect(dialog.getByRole('button', { name: 'Nada a importar' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();

  // Arquivo que não é um backup do app: aviso, sem mexer em nada.
  await page
    .locator('input[data-backup-import]')
    .setInputFiles({ name: 'fotos.zip', mimeType: 'application/zip', buffer: Buffer.from('{"entries":[]}') });
  await expect(page.locator('#import-error')).toContainText('Este arquivo não é um backup do Áureo.');
  await expect(dialog).toBeHidden();
  expect(Object.keys(await storedPhotos(page)).length).toBe(3);

  // E tudo continua lá depois de recarregar.
  await page.reload();
  await expect(slot(page, 'front').getByRole('img')).toBeVisible();
  await expect(slot(page, 'side').getByRole('img')).toBeVisible();
});

test('em um dia passado as fotos são daquele dia; o Histórico ganha "Fotos" ao lado de Lista e Calendário', async ({
  page,
}) => {
  await denyCamera(page);
  await openApp(page);
  const today = await todayIn(page);
  const weekAgo = addDays(today, -7);

  // Vai para uma semana atrás e tira a foto de frente de lá.
  await page.getByRole('button', { name: 'Semana anterior' }).click();
  await expect(page.getByRole('button', { name: `Escolher data, ${longDate(weekAgo, today)}` })).toBeVisible();
  await page.getByRole('button', { name: 'Tirar foto de frente' }).click();
  await expect(capture(page).getByText(longDate(weekAgo, today), { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Abrir a câmera', exact: true }).click();
  await galleryInput(page).setInputFiles(jpegFile(await makeJpeg(page, { label: 'antes' })));
  await page.getByRole('button', { name: 'Usar foto' }).click();
  await page.getByRole('button', { name: 'Agora não' }).click();
  await expect(
    slot(page, 'front').getByRole('img', { name: `Foto de frente de ${longDate(weekAgo, today)}` }),
  ).toBeVisible();
  expect(Object.keys(await storedPhotos(page))).toEqual([`${weekAgo}|front`]);

  // De volta a hoje, o cartão não mostra as de lá: cada dia tem as suas fotos, e as próximas têm data.
  await page.getByRole('button', { name: 'Hoje', exact: true }).click();
  await expect(card(page)).toContainText(`Próximas em ${formatDayMonth(nextPhotoDate(weekAgo, 0))}`);
  await expect(card(page).getByRole('img')).toHaveCount(0);

  // Os três modos do Histórico, sem perder o foco ao trocar.
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  const modes = page.getByRole('group', { name: 'Visualização do histórico' });
  await expect(modes.getByRole('button')).toHaveText(['Lista', 'Calendário', 'Fotos']);
  await modes.getByRole('button', { name: 'Fotos' }).click();
  await expect(modes.getByRole('button', { name: 'Fotos' })).toBeFocused();
  await expect(page.locator(`[data-photo-day="${weekAgo}"]`)).toBeVisible();
  // Hoje ainda não tem foto: a linha do tempo oferece tirar.
  await expect(page.getByRole('button', { name: 'Foto de hoje' })).toBeVisible();
  await modes.getByRole('button', { name: 'Lista' }).click();
  await expect(modes.getByRole('button', { name: 'Lista' })).toBeFocused();
  await expect(page.locator('[data-photos-timeline]')).toHaveCount(0);
});

// ---- App Android (simulado: tests/e2e/native-fake.js mais os plugins de arquivo e compartilhamento) ----

test('app Android: o .zip das fotos é gravado no cache do app e entregue pela folha de compartilhamento', async ({
  page,
}) => {
  await fakeAndroid(page);
  await fakeNativeFiles(page);
  await openApp(page);
  const today = await todayIn(page);
  await seedPhotos(page, [
    { date: addDays(today, -3), pose: 'side' },
    { date: today, pose: 'front' },
  ]);

  await openSettingsPage(page, 'backup');
  const block = await openOtherExports(page);
  await expect(page.locator('[data-photos-settings]').getByText(/^2 fotos em 2 dias · /)).toBeVisible();
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await block.getByRole('button', { name: /Exportar fotos \(\.zip\)/ }).click();
  await expect(page.getByText(/^2 fotos exportadas \(/).first()).toBeVisible();

  // Um arquivo só, na pasta de cache, e a folha de compartilhamento aberta com ele.
  const path = `fotos-exportadas/diet-tracker-fotos-${today}.zip`;
  const native = await nativeFiles(page);
  expect(Object.keys(native.files)).toEqual([path]);
  expect(native.calls.filter((call) => call.startsWith('Filesystem.writeFile'))).toEqual([
    `Filesystem.writeFile CACHE:${path}`,
  ]);
  expect(native.shares).toEqual([
    { title: 'Fotos de progresso', dialogTitle: 'Salvar ou compartilhar', files: [`file:///cache/${path}`] },
  ]);
  expect(downloads).toBe(0);
  const zip = await openZip(bytesSource(new Uint8Array(native.files[path])));
  expect(zip.entries.map((entry) => entry.name)).toEqual([
    `${addDays(today, -3)}_lado.jpg`,
    `${today}_frente.jpg`,
    'manifest.json',
    'LEIA-ME.txt',
  ]);
  const stored = await storedPhotos(page);
  expect((await zip.read(zip.entries[1])).length).toBe(stored[`${today}|front`].bytes);

  // Fechar a folha sem escolher nada não é erro (e não diz que exportou).
  await page.evaluate(() => {
    window.__nativeFiles.cancelShare = true;
  });
  await expect(page.getByText(/^2 fotos exportadas \(/)).toHaveCount(0, { timeout: 10_000 });
  await block.getByRole('button', { name: /Exportar fotos \(\.zip\)/ }).click();
  await expect.poll(async () => (await nativeFiles(page)).shares.length).toBe(2);
  await expect(block.getByText('Só as fotos de progresso, sem os registros')).toBeVisible();
  await expect(page.locator('#photos-error')).toHaveCount(0);
  await expect(page.getByText(/fotos exportadas/)).toHaveCount(0);
  // A exportação anterior foi apagada antes de gravar a nova: continua um arquivo só.
  expect(Object.keys((await nativeFiles(page)).files)).toEqual([path]);
});

test('app Android sem permissão de câmera: sobra a galeria, com o caminho para liberar', async ({ page }) => {
  await fakeAndroid(page);
  await denyCamera(page);
  await openApp(page);
  await page.getByRole('button', { name: 'Tirar foto de frente' }).click();
  await page.getByRole('button', { name: 'Abrir a câmera', exact: true }).click();
  await expect(
    capture(page).getByText('Libere em Ajustes do Android > Apps > Áureo > Permissões > Câmera'),
  ).toBeVisible();
  // A câmera do sistema precisa da mesma permissão: o botão não é oferecido.
  await expect(systemCameraInput(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tentar a câmera de novo' })).toBeVisible();
  await galleryInput(page).setInputFiles(jpegFile(await makeJpeg(page, { label: 'galeria' })));
  await page.getByRole('button', { name: 'Usar foto' }).click();
  await page.getByRole('button', { name: 'Agora não' }).click();
  await expect(slot(page, 'front').getByRole('img')).toBeVisible();
});
