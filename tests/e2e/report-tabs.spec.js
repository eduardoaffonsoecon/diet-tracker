import { expect, mock, MOCK, openApp, openReportTab, test } from './fixtures.js';

// Abas do Relatório: troca por toque e pelo teclado, período e aba guardados na sessão, rolagem ao
// trocar, estados vazios e largura de 320 px.

const TABS = ['Resumo', 'Dia a dia', 'Corpo', 'Longo prazo'];
const reportTab = (page, name) => page.getByRole('tab', { name, exact: true });
const period = (page) => page.getByRole('group', { name: 'Período', exact: true });
const nav = (page, name) => page.getByRole('navigation').getByRole('button', { name, exact: true });
const bar = (page) => page.locator('[data-report-tabs]');
const putEntries = (entries) =>
  fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: JSON.stringify(entries) });
const overflow = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function expectOpen(page, name) {
  await expect(reportTab(page, name)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { selected: true })).toHaveCount(1);
  await expect(page.getByRole('tabpanel')).toHaveCount(1);
  await expect(page.getByRole('tabpanel', { name, exact: true })).toBeVisible();
}

test('o Relatório abre no Resumo e cada aba traz só os seus cartões', async ({ page }) => {
  await openApp(page);
  await nav(page, 'Relatório').click();
  await expect(page.getByRole('tablist', { name: 'Partes do relatório' }).getByRole('tab')).toHaveText(TABS);
  await expectOpen(page, 'Resumo');

  const cards = {
    Resumo: ['Aderência às metas', 'Destaques', 'Refeições livres', 'Levar daqui'],
    'Dia a dia': ['Sono por dia', 'Estudo', 'Exercício por dia', 'Passos por dia'],
    Corpo: ['Peso', 'Meta de peso'],
    'Longo prazo': ['Índice de rotina', 'Evolução', /^Privado em \d{4}$/],
  };
  for (const [name, titles] of Object.entries(cards)) {
    await reportTab(page, name).click();
    await expectOpen(page, name);
    await expect(page.getByRole('tabpanel').getByRole('heading', { level: 3 })).toHaveText(titles);
    // O período e o Compartilhar, que usa o mesmo período, só onde o período muda alguma coisa.
    const usesPeriod = name === 'Longo prazo' ? 0 : 1;
    await expect(period(page)).toHaveCount(usesPeriod);
    await expect(page.getByRole('button', { name: 'Compartilhar', exact: true })).toHaveCount(usesPeriod);
  }
});

test('as setas, Home e End trocam de aba, e o Tab segue para o conteúdo', async ({ page }) => {
  await openApp(page);
  await nav(page, 'Relatório').click();
  // Um só ponto de parada do Tab na lista de abas.
  await expect(page.locator('[role="tab"][tabindex="0"]')).toHaveText('Resumo');
  await reportTab(page, 'Resumo').focus();
  for (const [key, name] of [
    ['ArrowRight', 'Dia a dia'],
    ['ArrowRight', 'Corpo'],
    ['End', 'Longo prazo'],
    ['ArrowRight', 'Resumo'],
    ['ArrowLeft', 'Longo prazo'],
    ['Home', 'Resumo'],
  ]) {
    await page.keyboard.press(key);
    await expect(reportTab(page, name)).toBeFocused();
    await expectOpen(page, name);
  }
  await page.keyboard.press('Tab');
  await expect(period(page).getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(reportTab(page, 'Resumo')).toBeFocused();

  // Cada aba aponta para o seu painel, que existe mesmo fechado.
  for (const name of TABS) {
    const id = await reportTab(page, name).getAttribute('aria-controls');
    await expect(page.locator(`[id="${id}"]`)).toHaveAttribute('role', 'tabpanel');
  }
});

test('a aba e o período continuam os mesmos ao sair do Relatório e voltar', async ({ page }) => {
  await openApp(page);
  await openReportTab(page, 'Dia a dia');
  await period(page).getByRole('button', { name: '30d' }).click();

  // O período vale para todas as abas que o usam.
  await reportTab(page, 'Corpo').click();
  await expect(period(page).getByRole('button', { name: '30d' })).toHaveAttribute('aria-pressed', 'true');

  for (const leave of [
    () => nav(page, 'Histórico').click(),
    () => page.getByRole('button', { name: 'Ajustes' }).click(),
  ]) {
    await leave();
    await expect(page.getByRole('tablist')).toHaveCount(0);
    await nav(page, 'Relatório').click();
    await expectOpen(page, 'Corpo');
    await expect(period(page).getByRole('button', { name: '30d' })).toHaveAttribute('aria-pressed', 'true');
  }

  // Aberto de novo, o app volta ao Resumo e aos 14 dias.
  await page.reload();
  await nav(page, 'Relatório').click();
  await expectOpen(page, 'Resumo');
  await expect(period(page).getByRole('button', { name: '14d' })).toHaveAttribute('aria-pressed', 'true');
});

test('ao rolar, as abas ficam à vista; trocar de aba mostra o começo do conteúdo sem mover a barra', async ({
  page,
}) => {
  await openApp(page);
  await nav(page, 'Relatório').click();
  const top = async (locator) => (await locator.boundingBox()).y;
  const scrollY = () => page.evaluate(() => window.scrollY);
  const headerBottom = await page.evaluate(() => document.querySelector('header').getBoundingClientRect().bottom);

  // Com o começo à vista, trocar de aba não rola nada.
  const atRest = await top(bar(page));
  await reportTab(page, 'Corpo').click();
  expect(await scrollY()).toBe(0);
  expect(await top(bar(page))).toBe(atRest);

  // Rolada até o fim, a barra fica logo abaixo do cabeçalho.
  await reportTab(page, 'Dia a dia').click();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(async () => Math.abs((await top(bar(page))) - headerBottom)).toBeLessThanOrEqual(1);
  const stuck = await top(bar(page));

  await reportTab(page, 'Resumo').click();
  await expectOpen(page, 'Resumo');
  expect(await scrollY()).toBeGreaterThan(0);
  expect(Math.abs((await top(bar(page))) - stuck)).toBeLessThanOrEqual(1);
  // O começo do conteúdo (o período) está logo abaixo da barra, inteiro.
  const barBottom = stuck + (await bar(page).boundingBox()).height;
  const gap = (await top(period(page))) - barBottom;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(24);

  // Tocar em Relatório de novo volta ao topo, na mesma aba.
  await nav(page, 'Relatório').click();
  await expect.poll(scrollY).toBe(0);
  await expectOpen(page, 'Resumo');
});

test('pelo teclado, a barra de abas não cobre o que recebe o foco', async ({ page }) => {
  await openApp(page);
  await nav(page, 'Relatório').click();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.getByRole('button', { name: 'Exportar dados' }).focus();
  // De baixo para cima, até o seletor de período.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Shift+Tab');
    const covered = () =>
      page.evaluate(() => {
        const el = document.activeElement;
        const tabs = document.querySelector('[data-report-tabs]');
        if (tabs.contains(el) || el.closest('header')) return false;
        return el.getBoundingClientRect().top < tabs.getBoundingClientRect().bottom && !el.closest('nav');
      });
    await expect.poll(covered).toBe(false);
  }
});

test('sem registros no período, o aviso fica só nas abas que dependem dele', async ({ page }) => {
  const limit = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
  await putEntries(Object.fromEntries(Object.entries(await mock.entries()).filter(([, e]) => e.date < limit)));
  await openApp(page);
  await openReportTab(page, 'Resumo');
  await period(page).getByRole('button', { name: '7d' }).click();
  const notice = page.getByRole('heading', { name: 'Sem registros no período' });
  await expect(notice).toBeVisible();

  // Os passos vêm do celular: continuam no Dia a dia mesmo sem registro no período.
  await reportTab(page, 'Dia a dia').click();
  await expect(notice).toBeVisible();
  await expect(page.getByRole('figure', { name: /^Passos por dia/ })).toBeVisible();

  // No Corpo, só o gráfico de peso segue o período; a meta continua lá.
  await reportTab(page, 'Corpo').click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByText('Nenhuma pesagem neste período.')).toBeVisible();
  await expect(page.locator('[data-goal-card]')).toBeVisible();

  await reportTab(page, 'Longo prazo').click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Evolução' })).toBeVisible();
});

test('sem pesagem, medida nem meta, o Corpo diz o que falta, sem o seletor de período', async ({ page }) => {
  const entries = await mock.entries();
  for (const e of Object.values(entries)) delete e.weight;
  await putEntries(entries);
  await openApp(page);
  await openReportTab(page, 'Corpo');
  await expect(page.getByRole('tabpanel')).toHaveText(
    'Registre seu peso ou suas medidas em Registrar para acompanhar a evolução aqui.',
  );
  await expect(period(page)).toHaveCount(0);
});

test.describe('em 320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('as quatro abas cabem numa linha, com 44 px de altura, sem rolagem horizontal', async ({ page }) => {
    await openApp(page);
    await nav(page, 'Relatório').click();
    const boxes = await Promise.all(TABS.map((name) => reportTab(page, name).boundingBox()));
    for (const box of boxes) {
      expect(box.y).toBe(boxes[0].y);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
    }
    for (const name of TABS) {
      await reportTab(page, name).click();
      await expectOpen(page, name);
      expect(await overflow(page), name).toBeLessThanOrEqual(0);
    }
  });

  test('com o texto no dobro do tamanho, as abas quebram em linhas e não tomam a tela ao rolar', async ({ page }) => {
    await openApp(page);
    await nav(page, 'Relatório').click();
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    // Mais de uma linha de abas.
    await expect.poll(async () => (await bar(page).boundingBox()).height).toBeGreaterThan(2 * 88);
    for (const name of TABS) {
      const box = await reportTab(page, name).boundingBox();
      expect(box.x, name).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, name).toBeLessThanOrEqual(320);
      await reportTab(page, name).click();
      await expectOpen(page, name);
      expect(await overflow(page), name).toBeLessThanOrEqual(0);
    }
    // Em mais de uma linha, a barra não gruda: rola com a página.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(bar(page)).not.toBeInViewport();
  });
});
