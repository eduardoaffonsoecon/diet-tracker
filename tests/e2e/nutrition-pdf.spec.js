import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { FONT_CHARS, FONT_GLYPHS } from '../../src/lib/pdf/font-metrics.js';
import { expect, mock, openApp, test } from './fixtures.js';
import { fakeAndroid } from './native-fake.js';

// PDF para nutricionista: a prévia, o período, as anotações, o arquivo baixado e o compartilhamento no
// app Android. O desenho das páginas é conferido em src/lib/nutrition-report.test.js.

const dialog = (page) => page.getByRole('dialog', { name: 'PDF para nutricionista' });
const row = (page) => page.getByRole('button', { name: 'PDF para nutricionista' });
const firstPage = (page) => dialog(page).getByRole('img', { name: /^Página 1 de \d+$/ });

async function openPdf(page) {
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await row(page).click();
  await expect(firstPage(page)).toBeVisible();
}

const withoutWebShare = (page) =>
  page.addInitScript(() => {
    delete Navigator.prototype.share;
    delete Navigator.prototype.canShare;
  });

// O texto de dentro do arquivo: os glifos das páginas de volta em letras.
function pdfText(bytes) {
  const file = bytes.toString('latin1');
  const letters = new Map(FONT_GLYPHS.map((glyph, i) => [glyph, [...FONT_CHARS][i]]));
  let text = '';
  for (const match of file.matchAll(/\/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/g)) {
    const start = match.index + match[0].length;
    const content = inflateSync(bytes.subarray(start, start + Number(match[1]))).toString('latin1');
    for (const [, hex] of content.matchAll(/<([0-9a-f]+)> Tj/g)) {
      text += hex
        .match(/.{4}/g)
        .map((code) => letters.get(parseInt(code, 16)))
        .join('');
      text += '\n';
    }
  }
  return text;
}

test('abre no Resumo, mostra as páginas e baixa o arquivo', async ({ page }) => {
  await withoutWebShare(page);
  await openApp(page);
  await openPdf(page);
  await expect(dialog(page)).toContainText('Relatório de alimentação e rotina');
  await expect(dialog(page)).toContainText('Onde mais escapou');
  await expect(dialog(page).locator('[data-pdf-position]')).toHaveText(/^Página 1 de \d+$/);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog(page).getByRole('button', { name: 'Baixar PDF' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^aureo-nutricionista-\d{4}-\d\d-\d\d-a-\d{4}-\d\d-\d\d\.pdf$/);
  const bytes = await readFile(await download.path());
  expect(bytes.subarray(0, 8).toString()).toBe('%PDF-1.7');
  const text = pdfText(bytes);
  expect(text).toContain('Relatório de alimentação e rotina');
  expect(text).toContain('O que mais escapou');
  expect(text).toContain('Dia a dia');

  // A folha fecha com o aviso, e o foco volta para a linha.
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('PDF baixado');
  await expect(row(page)).toBeFocused();
});

test('trocar o período e tirar as anotações mudam as páginas', async ({ page }) => {
  await openApp(page);
  const note = Object.values(await mock.entries())
    .find((e) => e.note)
    ?.note.split('\n')[0];
  expect(note).toBeTruthy();
  await openPdf(page);
  const sheet = dialog(page);
  const periods = sheet.getByRole('group', { name: 'Período do PDF' });
  await periods.getByRole('button', { name: 'Tudo' }).click();
  await expect(periods.getByRole('button', { name: 'Tudo' })).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet).toContainText(note.slice(0, 12));
  const toggle = sheet.getByRole('switch', { name: 'Incluir anotações' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(sheet).not.toContainText(note.slice(0, 12));
  await periods.getByRole('button', { name: '14d' }).click();
  await expect(sheet).toContainText('de 14 dias com registro');
});

test('ampliar mostra a página grande, que rola, e volta', async ({ page }) => {
  await openApp(page);
  await openPdf(page);
  const sheet = dialog(page);
  await sheet.getByRole('button', { name: 'Ampliar', exact: true }).click();
  const zoom = sheet.locator('[data-pdf-zoom]');
  await expect(zoom).toBeVisible();
  expect(
    await zoom.evaluate((node) => node.scrollWidth > node.clientWidth && node.scrollHeight > node.clientHeight),
  ).toBe(true);
  await sheet.getByRole('button', { name: 'Ver a página inteira' }).click();
  await expect(zoom).toHaveCount(0);
  await expect(firstPage(page)).toBeVisible();
});

test('pela folha de compartilhar, vem com o período do relatório', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await page.getByRole('button', { name: '60d', exact: true }).click();
  await page.getByRole('button', { name: 'Compartilhar', exact: true }).click();
  await page.getByRole('button', { name: 'PDF com gráficos' }).click();
  await expect(firstPage(page)).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: '60d' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
});

test('no app Android: o PDF vai para o cache e abre a folha do sistema', async ({ page }) => {
  await fakeAndroid(page, { health: 'unavailable' });
  await page.addInitScript(() => {
    const cap = window.Capacitor;
    window.__plugins = [];
    cap.PluginHeaders.push(
      { name: 'Share', methods: [{ name: 'share', rtype: 'promise' }] },
      { name: 'Filesystem', methods: [{ name: 'writeFile', rtype: 'promise' }] },
    );
    const original = cap.nativePromise;
    cap.nativePromise = async (plugin, method, args = {}) => {
      if (plugin !== 'Share' && plugin !== 'Filesystem') return original(plugin, method, args);
      window.__plugins.push({ call: `${plugin}.${method}`, ...args, data: args.data && atob(args.data.slice(0, 8)) });
      return method === 'writeFile' ? { uri: `file:///cache/${args.path}` } : { activityType: 'com.whatsapp' };
    };
  });
  await openApp(page);
  await openPdf(page);
  await dialog(page).getByRole('button', { name: 'Compartilhar PDF' }).click();
  await expect(page.getByRole('status')).toContainText('PDF compartilhado');
  const [write, share] = await page.evaluate(() => window.__plugins);
  expect(write).toMatchObject({ call: 'Filesystem.writeFile', directory: 'CACHE', data: '%PDF-1' });
  expect(write.path).toMatch(/\.pdf$/);
  expect(share).toMatchObject({
    call: 'Share.share',
    files: [`file:///cache/${write.path}`],
    dialogTitle: 'Compartilhar PDF',
  });
});

test.describe('em 320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('cabe na tela, sem rolar para os lados', async ({ page }) => {
    await openApp(page);
    await openPdf(page);
    const sheet = dialog(page);
    expect(await sheet.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
    await sheet.getByRole('button', { name: /PDF$/ }).scrollIntoViewIfNeeded();
    await expect(sheet.getByRole('button', { name: /PDF$/ })).toBeInViewport();
  });

  test('com o texto no dobro do tamanho, nada passa da largura', async ({ page }) => {
    await openApp(page);
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    await openPdf(page);
    const sheet = dialog(page);
    const wider = await sheet.evaluate((node) =>
      [...node.querySelectorAll('h2, h3, p, span, button')]
        .filter((el) => !el.closest('ul') && el.getClientRects().length)
        .filter((el) => el.getBoundingClientRect().right > node.getBoundingClientRect().right + 0.5)
        .map((el) => el.textContent.slice(0, 40)),
    );
    expect(wider).toEqual([]);
    expect(await sheet.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
  });
});
