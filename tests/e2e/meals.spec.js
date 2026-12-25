import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devices } from '@playwright/test';
import { openBackupFile } from '../../src/lib/full-backup.js';
import { MEALS_PER_DAY, MEAL_KIND_LABELS, compareMeals, mealTime, suggestMealKind } from '../../src/lib/meals.js';
import { bytesSource, openZip } from '../../src/lib/zip.js';
import { MOCK, openApp, openSettingsPage } from './fixtures.js';
import { storedMeals } from './meals-helpers.js';
import { fakeAndroid } from './native-fake.js';
import {
  addDays,
  assertNoPhotoData,
  test as base,
  denyCamera,
  expect,
  fakeNativeFiles,
  jpegFile,
  liveCameraTracks,
  makeJpeg,
  mock,
  nativeFiles,
  seedPhotos,
  storedPhotos,
  todayIn,
  trackCameraStreams,
} from './photos-helpers.js';

// Diário de refeições por foto: um toque na câmera (a câmera falsa do Chromium), a foto guardada
// com a hora, o tipo e a legenda escolhidos depois, excluir com desfazer, o Histórico, a imagem do
// dia para compartilhar e o backup completo, de ida e volta.
//
// Em todos os testes, a fixture `network` (photos-helpers.js) confere que nenhuma requisição levou
// dados de foto, e a `mealWatch`, daqui, que nenhuma falou do diário: as fotos ficam no aparelho.

// Vídeo da câmera falsa: um quadro com duas faixas, escrito aqui mesmo (Y4M sem compressão).
const CAMERA_FILE = join(tmpdir(), 'diet-tracker-e2e-meals-camera.y4m');
{
  const width = 640;
  const height = 480;
  const ORANGE = [150, 60, 190]; // Y, U, V
  const GREEN = [120, 80, 70];
  const plane = (index, w, h) => {
    const data = Buffer.alloc(w * h);
    data.fill(ORANGE[index], 0, (w * h) / 2);
    data.fill(GREEN[index], (w * h) / 2);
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

// Nada que fale do diário de refeições em endereço ou corpo de requisição ("cheatMeal", o campo
// da refeição livre do registro, é outra coisa e fica de fora da busca).
const MEAL_LEAK = /refeic|refei%C3|diet-meals|meal-photos|drive-meals|mealStore|"(kind|caption|takenAt)"/i;

const test = base.extend({
  mealWatch: [
    async ({ page }, use) => {
      const seen = [];
      page.on('request', (request) => {
        const { protocol } = new URL(request.url());
        if (protocol === 'blob:' || protocol === 'data:') return;
        seen.push(`${request.method()} ${request.url()}\n${request.postData() ?? ''}`);
      });
      await use(seen);
      await assertNoMealData(seen);
    },
    { auto: true },
  ],
});

async function assertNoMealData(seen) {
  expect(seen.length).toBeGreaterThan(0);
  for (const text of seen) {
    const [line, ...body] = text.split('\n');
    // Os arquivos do próprio app (o código da tela das refeições) não são dados.
    if (/^GET [^ ]+\/assets\//.test(line)) continue;
    expect(`${line}\n${body.join('\n')}`, line).not.toMatch(MEAL_LEAK);
  }
  expect(await (await fetch(`${MOCK}/__db`)).text()).not.toMatch(MEAL_LEAK);
  expect((await mock.log()).join('\n')).not.toMatch(MEAL_LEAK);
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
const row = (page) => page.locator('[data-meals-row]');
const cameraButton = (page) => row(page).locator('[data-meal-camera]');
const thumbs = (page) => row(page).locator('[data-meal-thumb]');
const hint = (page) => row(page).locator('[data-meals-hint]');
const capture = (page) => page.getByRole('dialog', { name: 'Foto da refeição' });
const viewer = (page) => page.getByRole('dialog', { name: /^Refeição de / });
const kindButton = (page, kind) =>
  page.getByRole('group', { name: 'Tipo da refeição' }).getByRole('button', { name: MEAL_KIND_LABELS[kind] });
const caption = (page) => page.getByRole('textbox', { name: 'Legenda (opcional)' });
const undo = (page) => page.locator('[data-meal-undo]');
const dateInput = (page) => page.locator('input[type="date"]');
const tab = (page, name) => page.getByRole('navigation').getByRole('button', { name, exact: true });
const toast = (page, text) => page.getByRole('status').filter({ hasText: text });
const importInput = (page) => page.locator('input[data-backup-import]');
const importDialog = (page) => page.getByRole('dialog', { name: 'Importar backup' });
const mealPlan = (dialog) => dialog.getByRole('list', { name: 'Fotos de refeições do arquivo' }).getByRole('listitem');
const zipFile = (bytes, name = 'backup.zip') => ({ name, mimeType: 'application/zip', buffer: Buffer.from(bytes) });
const formatBR = (iso) => iso.split('-').reverse().join('/');

// Largura e altura de um JPEG, lidas do cabeçalho (marcador SOF).
function jpegSize(bytes) {
  let offset = 2;
  while (offset < bytes.length) {
    const marker = bytes[offset + 1];
    const size = bytes.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) };
    }
    offset += 2 + size;
  }
  return null;
}

// Os ids na ordem em que o app mostra as refeições (hora; no mesmo segundo, a ordem em que entraram).
const shownOrder = async (page) =>
  Object.values(await storedMeals(page))
    .sort(compareMeals)
    .map((meal) => meal.id);

// O que precisa ser igual depois de um backup e de uma restauração.
const portable = (meals) =>
  Object.fromEntries(
    Object.entries(meals).map(([id, { date, kind, caption, takenAt, width, height, bytes, sha }]) => [
      id,
      { date, kind, caption, takenAt, width, height, bytes, sha },
    ]),
  );

const noSideScroll = (page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <= document.documentElement.clientWidth &&
      document.body.scrollWidth <= window.innerWidth,
  );

// Um toque na câmera e outro no botão de fotografar.
async function shoot(page) {
  const before = await thumbs(page).count();
  await cameraButton(page).click();
  await expect(capture(page)).toBeVisible();
  await expect(page.locator('[data-camera="ready"]')).toBeVisible();
  await page.getByRole('button', { name: 'Fotografar', exact: true }).click();
  await expect(capture(page)).toBeHidden();
  await expect(thumbs(page)).toHaveCount(before + 1);
}

// Uma foto pronta, pelo seletor de arquivos da tela da câmera.
async function pick(page, options) {
  const before = await thumbs(page).count();
  await cameraButton(page).click();
  await expect(capture(page)).toBeVisible();
  await capture(page)
    .locator('input[data-meal-input="gallery"]')
    .first()
    .setInputFiles(jpegFile(await makeJpeg(page, options), 'prato.jpg'));
  await expect(capture(page)).toBeHidden();
  await expect(thumbs(page)).toHaveCount(before + 1);
}

// Fechar uma tela cheia desfaz a entrada dela no histórico do navegador logo em seguida
// (components/back-stack.js). Recarregar no meio disso aborta a navegação: espera assentar.
async function reload(page) {
  await page.waitForFunction(() => (window.history.state?.backDepth ?? 0) === 0);
  await page.reload();
}

async function chooseDay(page, iso) {
  await dateInput(page).fill(iso);
  await expect(dateInput(page)).toHaveValue(iso);
  await expect(row(page)).toBeVisible();
}

test('um toque na câmera: a foto fica guardada com a hora, sem formulário, e continua depois de recarregar', async ({
  page,
}) => {
  await trackCameraStreams(page);
  await openApp(page);
  const today = await todayIn(page);

  // A linha das refeições, vazia: uma ação só, e nada guardado ainda.
  await expect(row(page).getByRole('heading', { name: 'Refeições' })).toBeVisible();
  await expect(cameraButton(page)).toHaveText(/Fotografar refeição.*Um toque, sem digitar/);
  await expect(thumbs(page)).toHaveCount(0);
  expect(await storedMeals(page)).toEqual({});
  await expect(formStatus(page)).toHaveText('Novo registro');

  // Câmera traseira, e o foco já no botão de fotografar.
  await cameraButton(page).click();
  await expect(capture(page)).toBeVisible();
  await expect(page.locator('[data-camera="ready"]')).toBeVisible();
  await expect(capture(page).getByLabel('Prévia da câmera traseira')).toBeVisible();
  await expect(capture(page)).toContainText('A foto fica neste aparelho. O backup leva junto.');
  const shutter = page.getByRole('button', { name: 'Fotografar', exact: true });
  await expect(shutter).toBeFocused();
  await shutter.click();

  // Fotografou: a tela fecha sozinha, a miniatura aparece e a câmera desliga.
  await expect(capture(page)).toBeHidden();
  await expect(thumbs(page)).toHaveCount(1);
  await expect(hint(page)).toHaveText('1 refeição');
  await expect.poll(() => liveCameraTracks(page)).toBe(0);

  const stored = await storedMeals(page);
  const [id] = Object.keys(stored);
  expect(id).toMatch(new RegExp(`^${today}_\\d{6}_[a-z0-9]{4}$`));
  const time = mealTime(id);
  const kind = suggestMealKind(time);
  // O que a prévia mostrava: o quadro 3:4 no meio do vídeo de 640 × 480.
  expect(stored[id]).toMatchObject({ id, date: today, kind, caption: '', width: 360, height: 480 });
  expect(stored[id].bytes).toBeGreaterThan(500);
  expect(stored[id].thumbStored).toBeGreaterThan(200);
  expect(Date.parse(stored[id].takenAt)).toBeGreaterThan(Date.now() - 60_000);

  // A miniatura diz o tipo sugerido pela hora e a hora; o registro do dia não mudou.
  const name = `${MEAL_KIND_LABELS[kind]} às ${time}. Toque para ampliar`;
  await expect(thumbs(page).first()).toHaveAccessibleName(name);
  await expect(thumbs(page).first()).toContainText(time);
  await expect(formStatus(page)).toHaveText('Novo registro');
  expect(await mock.entries()).not.toHaveProperty(today);

  // A linha é baixa (o Registrar continua cabendo) e os alvos de toque têm 44 px ou mais.
  expect((await row(page).boundingBox()).height).toBeLessThanOrEqual(92);
  for (const target of [cameraButton(page), thumbs(page).first()]) {
    const box = await target.boundingBox();
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }

  // Segunda foto: entra depois da primeira, em ordem de hora.
  await shoot(page);
  await expect(hint(page)).toHaveText('2 refeições');
  const ids = await shownOrder(page);
  expect(ids).toHaveLength(2);
  await expect(thumbs(page).nth(0)).toHaveAttribute('data-meal-thumb', ids[0]);
  await expect(thumbs(page).nth(1)).toHaveAttribute('data-meal-thumb', ids[1]);

  // Recarregou: as duas continuam lá, iguais.
  const before = await storedMeals(page);
  await reload(page);
  await expect(thumbs(page)).toHaveCount(2);
  await expect(thumbs(page).first()).toHaveAccessibleName(name);
  await expect(thumbs(page).first().locator('img')).toHaveJSProperty('complete', true);
  expect(await storedMeals(page)).toEqual(before);
});

test('toque na miniatura: tipo, legenda, excluir e desfazer', async ({ page }) => {
  await openApp(page);
  await shoot(page);
  const [id] = Object.keys(await storedMeals(page));
  const time = mealTime(id);
  const suggested = suggestMealKind(time);
  const other = suggested === 'dinner' ? 'lunch' : 'dinner';

  // O visualizador: a foto inteira, a hora e o tipo sugerido já marcado.
  await thumbs(page).first().click();
  const dialog = page.getByRole('dialog', { name: 'Refeição de Hoje' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-meal-when]')).toContainText(`às ${time}`);
  await expect(dialog.locator('[data-meal-full]')).toHaveJSProperty('naturalWidth', 360);
  await expect(dialog.getByRole('button', { name: 'Fechar' })).toBeFocused();
  await expect(kindButton(page, suggested)).toHaveAttribute('aria-pressed', 'true');

  // Trocar o tipo é um toque; a legenda é opcional e grava sozinha.
  await kindButton(page, other).click();
  await expect(kindButton(page, other)).toHaveAttribute('aria-pressed', 'true');
  await expect(kindButton(page, suggested)).toHaveAttribute('aria-pressed', 'false');
  await caption(page).fill('  Arroz,   feijão e frango ');
  await caption(page).press('Enter');
  await expect
    .poll(async () => (await storedMeals(page))[id])
    .toMatchObject({ kind: other, caption: 'Arroz, feijão e frango' });

  // Esc fecha e devolve o foco à miniatura, que já mostra o tipo e a legenda novos.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  const name = `${MEAL_KIND_LABELS[other]} às ${time}: Arroz, feijão e frango. Toque para ampliar`;
  await expect(thumbs(page).first()).toBeFocused();
  await expect(thumbs(page).first()).toHaveAccessibleName(name);

  // Continuam depois de recarregar.
  await reload(page);
  await expect(thumbs(page).first()).toHaveAccessibleName(name);
  await thumbs(page).first().click();
  await expect(kindButton(page, other)).toHaveAttribute('aria-pressed', 'true');
  await expect(caption(page)).toHaveValue('Arroz, feijão e frango');
  const before = (await storedMeals(page))[id];

  // Excluir não pergunta: apaga, fecha e oferece desfazer.
  await dialog.getByRole('button', { name: 'Excluir' }).click();
  await expect(dialog).toBeHidden();
  await expect(thumbs(page)).toHaveCount(0);
  await expect(undo(page)).toContainText('Foto excluída');
  expect(await storedMeals(page)).toEqual({});
  await expect(cameraButton(page)).toHaveText(/Fotografar refeição/);

  // Desfazer traz a mesma foto, com o tipo e a legenda.
  await undo(page).getByRole('button', { name: 'Desfazer' }).click();
  await expect(thumbs(page)).toHaveCount(1);
  await expect(undo(page)).toHaveCount(0);
  await expect(thumbs(page).first()).toHaveAccessibleName(name);
  const after = (await storedMeals(page))[id];
  expect(after).toMatchObject({ kind: other, caption: 'Arroz, feijão e frango', sha: before.sha });

  // Sem desfazer, a exclusão vale: fechar o aviso não traz a foto de volta.
  await thumbs(page).first().click();
  await dialog.getByRole('button', { name: 'Excluir' }).click();
  await undo(page).getByRole('button', { name: 'Fechar aviso' }).click();
  await expect(undo(page)).toHaveCount(0);
  await reload(page);
  await expect(cameraButton(page)).toHaveText(/Fotografar refeição/);
  await expect(thumbs(page)).toHaveCount(0);
  expect(await storedMeals(page)).toEqual({});
});

test('sem câmera, a foto vem da galeria: reduzida, em dia que já passou e até o limite do dia', async ({ page }) => {
  await denyCamera(page);
  await openApp(page);
  const today = await todayIn(page);
  const yesterday = addDays(today, -1);
  await chooseDay(page, yesterday);

  // A câmera foi negada: a tela explica e oferece os outros caminhos.
  await cameraButton(page).click();
  await expect(page.locator('[data-meal-capture="options"]')).toBeVisible();
  await expect(capture(page).getByRole('status')).toContainText('O app está sem permissão para usar a câmera.');
  await expect(capture(page).getByText('Escolher da galeria')).toBeVisible();
  await expect(capture(page).getByRole('button', { name: 'Tentar a câmera de novo' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(capture(page)).toBeHidden();
  await expect(cameraButton(page)).toBeFocused();

  // Foto grande da galeria: guardada com o lado maior em 1280 px, no dia escolhido.
  await pick(page, { width: 2400, height: 1800, color: '#7a4b2a', label: 'almoço' });
  const stored = await storedMeals(page);
  const [id] = Object.keys(stored);
  expect(id.startsWith(`${yesterday}_`)).toBe(true);
  expect(stored[id]).toMatchObject({ date: yesterday, width: 1280, height: 960 });
  expect(stored[id].bytes).toBeLessThan(400 * 1024);

  // Hoje continua vazio: cada dia tem as suas.
  await chooseDay(page, today);
  await expect(thumbs(page)).toHaveCount(0);
  await chooseDay(page, yesterday);
  await expect(thumbs(page)).toHaveCount(1);

  // Até o limite do dia; depois, a câmera fica desligada e a linha diz por quê.
  for (let i = 1; i < MEALS_PER_DAY; i++) await pick(page, { width: 400, height: 300, label: `prato ${i}` });
  await expect(thumbs(page)).toHaveCount(MEALS_PER_DAY);
  await expect(cameraButton(page)).toBeDisabled();
  await expect(hint(page)).toHaveText(`Limite de ${MEALS_PER_DAY} por dia`);
  expect(Object.keys(await storedMeals(page))).toHaveLength(MEALS_PER_DAY);
  // A fila rola dentro da linha, sem empurrar a página para o lado.
  expect(await noSideScroll(page)).toBe(true);
  expect((await row(page).boundingBox()).height).toBeLessThanOrEqual(92);
});

test('Histórico: a contagem no cartão do dia, Fotos > Refeições em ordem e o visualizador entre as refeições', async ({
  page,
}) => {
  await denyCamera(page);
  await openApp(page);
  const today = await todayIn(page);
  const [yesterday, before] = [addDays(today, -1), addDays(today, -2)];
  await chooseDay(page, before);
  await pick(page, { color: '#31572c', label: 'salada' });
  await chooseDay(page, yesterday);
  await pick(page, { color: '#7a4b2a', label: 'almoço' });
  await pick(page, { color: '#3d405b', label: 'jantar' });
  const ids = await shownOrder(page);
  expect(ids.map((id) => id.slice(0, 10))).toEqual([before, yesterday, yesterday]);

  // Lista: o cartão do dia mostra quantas refeições têm foto.
  await tab(page, 'Histórico').click();
  await expect(page.getByRole('button', { name: /^Editar registro de Ontem .*2 fotos de refeições$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Editar registro de .*1 foto de refeição$/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Editar registro de Ontem / })).toContainText('2 refeições');

  // Fotos: sem fotos de progresso, abre direto em Refeições; os dias, do mais recente ao mais antigo.
  await page.getByRole('button', { name: 'Fotos', exact: true }).click();
  const kinds = page.getByRole('group', { name: 'Quais fotos' });
  await expect(kinds.getByRole('button', { name: 'Refeições' })).toHaveAttribute('aria-pressed', 'true');
  const timeline = page.locator('[data-meals-timeline]');
  await expect(timeline).toContainText(/^3 fotos em 2 dias\s*\d+(,\d)? (kB|MB) neste aparelho/);
  const days = timeline.locator('[data-meal-day]');
  await expect(days).toHaveCount(2);
  await expect(days.nth(0)).toHaveAttribute('data-meal-day', yesterday);
  await expect(days.nth(1)).toHaveAttribute('data-meal-day', before);
  await expect(days.nth(0)).toContainText('Ontem');
  await expect(days.nth(0)).toContainText('2 refeições');
  await expect(days.nth(0).locator('[data-meal-thumb]')).toHaveCount(2);
  await expect(days.nth(1).locator('[data-meal-thumb]')).toHaveCount(1);
  expect(await noSideScroll(page)).toBe(true);

  // "Corpo" continua lá, com a linha do tempo das fotos de progresso; a escolha é lembrada.
  await kinds.getByRole('button', { name: 'Corpo' }).click();
  await expect(page.locator('[data-history-photos="body"]')).toBeVisible();
  await expect(timeline).toHaveCount(0);
  await reload(page);
  await tab(page, 'Histórico').click();
  await page.getByRole('button', { name: 'Fotos', exact: true }).click();
  await expect(kinds.getByRole('button', { name: 'Corpo' })).toHaveAttribute('aria-pressed', 'true');
  await kinds.getByRole('button', { name: 'Refeições' }).click();
  await expect(days).toHaveCount(2);

  // O visualizador passa por todas as refeições, na ordem do tempo, com botões e com as setas.
  const last = days.nth(0).locator('[data-meal-thumb]').nth(1);
  await expect(last).toHaveAttribute('data-meal-thumb', ids[2]);
  await last.click();
  await expect(viewer(page)).toHaveAccessibleName('Refeição de Ontem');
  await expect(viewer(page).locator('[data-meal-when]')).toContainText(`às ${mealTime(ids[2])}`);
  await expect(viewer(page).getByRole('button', { name: 'Refeição seguinte' })).toBeDisabled();
  await viewer(page).getByRole('button', { name: 'Refeição anterior' }).click();
  await expect(viewer(page).locator('[data-meal-when]')).toContainText(`às ${mealTime(ids[1])}`);
  await page.keyboard.press('ArrowLeft');
  await expect(viewer(page)).not.toHaveAccessibleName('Refeição de Ontem');
  await expect(viewer(page).getByRole('button', { name: 'Refeição anterior' })).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(viewer(page)).toHaveAccessibleName('Refeição de Ontem');
  expect(await noSideScroll(page)).toBe(true);

  // O tipo trocado aqui aparece na grade ao fechar.
  await kindButton(page, 'breakfast').click();
  await page.keyboard.press('Escape');
  await expect(viewer(page)).toBeHidden();
  await expect(days.nth(0).locator('[data-meal-thumb]').nth(0)).toHaveAccessibleName(/^Café às /);

  // Excluir a única refeição de um dia fecha o visualizador, em vez de pular para a foto de outro
  // dia; o dia some da lista e o "Desfazer" o traz de volta.
  await days.nth(1).locator('[data-meal-thumb]').click();
  await expect(viewer(page).locator('[data-meal-when]')).toContainText(`às ${mealTime(ids[0])}`);
  await viewer(page).getByRole('button', { name: 'Excluir' }).click();
  await expect(viewer(page)).toBeHidden();
  await expect(days).toHaveCount(1);
  expect(Object.keys(await storedMeals(page)).sort()).toEqual([ids[1], ids[2]].sort());
  await undo(page).getByRole('button', { name: 'Desfazer' }).click();
  await expect(days).toHaveCount(2);
  await expect(undo(page)).toHaveCount(0);
});

test('"Compartilhar o dia" monta uma imagem só com as refeições daquele dia', async ({ page }) => {
  // Navegador sem compartilhamento de arquivos (como no computador): a imagem é baixada.
  await page.addInitScript(() => {
    delete Navigator.prototype.share;
    delete Navigator.prototype.canShare;
  });
  await denyCamera(page);
  await openApp(page);
  const today = await todayIn(page);
  await pick(page, { color: '#7a4b2a', label: 'almoço' });
  await pick(page, { color: '#3d405b', label: 'lanche' });
  await pick(page, { color: '#31572c', label: 'jantar' });

  await thumbs(page).first().click();
  const share = viewer(page).getByRole('button', { name: 'Compartilhar o dia (3)' });
  const [download] = await Promise.all([page.waitForEvent('download'), share.click()]);
  expect(download.suggestedFilename()).toBe(`refeicoes-${today}.jpg`);
  const image = readFileSync(await download.path());
  expect([...image.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  const size = jpegSize(image);
  expect(size.width).toBe(1080);
  expect(size.height).toBeGreaterThan(900);
  expect(image.length).toBeGreaterThan(20_000);
  await expect(viewer(page).getByRole('status').filter({ hasText: 'Imagem do dia baixada.' })).toBeVisible();
});

test.describe('no app Android', () => {
  test('"Compartilhar" de um dia, no Histórico, abre o compartilhamento do sistema com a imagem', async ({ page }) => {
    await fakeAndroid(page, { health: 'unavailable' });
    await fakeNativeFiles(page);
    await denyCamera(page);
    await openApp(page);
    const today = await todayIn(page);
    await pick(page, { color: '#7a4b2a', label: 'almoço' });
    await pick(page, { color: '#3d405b', label: 'jantar' });

    await tab(page, 'Histórico').click();
    await page.getByRole('button', { name: 'Fotos', exact: true }).click();
    let downloads = 0;
    page.on('download', () => (downloads += 1));
    await page.getByRole('button', { name: /^Compartilhar o dia: / }).click();

    const path = `refeicoes-${today}.jpg`;
    await expect.poll(async () => (await nativeFiles(page)).shares.length).toBe(1);
    const native = await nativeFiles(page);
    expect(native.shares).toEqual([
      {
        title: `Refeições de ${formatBR(today)}`,
        dialogTitle: 'Compartilhar refeições',
        files: [`file:///cache/${path}`],
      },
    ]);
    expect(Object.keys(native.files)).toEqual([path]);
    expect(jpegSize(native.files[path]).width).toBe(1080);
    expect(downloads).toBe(0);
  });
});

// Outro aparelho: um contexto novo do navegador, sem nada guardado, com as mesmas travas.
async function cleanDevice(browser, baseURL) {
  const context = await browser.newContext({
    ...devices['iPhone 13'],
    baseURL,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const outside = [];
  await page.route(/firebaseio\.com|firebasedatabase\.app|^https?:\/\/([^/]*\.)?github\.com\//, (route) => {
    outside.push(route.request().url());
    return route.abort();
  });
  const requests = [];
  const seen = [];
  page.on('request', (request) => {
    requests.push({ url: request.url(), method: request.method(), body: request.postDataBuffer() });
    const { protocol } = new URL(request.url());
    if (protocol !== 'blob:' && protocol !== 'data:') {
      seen.push(`${request.method()} ${request.url()}\n${request.postData() ?? ''}`);
    }
  });
  return {
    page,
    async close() {
      expect(outside, 'o app tentou acessar um serviço de verdade').toEqual([]);
      assertNoPhotoData(requests, new URL(baseURL).origin);
      await assertNoMealData(seen);
      await context.close();
    },
  };
}

test('backup completo: as refeições vão no .zip e voltam em outro aparelho, sem duplicar', async ({
  page,
  browser,
  baseURL,
}) => {
  await denyCamera(page);
  await openApp(page);
  const today = await todayIn(page);
  const yesterday = addDays(today, -1);
  await chooseDay(page, yesterday);
  await pick(page, { color: '#31572c', label: 'salada' });
  await chooseDay(page, today);
  await pick(page, { color: '#7a4b2a', label: 'almoço' });
  await pick(page, { color: '#3d405b', label: 'jantar' });
  // `ids`: na ordem dos nomes de arquivo, que é a do .zip; `shown`: na ordem da tela.
  const ids = Object.keys(await storedMeals(page)).sort();
  const shown = await shownOrder(page);
  // Uma com tipo e legenda escolhidos.
  await thumbs(page).nth(1).click();
  await kindButton(page, 'dinner').click();
  await caption(page).fill('Sopa de legumes');
  await caption(page).press('Enter');
  await page.keyboard.press('Escape');
  await expect(viewer(page)).toBeHidden();
  await expect.poll(async () => (await storedMeals(page))[shown[2]].caption).toBe('Sopa de legumes');
  const original = await storedMeals(page);

  // Exporta: o aviso conta as refeições, e o arquivo as leva numa pasta só delas.
  await openSettingsPage(page, 'backup');
  const entries = await mock.entries();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-backup-card]').getByRole('button', { name: 'Fazer backup completo (.zip)' }).click(),
  ]);
  await expect(toast(page, 'Backup completo exportado')).toHaveText(
    new RegExp(
      `^Backup completo exportado: ${Object.keys(entries).length} registros, 0 fotos e 3 refeições \\(\\d+(,\\d)? (kB|MB)\\)$`,
    ),
  );
  const bytes = readFileSync(await download.path());
  const zip = await openZip(bytesSource(new Uint8Array(bytes)));
  const names = zip.entries.map((entry) => entry.name);
  expect(names.filter((name) => name.startsWith('refeicoes/'))).toEqual([
    ...ids.map((id) => `refeicoes/${id}.jpg`),
    'refeicoes/manifest.json',
  ]);
  expect(names[0]).toBe('backup.json');
  expect(names.at(-1)).toBe('LEIA-ME.txt');
  // O backup em JSON, que também vai para quem só quer os registros, não fala das refeições.
  expect(Buffer.from(await zip.read(zip.entries[0])).toString('utf8')).not.toMatch(/refeicoes|meal-photos|caption/);
  // Lido como o app lê ao importar, com a conferência completa.
  const opened = await openBackupFile(bytesSource(new Uint8Array(bytes)));
  expect(opened.kind).toBe('full');
  expect(opened.meals.meals.map((meal) => meal.id)).toEqual(ids);
  expect(opened.meals.meals.find((meal) => meal.id === shown[2])).toMatchObject({
    date: today,
    kind: 'dinner',
    caption: 'Sopa de legumes',
  });

  // Importar no mesmo aparelho: tudo já está aqui, nada entra duas vezes.
  await importInput(page).setInputFiles(zipFile(bytes));
  await expect(importDialog(page)).toContainText('3 refeições');
  await expect(mealPlan(importDialog(page))).toHaveText([/novas.*0$/, /já estão no aparelho.*3$/]);
  await expect(importDialog(page).getByRole('button', { name: 'Nada a importar' })).toBeDisabled();
  await importDialog(page).getByRole('button', { name: 'Cancelar' }).click();
  expect(await storedMeals(page)).toEqual(original);

  // Outro aparelho, vazio: o mesmo arquivo traz as três, iguais.
  const other = await cleanDevice(browser, baseURL);
  await openApp(other.page);
  expect(await storedMeals(other.page)).toEqual({});
  await openSettingsPage(other.page, 'backup');
  await importInput(other.page).setInputFiles(zipFile(bytes));
  await expect(mealPlan(importDialog(other.page))).toHaveText([/novas.*3$/, /já estão no aparelho.*0$/]);
  await importDialog(other.page).getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(importDialog(other.page)).toBeHidden();
  await expect(toast(other.page, 'Backup importado')).toHaveText('Backup importado: 3 refeições');
  expect(portable(await storedMeals(other.page))).toEqual(portable(original));
  const usage = other.page.locator('[data-photos-settings] #photos-usage');
  await expect(usage).toHaveText(/^Nenhuma de progresso · 3 de refeições · /);

  // Lá, elas aparecem no Registrar, com o tipo e a legenda.
  await tab(other.page, 'Registrar').click();
  await expect(thumbs(other.page)).toHaveCount(2);
  await expect(thumbs(other.page).nth(1)).toHaveAccessibleName(
    `Jantar às ${mealTime(shown[2])}: Sopa de legumes. Toque para ampliar`,
  );

  // Excluiu uma e importou de novo: só ela volta; as outras duas ficam como estão.
  await thumbs(other.page).nth(0).click();
  await viewer(other.page).getByRole('button', { name: 'Excluir' }).click();
  // Havia outra refeição no dia: o visualizador passa para ela, com o desfazer ali mesmo.
  await expect(viewer(other.page).getByRole('textbox', { name: 'Legenda (opcional)' })).toHaveValue('Sopa de legumes');
  await expect(undo(other.page)).toContainText('Foto excluída');
  await other.page.keyboard.press('Escape');
  await expect(viewer(other.page)).toBeHidden();
  await expect(thumbs(other.page)).toHaveCount(1);
  await undo(other.page).getByRole('button', { name: 'Fechar aviso' }).click();
  await openSettingsPage(other.page, 'backup');
  await importInput(other.page).setInputFiles(zipFile(bytes));
  await expect(mealPlan(importDialog(other.page))).toHaveText([/novas.*1$/, /já estão no aparelho.*2$/]);
  await importDialog(other.page).getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(toast(other.page, 'Backup importado')).toHaveText('Backup importado: 1 refeição');
  expect(portable(await storedMeals(other.page))).toEqual(portable(original));
  await other.close();
});

test('Ajustes > Backup e fotos: quantas fotos são de cada tipo, e apagar só as de refeições', async ({ page }) => {
  await denyCamera(page);
  await openApp(page);
  const today = await todayIn(page);
  await seedPhotos(page, [{ date: today, pose: 'front', color: '#305070' }]);
  const body = await storedPhotos(page);
  await pick(page, { color: '#7a4b2a', label: 'almoço' });
  await pick(page, { color: '#3d405b', label: 'jantar' });

  const block = (await openSettingsPage(page, 'backup')).locator('[data-photos-settings]');
  await expect(block.locator('#photos-usage')).toHaveText(/^1 de progresso · 2 de refeições · \d+(,\d)? (kB|MB)$/);
  const clear = block.getByRole('button', { name: /^Apagar fotos de refeições/ });
  await expect(clear).toContainText(/2 fotos em 1 dia · /);

  // Cancelar não apaga nada.
  await clear.click();
  const dialog = page.getByRole('dialog', { name: 'Apagar as fotos de refeições?' });
  await expect(dialog).toContainText(
    'As 2 fotos do diário de refeições serão apagadas deste aparelho. As fotos de progresso continuam. Não dá para desfazer.',
  );
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toBeHidden();
  expect(Object.keys(await storedMeals(page))).toHaveLength(2);

  // Apagar: só as refeições; a foto de progresso continua igual.
  await clear.click();
  await dialog.getByRole('button', { name: 'Apagar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(clear).toHaveCount(0);
  await expect(block.locator('#photos-usage')).toHaveText(/^1 foto em 1 dia · /);
  expect(await storedMeals(page)).toEqual({});
  expect(await storedPhotos(page)).toEqual(body);
  await tab(page, 'Registrar').click();
  await expect(thumbs(page)).toHaveCount(0);
  await expect(cameraButton(page)).toHaveText(/Fotografar refeição/);
});

test.describe('em 320 px de largura', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('nenhuma tela das refeições rola para o lado', async ({ page }) => {
    await denyCamera(page);
    await openApp(page);
    const today = await todayIn(page);
    const yesterday = addDays(today, -1);
    await chooseDay(page, yesterday);
    for (let i = 0; i < 4; i++) await pick(page, { width: 400, height: 300, label: `prato ${i}` });
    await chooseDay(page, today);
    await expect(cameraButton(page)).toBeVisible();
    expect(await noSideScroll(page)).toBe(true); // linha vazia

    // A tela da câmera (sem câmera) e a linha com miniaturas.
    await cameraButton(page).click();
    await expect(page.locator('[data-meal-capture="options"]')).toBeVisible();
    expect(await noSideScroll(page)).toBe(true);
    await page.keyboard.press('Escape');
    for (let i = 0; i < MEALS_PER_DAY; i++) await pick(page, { width: 400, height: 300, label: `prato ${i}` });
    expect(await noSideScroll(page)).toBe(true);
    expect((await row(page).boundingBox()).height).toBeLessThanOrEqual(92);

    // O visualizador, com o tipo, a legenda e os dois botões.
    await thumbs(page).last().click();
    await expect(viewer(page)).toBeVisible();
    await caption(page).fill('Uma legenda comprida, para ver se o campo cabe na tela estreita sem cortar');
    for (const control of [
      kindButton(page, 'breakfast'),
      kindButton(page, 'dinner'),
      caption(page),
      viewer(page).getByRole('button', { name: 'Excluir' }),
      viewer(page).getByRole('button', { name: /^Compartilhar o dia/ }),
    ]) {
      const box = await control.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
    }
    expect(await noSideScroll(page)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(viewer(page)).toBeHidden();

    // Histórico: a lista com a contagem e a grade de Fotos > Refeições.
    await tab(page, 'Histórico').click();
    await expect(page.getByRole('button', { name: /4 fotos de refeições$/ })).toBeVisible();
    expect(await noSideScroll(page)).toBe(true);
    await page.getByRole('button', { name: 'Fotos', exact: true }).click();
    await expect(page.locator('[data-meal-day]')).toHaveCount(2);
    expect(await noSideScroll(page)).toBe(true);

    // Ajustes > Backup e fotos, com a linha de apagar.
    const block = (await openSettingsPage(page, 'backup')).locator('[data-photos-settings]');
    await expect(block.getByRole('button', { name: /^Apagar fotos de refeições/ })).toBeVisible();
    expect(await noSideScroll(page)).toBe(true);
  });
});
