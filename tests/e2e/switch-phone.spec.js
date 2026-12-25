import { openBackupFile } from '../../src/lib/full-backup.js';
import { bytesSource } from '../../src/lib/zip.js';
import { readFileSync } from 'node:fs';
import { MOCK, openApp, openSettingsPage, reloadSettled } from './fixtures.js';
import { pickMeal } from './meals-helpers.js';
import { fakeAndroid } from './native-fake.js';
import { expect, fakeNativeFiles, mock, nativeFiles, seedPhotos, test, todayIn } from './photos-helpers.js';

// "Os dados não somem" no build de sempre (login desligado, sem o backup no Drive): o painel
// "Seus dados" de Ajustes → Backup e fotos, a linha do menu e a folha "Trocar de celular".
// A fixture `network` (photos-helpers.js) confere, em todo teste, que nenhuma foto saiu pela rede.

const ENTRIES = `${MOCK}/users/teste/entries.json`;
const panel = (page) => page.locator('[data-safety]');
const row = (page, id) => panel(page).locator(`[data-safety-row="${id}"]`);
const place = (page, id) => row(page, id).locator('[data-safety-place]');
const detail = (page, id) => row(page, id).locator('[data-safety-detail]');
const menuRow = (page) => page.locator('[data-settings-row="backup"]');
const sheet = (page) => page.getByRole('dialog', { name: 'Trocar de celular' });
const prepare = (page) => sheet(page).locator('[data-prepare-switch]');
const item = (page, id) => sheet(page).locator(`[data-prep-item="${id}"]`);
const verdict = (page) => sheet(page).locator('[data-prep-verdict]');
const toast = (page, text) => page.getByRole('status').filter({ hasText: text });
const sideways = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const openPanel = async (page) => {
  await openSettingsPage(page, 'backup');
  await expect(panel(page)).toBeVisible();
};
const openSheet = async (page) => {
  await panel(page).locator('[data-switch-phone]').click();
  await expect(sheet(page)).toBeVisible();
};
// Um registro salvo sem conexão: fica na fila do aparelho.
async function saveOffline(page) {
  await mock.offline(true);
  await page.getByRole('button', { name: 'Escapei', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('button', { name: /^Envio pendente/ })).toBeVisible();
}
// Da página de volta para o menu de Ajustes.
const backToMenu = async (page) => {
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(menuRow(page)).toBeVisible();
};
const backupMenu = async (page) => {
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await expect(menuRow(page)).toBeVisible();
};

test('tudo guardado: duas linhas calmas, sem botão, e a porta para a troca de celular', async ({ page }) => {
  await openApp(page);
  await openPanel(page);
  await expect(page.getByRole('heading', { level: 3, name: 'Seus dados' })).toBeVisible();

  await expect(row(page, 'cloud')).toContainText('Registros, passos, batimentos e metas');
  // Com o login desligado, a tela diz a verdade: na nuvem, mas sem conta.
  await expect(place(page, 'cloud')).toHaveText('Na nuvem, sem login');
  await expect(detail(page, 'cloud')).toHaveText('Tudo enviado · a proteção com login está desligada');
  await expect(row(page, 'cloud')).toHaveAttribute('data-tone', 'calm');

  // Sem fotos nem registro privado: nada alarma e nada é pedido.
  await expect(row(page, 'device')).toContainText('Fotos e registro privado');
  await expect(place(page, 'device')).toHaveText('Nada para guardar ainda');
  await expect(row(page, 'device')).toHaveAttribute('data-tone', 'calm');
  await expect(panel(page).getByRole('button')).toHaveText([/^Trocar de celular/]);

  // O painel vem antes do resto da página, que continua como era.
  const order = await page.evaluate(() => {
    const top = (selector) => document.querySelector(selector).getBoundingClientRect().top;
    return top('[data-safety]') < top('[data-backup-card]');
  });
  expect(order).toBe(true);
  await expect(page.locator('[data-backup-card]')).toBeVisible();
});

test('alterações na fila: o painel e o menu dizem quantas esperam, e "Enviar agora" resolve', async ({ page }) => {
  await openApp(page);
  await saveOffline(page);
  await backupMenu(page);
  await expect(menuRow(page)).toHaveAccessibleDescription('1 alteração esperando internet');
  await expect(menuRow(page)).toHaveAttribute('data-tone', 'warn');

  await menuRow(page).click();
  await expect(place(page, 'cloud')).toHaveText('Na nuvem, sem login');
  await expect(detail(page, 'cloud')).toHaveText('1 alteração esperando internet');
  await expect(row(page, 'cloud')).toHaveAttribute('data-tone', 'warn');

  // Ainda sem conexão, o botão tenta e a linha continua avisando.
  const send = row(page, 'cloud').getByRole('button', { name: 'Enviar agora' });
  // (Espera a tentativa acabar: se a conexão voltasse no meio dela, ela mesma enviaria.)
  const failed = page.waitForEvent('requestfailed', (request) => request.method() === 'PUT');
  await send.click();
  await failed;
  await expect(detail(page, 'cloud')).toHaveText('1 alteração esperando internet');

  await mock.offline(false);
  await send.click();
  await expect(detail(page, 'cloud')).toHaveText('Tudo enviado · a proteção com login está desligada');
  await expect(row(page, 'cloud')).toHaveAttribute('data-tone', 'calm');
  await expect(row(page, 'cloud').getByRole('button')).toHaveCount(0);
  await backToMenu(page);
  await expect(menuRow(page)).toHaveAccessibleDescription('Tudo guardado na nuvem');
  await expect(menuRow(page)).toHaveAttribute('data-tone', 'calm');
});

test('fotos só neste aparelho: o aviso some com "Fazer backup agora"', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  await seedPhotos(page, [{ date: today, pose: 'front' }]);
  await backupMenu(page);
  await expect(menuRow(page)).toHaveAccessibleDescription('Fotos e registro privado sem cópia');
  await expect(menuRow(page)).toHaveAttribute('data-tone', 'warn');

  await menuRow(page).click();
  await expect(place(page, 'device')).toHaveText('Só neste aparelho: sem cópia');
  await expect(detail(page, 'device')).toHaveText('Se o celular quebrar ou for trocado, isso se perde');
  await expect(row(page, 'device')).toHaveAttribute('data-tone', 'warn');
  // Neste build o backup no Drive não existe: só o arquivo é oferecido.
  await expect(row(page, 'device').getByRole('button')).toHaveText(['Fazer backup agora']);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    row(page, 'device').getByRole('button', { name: 'Fazer backup agora' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`diet-tracker-backup-${today}.zip`);
  await expect(toast(page, 'Backup completo guardado')).toContainText('Backup completo guardado: 1 foto (');
  await expect(place(page, 'device')).toHaveText('Backup em arquivo feito hoje');
  await expect(detail(page, 'device')).toHaveText('Nada mudou desde então');
  await expect(row(page, 'device')).toHaveAttribute('data-tone', 'good');
  await expect(row(page, 'device').getByRole('button')).toHaveCount(0);
  // O cartão do backup completo, logo abaixo, conta a mesma história.
  await expect(page.locator('[data-last-backup]')).toContainText('Último backup completo: hoje');
  await backToMenu(page);
  await expect(menuRow(page)).toHaveAccessibleDescription('Na nuvem · backup em arquivo feito hoje');
});

test('registros que sumiram da nuvem não aparecem como "tudo enviado"', async ({ page }) => {
  await openApp(page);
  const total = Object.keys(await mock.entries()).length;
  await fetch(ENTRIES, { method: 'DELETE' });
  await page.reload();
  await expect(page.locator('[data-held-banner]')).toBeVisible();

  await backupMenu(page);
  await expect(menuRow(page)).toHaveAccessibleDescription(`${total} registros só neste aparelho`);
  await menuRow(page).click();
  await expect(place(page, 'cloud')).toHaveText(`${total} registros sumiram da nuvem`);
  await expect(detail(page, 'cloud')).toHaveText('Continuam neste aparelho: decida no aviso do Registrar');
  await expect(row(page, 'cloud')).toHaveAttribute('data-tone', 'warn');

  // A troca de celular também não dá a nuvem por certa: o arquivo é que leva tudo.
  await openSheet(page);
  const [download] = await Promise.all([page.waitForEvent('download'), prepare(page).click()]);
  await expect(item(page, 'cloud')).toHaveAttribute('data-ok', 'false');
  await expect(item(page, 'cloud')).toContainText(
    `${total} registros estão só neste celular, fora da nuvem. No Registrar, toque em Enviar de novo. O backup que você guardou leva tudo.`,
  );
  const opened = await openBackupFile(bytesSource(new Uint8Array(readFileSync(await download.path()))));
  expect(opened.backup.entries).toHaveLength(total);
});

test('preparar a troca com tudo na nuvem e nada só aqui: dois vistos, sem arquivo', async ({ page }) => {
  await openApp(page);
  const total = Object.keys(await mock.entries()).length;
  await openPanel(page);
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await openSheet(page);

  // A folha abre no botão, com os dois blocos.
  await expect(prepare(page)).toBeFocused();
  await expect(prepare(page)).toHaveText('Preparar a troca');
  await expect(sheet(page).getByRole('heading', { level: 3 })).toHaveText(['Neste celular', 'No celular novo']);
  // Sem login, o celular novo não pede conta; sem fotos aqui, o terceiro passo sobra.
  await expect(sheet(page).locator('[data-new-phone-steps] > li')).toHaveText([
    /Instale o Áureo.*O mesmo app deste celular/,
    /Abra o app.*Os registros aparecem sozinhos/,
    /Traga as fotos.*Hoje não há nenhuma neste celular: pode pular/,
  ]);

  await prepare(page).click();
  await expect(sheet(page).locator('[data-prep-result]')).toHaveAttribute('data-ready', 'true');
  await expect(item(page, 'cloud')).toHaveAttribute('data-ok', 'true');
  await expect(item(page, 'cloud')).toContainText(`Na nuvem, sem login: ${total} dias registrados`);
  await expect(item(page, 'device')).toHaveAttribute('data-ok', 'true');
  await expect(item(page, 'device')).toContainText('Nada só neste celular para levar');
  await expect(verdict(page)).toHaveText('Pronto. Pode trocar de celular.');
  await expect(prepare(page)).toHaveText('Preparar de novo');
  expect(downloads).toBe(0);

  // Esc fecha e devolve o foco para a linha que abriu a folha.
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(panel(page).locator('[data-switch-phone]')).toBeFocused();
});

test('preparar a troca sem conexão e com fila: diz o que falta, e o backup leva tudo', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  await saveOffline(page);
  await openPanel(page);
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await openSheet(page);

  const [download] = await Promise.all([page.waitForEvent('download'), prepare(page).click()]);
  await expect(item(page, 'cloud')).toHaveAttribute('data-ok', 'false');
  await expect(item(page, 'cloud')).toContainText(
    'Sem conexão: 1 alteração ainda está só neste celular. O backup que você guardou leva tudo.',
  );
  await expect(item(page, 'cloud').locator('.sr-only')).toHaveText('Falta: ');
  await expect(item(page, 'device')).toHaveAttribute('data-ok', 'true');
  await expect(verdict(page)).toHaveText('Pronto. Leve o arquivo do backup para o celular novo.');

  // O arquivo guardado tem o registro que a nuvem ainda não recebeu.
  expect(Object.values(await mock.entries()).some((entry) => entry.date === today)).toBe(false);
  const opened = await openBackupFile(bytesSource(new Uint8Array(readFileSync(await download.path()))));
  expect(opened.kind).toBe('full');
  expect(opened.backup.entries.find((entry) => entry.date === today)).toMatchObject({ diet: false });

  // Com a conexão de volta, preparar de novo envia a fila e confirma a nuvem, sem outro arquivo.
  await mock.offline(false);
  await prepare(page).click();
  await expect(item(page, 'cloud')).toHaveAttribute('data-ok', 'true');
  await expect(item(page, 'cloud').locator('.sr-only')).toHaveText('Pronto: ');
  await expect(verdict(page)).toHaveText('Pronto. Pode trocar de celular.');
  expect(Object.values(await mock.entries()).find((entry) => entry.date === today)).toMatchObject({ diet: false });
  expect(downloads).toBe(1);

  await sheet(page).getByRole('button', { name: 'Fechar' }).click();
  await expect(detail(page, 'cloud')).toHaveText('Tudo enviado · a proteção com login está desligada');
});

test('preparar a troca com fotos: gera o backup completo e marca o item', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  await seedPhotos(page, [
    { date: today, pose: 'front' },
    { date: today, pose: 'side' },
  ]);
  await openPanel(page);
  await openSheet(page);
  await expect(sheet(page).locator('[data-new-phone-steps] > li').nth(2)).toContainText(
    'Ajustes, Backup e fotos, Importar backup: escolha o arquivo .zip',
  );

  const [download] = await Promise.all([page.waitForEvent('download'), prepare(page).click()]);
  expect(download.suggestedFilename()).toBe(`diet-tracker-backup-${today}.zip`);
  await expect(item(page, 'cloud')).toHaveAttribute('data-ok', 'true');
  await expect(item(page, 'device')).toHaveAttribute('data-ok', 'true');
  await expect(item(page, 'device')).toContainText(/No backup completo que você guardou agora: 2 fotos \(.+\)/);
  await expect(verdict(page)).toHaveText('Pronto. Leve o arquivo do backup para o celular novo.');
  const opened = await openBackupFile(bytesSource(new Uint8Array(readFileSync(await download.path()))));
  expect(opened.photos.photos).toHaveLength(2);

  // O painel, atrás da folha, já sabe do backup.
  await sheet(page).getByRole('button', { name: 'Fechar' }).click();
  await expect(place(page, 'device')).toHaveText('Backup em arquivo feito hoje');
});

test.describe('com a área de transferência liberada', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('as instruções do celular novo são copiadas, sem nada do que o app guarda', async ({ page }) => {
    await openApp(page);
    await openPanel(page);
    await openSheet(page);
    const send = sheet(page).locator('[data-send-steps]');
    await expect(send).toHaveText('Copiar estas instruções');
    await send.click();
    await expect(sheet(page).locator('[data-send-status]')).toHaveText(
      'Instruções copiadas. Cole numa conversa com você mesmo.',
    );
    expect((await page.evaluate(() => navigator.clipboard.readText())).split('\n')).toEqual([
      'Áureo no celular novo',
      '1. Instale o Áureo: O mesmo app deste celular.',
      '2. Abra o app: Os registros aparecem sozinhos.',
      '3. Traga as fotos: Hoje não há nenhuma neste celular: pode pular.',
      'Os registros, os passos, os batimentos e as metas voltam sozinhos.',
    ]);
  });
});

test('app Android: o backup sai pela folha de compartilhar, e fechá-la sem guardar não conta', async ({ page }) => {
  await fakeAndroid(page);
  await fakeNativeFiles(page);
  await openApp(page);
  const today = await todayIn(page);
  await seedPhotos(page, [{ date: today, pose: 'front' }]);
  await openPanel(page);
  await openSheet(page);
  await expect(sheet(page).locator('[data-send-steps]')).toHaveText('Enviar para mim');

  // A pessoa fecha a folha do sistema sem escolher onde guardar: o item continua faltando.
  await page.evaluate(() => {
    window.__nativeFiles.cancelShare = true;
  });
  await prepare(page).click();
  await expect(item(page, 'device')).toHaveAttribute('data-ok', 'false');
  await expect(item(page, 'device')).toContainText(
    'O arquivo do backup não foi guardado. Toque de novo e escolha onde salvar.',
  );
  await expect(verdict(page)).toHaveText('Ainda falta: veja acima e toque de novo.');
  await expect(sheet(page).locator('[data-prep-result]')).toHaveAttribute('data-ready', 'false');

  await page.evaluate(() => {
    window.__nativeFiles.cancelShare = false;
  });
  await prepare(page).click();
  await expect(item(page, 'device')).toHaveAttribute('data-ok', 'true');
  await expect(verdict(page)).toHaveText('Pronto. Leve o arquivo do backup para o celular novo.');
  const native = await nativeFiles(page);
  expect(native.shares.map((share) => share.title)).toEqual(['Backup do Áureo', 'Backup do Áureo']);

  // "Enviar para mim" manda só as instruções, em texto, pela mesma folha.
  await sheet(page).locator('[data-send-steps]').click();
  await expect.poll(async () => (await nativeFiles(page)).shares.length).toBe(3);
  const sent = (await nativeFiles(page)).shares[2];
  expect(sent).toMatchObject({ title: 'Áureo no celular novo', dialogTitle: 'Enviar instruções' });
  expect(sent.files).toBeUndefined();
  expect(sent.text).toContain('3. Traga as fotos: Ajustes, Backup e fotos, Importar backup');
  expect(sent.text).not.toMatch(/privad/i);
});

// Como no celular novo depois do backup automático do Android: o que o app lembra (localStorage)
// volta, as fotos (IndexedDB) não.
const losePhotos = (page, database = 'diet-photos') =>
  page.evaluate(async (name) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const names = [...db.objectStoreNames];
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(names, 'readwrite');
      for (const name of names) transaction.objectStore(name).clear();
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  }, database);
const photoMark = (page) => page.evaluate(() => localStorage.getItem('diet-photos-here'));
const missing = (page) => page.getByRole('dialog', { name: 'As fotos não vieram junto' });
const synced = (page) => page.getByRole('button', { name: /^Sincronizado/ });

test('fotos que não vieram junto: o app nota, avisa uma vez e abre o arquivo do backup', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  await seedPhotos(page, [
    { date: today, pose: 'front' },
    { date: today, pose: 'side' },
  ]);
  await expect.poll(() => photoMark(page)).toBe('2');
  await expect(missing(page)).toHaveCount(0);

  await losePhotos(page);
  await page.reload();
  await expect(missing(page)).toBeVisible();
  await expect(missing(page)).toContainText('O app guardava 2 fotos e agora não tem nenhuma.');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    missing(page).getByRole('button', { name: 'Trazer as fotos do backup' }).click(),
  ]);
  expect(chooser.isMultiple()).toBe(false);
  await expect(missing(page)).toHaveCount(0);
  await expect(place(page, 'device')).toHaveText('Nada para guardar ainda');

  // Avisou uma vez: na próxima abertura, nada, e a lembrança acompanha o acervo de novo.
  await page.reload();
  await expect(synced(page)).toBeVisible();
  await expect(missing(page)).toHaveCount(0);
  expect(await photoMark(page)).toBe('0');
});

test('as fotos de refeições contam junto: o app também nota quando volta sem elas', async ({ page }) => {
  await openApp(page);
  await pickMeal(page, { color: '#31572c', label: 'salada' });
  await expect.poll(() => photoMark(page)).toBe('1');
  await expect(missing(page)).toHaveCount(0);

  await losePhotos(page, 'diet-meals');
  await reloadSettled(page);
  await expect(missing(page)).toBeVisible();
  await expect(missing(page)).toContainText('O app guardava 1 foto e agora não tem nenhuma.');
});

test('quem exclui a própria foto não vê o aviso de fotos que não vieram', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  await seedPhotos(page, [{ date: today, pose: 'front' }]);
  await expect.poll(() => photoMark(page)).toBe('1');

  await page.locator('[data-photo-slot="front"]').click();
  await page.locator('[data-photo-viewer]').getByRole('button', { name: 'Excluir' }).click();
  await page.getByRole('dialog', { name: 'Excluir esta foto?' }).getByRole('button', { name: 'Excluir' }).click();
  await expect.poll(() => photoMark(page)).toBe('0');

  await page.reload();
  await expect(synced(page)).toBeVisible();
  await expect(missing(page)).toHaveCount(0);
});

test.describe('em uma tela de 320 px', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('o painel, com avisos e botões, e a folha cabem sem rolagem lateral', async ({ page }) => {
    await openApp(page);
    const today = await todayIn(page);
    await seedPhotos(page, [{ date: today, pose: 'front' }]);
    await saveOffline(page);
    await openPanel(page);
    await expect(row(page, 'cloud').getByRole('button', { name: 'Enviar agora' })).toBeVisible();
    await expect(row(page, 'device').getByRole('button', { name: 'Fazer backup agora' })).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    // Nada do painel passa da largura da tela.
    const widest = await panel(page).evaluate((card) =>
      Math.max(...[card, ...card.querySelectorAll('*')].map((el) => el.getBoundingClientRect().right)),
    );
    expect(widest).toBeLessThanOrEqual(320);
    // Os botões das linhas têm área de toque de 44 px (o ::before completa a altura).
    const touch = await panel(page)
      .getByRole('button')
      .evaluateAll((buttons) =>
        buttons.map((button) => {
          const before = getComputedStyle(button, '::before');
          const extra = before.content === 'none' ? 0 : -2 * parseFloat(before.top || '0');
          return button.getBoundingClientRect().height + extra;
        }),
      );
    for (const height of touch) expect(height).toBeGreaterThanOrEqual(44);

    await openSheet(page);
    const [download] = await Promise.all([page.waitForEvent('download'), prepare(page).click()]);
    expect(download.suggestedFilename()).toContain('diet-tracker-backup');
    await expect(verdict(page)).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    expect(await sheet(page).evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth)).toBeLessThanOrEqual(0);
    for (const button of await sheet(page).getByRole('button').all()) {
      expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
  });
});
