import { readFile } from 'node:fs/promises';
import { normalizeEntries } from '../../src/lib/entries.js';
import { buildPrintRows, buildReportSummary, formatSummaryText } from '../../src/lib/report-summary.js';
import { normalizeSteps } from '../../src/lib/steps.js';
import { addDays } from '../../src/lib/dates.js';
import { expect, MOCK, mock, openApp, test } from './fixtures.js';
import { fakeAndroid } from './native-fake.js';

// Compartilhar o resumo do relatório: folha com a prévia da imagem, texto para o WhatsApp,
// download do PNG, Web Share com arquivo, versão para imprimir e o app Android (Share + Filesystem).
// Os valores esperados saem do seed do mock e das mesmas funções puras do app.

async function todayIn(page) {
  return page.evaluate(() => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

async function expectedSummary(page, range = 14) {
  const entries = normalizeEntries(Object.values(await mock.entries()));
  const steps = normalizeSteps(await mock.steps());
  const today = await todayIn(page);
  const summary = buildReportSummary({
    entries,
    steps,
    settings: { cheatLimitPerWeek: 2, stepGoal: 8000 },
    range,
    today,
  });
  return { summary, entries, steps };
}

async function openSheet(page) {
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await page.getByRole('button', { name: 'Compartilhar', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Compartilhar resumo' });
  await expect(sheet).toBeVisible();
  return sheet;
}

// Navegador sem Web Share (como o Chrome no computador): a imagem é baixada.
const withoutWebShare = (page) =>
  page.addInitScript(() => {
    delete Navigator.prototype.share;
    delete Navigator.prototype.canShare;
  });

test('a folha mostra a prévia da imagem, com descrição, foco preso e Esc', async ({ page }) => {
  await withoutWebShare(page);
  await openApp(page);
  const { summary } = await expectedSummary(page);
  const sheet = await openSheet(page);
  await expect(sheet).toContainText(`${summary.period.label} · pronto para mandar no WhatsApp`);

  // Prévia: o PNG de 1080 × 1350 gerado no canvas, com os números na descrição.
  const preview = sheet.getByRole('img', { name: new RegExp(`^Resumo de ${summary.period.label}`) });
  await expect(preview).toBeVisible();
  const alt = await preview.getAttribute('alt');
  expect(alt).toContain(`dieta ${summary.adherence[0].percent}%`);
  expect(alt).toContain(`recorde de ${summary.streak.record} dias`);
  await expect
    .poll(() => preview.evaluate((img) => [img.complete, img.naturalWidth, img.naturalHeight]))
    .toEqual([true, 1080, 1350]);

  // Foco começa na ação principal; o Tab não sai da folha.
  const primary = sheet.getByRole('button', { name: 'Baixar imagem' });
  await expect(primary).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(sheet.getByRole('button', { name: 'Fechar' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(primary).toBeFocused();
  await expect(sheet.getByRole('button', { name: 'Copiar texto' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'PDF / imprimir' })).toBeVisible();

  // Esc fecha e devolve o foco ao botão.
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Compartilhar', exact: true })).toBeFocused();
});

test.describe('com permissão para a área de transferência', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('"Copiar texto" copia o resumo e avisa', async ({ page }) => {
    await openApp(page);
    const { summary } = await expectedSummary(page);
    const sheet = await openSheet(page);
    await sheet.getByRole('button', { name: 'Copiar texto' }).click();

    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('status')).toContainText('Resumo copiado');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(formatSummaryText(summary));
    expect(copied).toMatch(/^\*Resumo · .+\*\nDiet Tracker · \d+ de 14 dias registrados\n\n✅ Dieta: \d+%/);
  });
});

test('sem Web Share, "Baixar imagem" baixa o PNG do período', async ({ page }) => {
  await withoutWebShare(page);
  await openApp(page);
  const { summary } = await expectedSummary(page, 7);
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await page.getByRole('button', { name: '7d', exact: true }).click();
  await page.getByRole('button', { name: 'Compartilhar', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Compartilhar resumo' });
  await expect(sheet.getByRole('img', { name: /^Resumo de/ })).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    sheet.getByRole('button', { name: 'Baixar imagem' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`resumo-diet-tracker-${summary.period.from}-a-${summary.period.to}.png`);
  const png = await readFile(await download.path());
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350]); // IHDR
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Imagem do resumo baixada');
});

test('com Web Share de arquivos, "Compartilhar imagem" envia o PNG', async ({ page }) => {
  await page.addInitScript(() => {
    window.__shared = [];
    Navigator.prototype.canShare = (data) => Array.isArray(data?.files);
    Navigator.prototype.share = async (data) => {
      window.__shared.push({ title: data.title, files: data.files.map((f) => [f.name, f.type, f.size > 1000]) });
    };
  });
  await openApp(page);
  const { summary } = await expectedSummary(page);
  const sheet = await openSheet(page);
  await expect(sheet.getByRole('img', { name: /^Resumo de/ })).toBeVisible();
  await sheet.getByRole('button', { name: 'Compartilhar imagem' }).click();

  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Resumo compartilhado');
  expect(await page.evaluate(() => window.__shared)).toEqual([
    {
      title: 'Resumo do Diet Tracker',
      files: [[`resumo-diet-tracker-${summary.period.from}-a-${summary.period.to}.png`, 'image/png', true]],
    },
  ]);
});

test('PDF / imprimir: versão para imprimir com a tabela dos dias do período', async ({ page }) => {
  await page.addInitScript(() => {
    window.__printed = 0;
    window.print = () => window.__printed++;
  });
  await openApp(page);
  const { summary, entries, steps } = await expectedSummary(page);
  const rows = buildPrintRows(entries, steps, summary.period);
  const sheet = await openSheet(page);
  await sheet.getByRole('button', { name: 'PDF / imprimir' }).click();

  const view = page.getByRole('dialog', { name: `Resumo de ${summary.period.fullLabel}` });
  await expect(view).toBeVisible();
  await expect(sheet).toHaveCount(0);
  const table = view.getByRole('table', { name: /um dia por linha/ });
  await expect(table.getByRole('row')).toHaveCount(summary.period.days + 1);
  // Um dia sem registro, um com dieta e as anotações do período.
  const gap = rows.find((r) => !r.recorded);
  await expect(table.getByRole('row', { name: new RegExp(`^${gap.label.replace('.', '\\.')}`) })).toContainText(
    'sem registro',
  );
  const recorded = rows.find((r) => r.recorded && r.diet);
  await expect(table.getByRole('row', { name: new RegExp(`^${recorded.label.replace('.', '\\.')}`) })).toContainText(
    'cumprida',
  );
  for (const row of rows.filter((r) => r.note)) await expect(view).toContainText(row.note.split('\n')[0]);

  // O botão chama a impressão do navegador; o foco começa nele.
  const print = view.getByRole('button', { name: 'Imprimir ou salvar PDF' });
  await expect(print).toBeFocused();
  await print.click();
  expect(await page.evaluate(() => window.__printed)).toBe(1);

  // Na impressão, só o relatório aparece (o app some) e a barra de botões também.
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#root')).toBeHidden();
  await expect(view.getByRole('button', { name: 'Voltar' })).toBeHidden();
  await expect(table).toBeVisible();
  await page.emulateMedia({ media: 'screen' });

  // Esc fecha e devolve o foco ao botão "Compartilhar".
  await page.keyboard.press('Escape');
  await expect(view).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Compartilhar', exact: true })).toBeFocused();
});

test('no app Android: imagem pelo Filesystem + Share, texto pelo Share e sem PDF', async ({ page }) => {
  await fakeAndroid(page, { health: 'unavailable' });
  // Plugins Share e Filesystem no app simulado (os outros continuam com o native-fake).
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
      window.__plugins.push({
        call: `${plugin}.${method}`,
        ...args,
        data: typeof args.data === 'string' ? args.data.slice(0, 8) : undefined,
      });
      if (method === 'writeFile') return { uri: `file:///data/user/0/com.diettracker.app/cache/${args.path}` };
      return { activityType: 'com.whatsapp' };
    };
  });
  await openApp(page);
  const { summary } = await expectedSummary(page);
  const sheet = await openSheet(page);
  await expect(sheet.getByRole('button', { name: 'PDF / imprimir' })).toHaveCount(0);
  await expect(sheet.getByRole('img', { name: /^Resumo de/ })).toBeVisible();

  await sheet.getByRole('button', { name: 'Compartilhar imagem' }).click();
  await expect(page.getByRole('status')).toContainText('Resumo compartilhado');
  const filename = `resumo-diet-tracker-${summary.period.from}-a-${summary.period.to}.png`;
  expect(await page.evaluate(() => window.__plugins)).toEqual([
    { call: 'Filesystem.writeFile', path: filename, directory: 'CACHE', data: 'iVBORw0K' }, // PNG em base64
    {
      call: 'Share.share',
      title: 'Resumo do Diet Tracker',
      files: [`file:///data/user/0/com.diettracker.app/cache/${filename}`],
      dialogTitle: 'Compartilhar resumo',
    },
  ]);

  await page.evaluate(() => (window.__plugins = []));
  await page.getByRole('button', { name: 'Compartilhar', exact: true }).click();
  await page.getByRole('button', { name: 'Compartilhar texto' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => window.__plugins)).toEqual([
    {
      call: 'Share.share',
      title: 'Resumo do Diet Tracker',
      text: formatSummaryText(summary),
      dialogTitle: 'Compartilhar resumo',
    },
  ]);
});

test('sem registros no período, o botão não aparece', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  // Só registros de mais de 7 dias atrás: o período de 7 dias fica vazio.
  const old = Object.fromEntries(Object.entries(await mock.entries()).filter(([, e]) => e.date < addDays(today, -10)));
  await fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: JSON.stringify(old) });
  await page.reload();
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Compartilhar', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '7d', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sem registros no período' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Compartilhar', exact: true })).toHaveCount(0);
});
