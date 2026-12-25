import { expect, openApp, openReportTab, openSettingsPage, test } from './fixtures.js';

// Cabeçalho do dia, movimento (com e sem "reduzir movimento") e escolha do tema por cartões.

const LIMIT_MS = 350;

const tab = (page, name) => page.getByRole('button', { name, exact: true });
const option = (page, name) => page.getByRole('button', { name, exact: true });
const dayHeader = (page) => page.locator('[data-day-header]');
const dayProgress = (page) => page.locator('[data-day-progress]');
const arc = (page, key) => page.locator(`[data-day-ring] [data-arc="${key}"]`);
const weekDay = (page, index) => page.getByRole('group', { name: 'Escolher dia' }).getByRole('button').nth(index);
const sideScroll = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// Guarda cada entrada de tela animada (components/arrive.js usa element.animate) e cada número que
// contou (components/CountUp.jsx marca data-count enquanto conta).
const watchMotion = (page) =>
  page.addInitScript(() => {
    window.arrivals = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function record(keyframes, options) {
      window.arrivals.push({
        on: this.getAttribute('role') ?? this.tagName.toLowerCase(),
        from: keyframes[0].transform,
        duration: options.duration,
      });
      return animate.call(this, keyframes, options);
    };
    window.counted = [];
    new MutationObserver((records) => {
      for (const { target } of records) if (target.dataset.count !== undefined) window.counted.push(target.textContent);
    }).observe(document, { attributes: true, attributeFilter: ['data-count'], subtree: true });
  });
const lastArrival = (page) => page.evaluate(() => window.arrivals.at(-1));
const FORWARD = 'translateX(18px)';
const BACK = 'translateX(-18px)';

// A duração (ms) das animações e transições que estão correndo; as que giram sem parar (o ícone de
// "sincronizando") não contam.
const runningDurations = (page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .map((animation) => animation.effect.getComputedTiming())
      .filter((timing) => timing.iterations !== Infinity)
      .map((timing) => timing.duration),
  );

test('cabeçalho do dia: a frase e o anel acompanham os hábitos, e a sequência na dieta fica nele', async ({ page }) => {
  await openApp(page);
  await expect(dayHeader(page).getByRole('heading', { level: 2 })).toHaveText('Hoje');
  // Um registro novo já começa com a dieta seguida.
  await expect(dayProgress(page)).toHaveText('1 de 4 hábitos hoje');
  await expect(arc(page, 'diet')).toHaveAttribute('data-state', 'done');
  await expect(arc(page, 'exercise')).toHaveAttribute('data-state', 'empty');
  // A sequência saiu do cabeçalho do app e fica ao lado da frase.
  await expect(dayHeader(page).locator('[data-streak]')).toHaveText(/^\d+ dias? na dieta$/);
  await expect(page.locator('header').getByText(/na dieta/)).toHaveCount(0);

  await option(page, 'Caminhada').click();
  // Exercício sem duração ainda não conta.
  await expect(dayProgress(page)).toHaveText('1 de 4 hábitos hoje');
  await option(page, '30 min').click();
  await expect(dayProgress(page)).toHaveText('2 de 4 hábitos hoje');
  await expect(arc(page, 'exercise')).toHaveAttribute('data-state', 'done');

  // Dormir menos de 6 h responde ao sono sem cumprir a meta: o arco aparece, mas não conta.
  await option(page, '< 6 h').click();
  await expect(arc(page, 'sleep')).toHaveAttribute('data-state', 'missed');
  await expect(dayProgress(page)).toHaveText('2 de 4 hábitos hoje');
  await option(page, '6–8 h').click();
  await expect(dayProgress(page)).toHaveText('3 de 4 hábitos hoje');

  await page.getByRole('switch', { name: 'Estudou hoje' }).click();
  await option(page, '2–4 h').click();
  await expect(dayProgress(page)).toHaveText('Dia completo');
  await expect(dayHeader(page).locator('[data-day-ring]')).toHaveText('4');

  await option(page, 'Escapei').click();
  await expect(dayProgress(page)).toHaveText('3 de 4 hábitos hoje');
  await expect(arc(page, 'diet')).toHaveAttribute('data-state', 'missed');

  // Em outro dia, a frase não diz "hoje".
  await weekDay(page, 5).click();
  await expect(dayHeader(page).getByRole('heading', { level: 2 })).toHaveText('Ontem');
  await expect(dayProgress(page)).toHaveText(/^(\d de 4 hábitos|Dia completo)$/);
});

test('salvar comemora sem travar a tela: o visto dourado é só desenho e o botão continua valendo', async ({ page }) => {
  await openApp(page);
  await option(page, '6–8 h').click();
  await page.getByRole('button', { name: 'Salvar registro' }).click();

  const saved = page.getByRole('button', { name: 'Tudo salvo' });
  await expect(saved).toBeFocused();
  const seal = page.locator('[data-save-seal]');
  await expect(seal).toHaveCount(1);
  await expect(seal).toHaveAttribute('aria-hidden', 'true');
  // Cada peça da comemoração dura no máximo 350 ms.
  const pieces = await page.evaluate(() =>
    ['[data-save-button]', '[data-day-ring]']
      .flatMap((selector) => document.querySelector(selector).getAnimations({ subtree: true }))
      .map((animation) => animation.effect.getComputedTiming().duration),
  );
  expect(pieces.length).toBeGreaterThan(2);
  expect(Math.max(...pieces)).toBeLessThanOrEqual(LIMIT_MS);
  // O anel do dia mostra o registro salvo.
  await expect(dayHeader(page).getByText('Registro salvo')).toBeAttached();

  // Sem esperar a comemoração acabar, dá para continuar editando: o botão volta a salvar.
  await page.getByRole('switch', { name: 'Refeição livre' }).click();
  await expect(page.getByRole('button', { name: 'Atualizar registro' })).toBeVisible();
  await expect(seal).toHaveCount(0);
  // O formulário montado de novo deixa de segurar as animações de entrada.
  await expect(page.locator('main')).not.toHaveAttribute('data-settling');
});

test('troca de tela: a nova entra do lado para onde a pessoa foi, e o indicador da navegação acompanha', async ({
  page,
}) => {
  await watchMotion(page);
  await openApp(page);
  // Ao abrir, a tela só sobe de leve.
  expect(await lastArrival(page)).toEqual({ on: 'main', from: 'translateY(8px)', duration: 260 });

  const indicator = page.locator('[data-nav-indicator]');
  // O centro do indicador coincide com o da aba ativa.
  const offset = () =>
    page.evaluate(() => {
      const center = (el) => el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2;
      return Math.abs(
        Math.round(
          center(document.querySelector('[data-nav-indicator]')) -
            center(document.querySelector('nav button[aria-current="page"]')),
        ),
      );
    });

  const steps = [
    ['Histórico', FORWARD],
    ['Relatório', FORWARD],
    ['Registrar', BACK],
  ];
  for (const [name, from] of steps) {
    await tab(page, name).click();
    expect(await lastArrival(page)).toEqual({ on: 'main', from, duration: 260 });
    expect(Math.max(...(await runningDurations(page)))).toBeLessThanOrEqual(LIMIT_MS);
    await expect.poll(offset).toBe(0);
    await expect(indicator).toHaveCSS('opacity', '1');
  }

  // Ajustes fica mais fundo: entra pela direita, e cada página dele também; "Voltar" desfaz o caminho.
  await openSettingsPage(page, 'aparencia');
  expect(await page.evaluate(() => window.arrivals.slice(-2).map((a) => a.from))).toEqual([FORWARD, FORWARD]);
  // Em Ajustes nenhuma aba está ativa: o indicador some.
  await expect(indicator).toHaveCSS('opacity', '0');
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  expect(await lastArrival(page)).toMatchObject({ on: 'main', from: BACK });
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  expect(await lastArrival(page)).toMatchObject({ on: 'main', from: BACK });
  await expect(indicator).toHaveCSS('opacity', '1');

  // Outro dia na faixa da semana: só o formulário entra, do lado do dia escolhido.
  await weekDay(page, 5).click();
  expect(await lastArrival(page)).toMatchObject({ on: 'form', from: BACK });
  await weekDay(page, 6).click();
  expect(await lastArrival(page)).toMatchObject({ on: 'form', from: FORWARD });

  // Abas do Relatório: o painel entra do lado da aba, e o traço dourado para embaixo dela.
  await openReportTab(page, 'Corpo');
  expect(await lastArrival(page)).toMatchObject({ on: 'tabpanel', from: FORWARD });
  await page.getByRole('tab', { name: 'Resumo', exact: true }).click();
  expect(await lastArrival(page)).toMatchObject({ on: 'tabpanel', from: BACK });

  // Nenhum deslize vira rolagem lateral, e o corte da lateral sai quando a animação acaba.
  await expect.poll(() => page.evaluate(() => document.getElementById('root').style.overflowX)).toBe('');
  expect(await sideScroll(page)).toBe(0);
});

test('números contam até o valor na primeira vez, e o texto é sempre o valor final', async ({ page }) => {
  await watchMotion(page);
  await openApp(page);
  await tab(page, 'Relatório').click();
  const diet = page.getByRole('tabpanel', { name: 'Resumo' }).locator('.count-up').first();
  // Mesmo contando, quem lê o documento encontra o valor final.
  await expect(diet).toHaveText(/^\d+$/);
  await expect.poll(() => page.evaluate(() => window.counted.length)).toBeGreaterThan(0);
  await expect(diet).not.toHaveAttribute('data-count');
  // Os números que estão mais abaixo esperam aparecer na tela para contar: desce a página aos poucos.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight / 2) {
      window.scrollTo(0, y);
      await new Promise((done) => setTimeout(done, 60));
    }
  });
  await expect(page.locator('.count-up[data-count]')).toHaveCount(0);
  const final = await diet.textContent();

  // Voltar à mesma tela com os mesmos números não conta de novo.
  await page.evaluate(() => (window.counted.length = 0));
  await tab(page, 'Histórico').click();
  await tab(page, 'Relatório').click();
  await expect(diet).toHaveText(final);
  await expect(page.getByRole('heading', { name: 'Aderência às metas' })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect(await page.evaluate(() => window.counted)).toEqual([]);
});

test('diálogo no celular: a folha sobe de baixo, em menos de 350 ms', async ({ page }) => {
  await openApp(page);
  await openSettingsPage(page, 'metas');
  await page.locator('[data-goal-row]').click();
  const sheet = page.getByRole('dialog', { name: 'Definir meta de peso' });
  await expect(sheet).toBeVisible();
  const motion = await sheet.evaluate((el) => {
    const style = getComputedStyle(el);
    return { name: style.animationName, ms: parseFloat(style.animationDuration) * 1000 };
  });
  expect(motion.name).toBe('sheet-in');
  expect(motion.ms).toBeLessThanOrEqual(LIMIT_MS);
  // O foco já está no campo, sem esperar a folha assentar.
  await expect(sheet.getByLabel('Peso desejado (kg)')).toBeFocused();
});

test.describe('com "reduzir movimento"', () => {
  test.use({ reducedMotion: 'reduce' });

  test('nada desliza, conta ou se desenha: tudo já aparece no lugar', async ({ page }) => {
    await watchMotion(page);
    await openApp(page);
    await tab(page, 'Histórico').click();
    await tab(page, 'Relatório').click();
    await expect(page.getByRole('heading', { name: 'Aderência às metas' })).toBeVisible();
    await page.getByRole('tab', { name: 'Corpo', exact: true }).click();
    await openSettingsPage(page, 'metas');
    expect(await page.evaluate(() => [window.arrivals, window.counted])).toEqual([[], []]);

    // Nenhuma animação de entrada: sobram, no máximo, as trocas de cor.
    const moving = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((animation) => animation.effect.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.animationName ?? animation.transitionProperty)
        .filter((name) => !/color|shadow|opacity/.test(name)),
    );
    expect(moving).toEqual([]);
    await expect(page.locator('[data-nav-indicator]')).toHaveCSS('transition-property', 'none');

    // O diálogo aparece no lugar.
    await page.locator('[data-goal-row]').click();
    const sheet = page.getByRole('dialog', { name: 'Definir meta de peso' });
    await expect(sheet).toBeVisible();
    expect(await sheet.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    await page.keyboard.press('Escape');

    // Salvar: "Tudo salvo" direto, sem o visto dourado por cima.
    await page.getByRole('button', { name: 'Voltar', exact: true }).click();
    await page.getByRole('button', { name: 'Voltar', exact: true }).click();
    await tab(page, 'Registrar').click();
    await option(page, '6–8 h').click();
    await page.getByRole('button', { name: 'Salvar registro' }).click();
    await expect(page.getByRole('button', { name: 'Tudo salvo' })).toBeFocused();
    await expect(page.locator('[data-save-seal]')).toBeHidden();
    expect(await page.locator('[data-day-ring]').evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  });
});

test.describe('em 320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('Aparência: três cartões com o retrato de cada tema; tocar escolhe na hora', async ({ page }) => {
    await openApp(page);
    // O cabeçalho do dia cabe: a frase, a sequência e o anel, sem rolagem lateral.
    await expect(dayHeader(page).locator('[data-day-ring]')).toBeVisible();
    expect(await sideScroll(page)).toBe(0);

    const screen = await openSettingsPage(page, 'aparencia');
    const cards = screen.getByRole('group', { name: 'Tema' }).getByRole('button');
    await expect(cards).toHaveText(['Escuro', 'Claro', 'Automático']);
    await expect(cards.locator('svg[viewBox="0 0 80 96"]')).toHaveCount(3);
    await expect(cards.nth(0)).toHaveAttribute('aria-pressed', 'true');
    for (const box of await cards.evaluateAll((list) => list.map((el) => el.getBoundingClientRect().toJSON()))) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    expect(await sideScroll(page)).toBe(0);

    await cards.nth(1).click();
    await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(cards.nth(0)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    // A fusão entre os dois temas termina e não deixa marca.
    await expect(page.locator('html')).not.toHaveAttribute('data-theme-switch');
    expect(await page.evaluate(() => localStorage.getItem('diet-theme'))).toBe('light');

    await cards.nth(2).click();
    await expect(screen.getByText('Acompanha o tema do aparelho')).toBeVisible();

    // O menu de Ajustes diz o tema escolhido.
    await page.getByRole('button', { name: 'Voltar', exact: true }).click();
    await expect(page.locator('[data-settings-row="aparencia"]')).toContainText('Tema automático');
    expect(await sideScroll(page)).toBe(0);
  });
});
