import { editHistory, expect, mock, openApp, test } from './fixtures.js';

// Foco, títulos, avisos, validação e faixa da semana (acessibilidade da casca do app).

async function todayIn(page) {
  return page.evaluate(() => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const longDate = (page, iso) =>
  page.evaluate(
    (s) => new Date(`${s}T12:00:00`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }),
    iso,
  );

test('trocar de aba foca o título da tela e atualiza o título do documento', async ({ page }) => {
  await openApp(page);
  await expect(page).toHaveTitle('Registrar · Áureo');

  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Histórico' })).toBeFocused();
  await expect(page).toHaveTitle('Histórico · Áureo');

  // O relatório é carregado sob demanda: o foco espera o título aparecer.
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Relatório' })).toBeFocused();
  await expect(page).toHaveTitle('Relatório · Áureo');

  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Hoje' })).toBeFocused();

  // Ajustes: o foco vai para o título e, ao voltar, para a engrenagem.
  const gear = page.getByRole('button', { name: 'Ajustes' });
  await gear.click();
  await expect(page.getByRole('heading', { level: 2, name: 'Ajustes' })).toBeFocused();
  await expect(page).toHaveTitle('Ajustes · Áureo');
  await page.getByRole('button', { name: 'Voltar' }).click();
  await expect(gear).toBeFocused();
  await expect(page).toHaveTitle('Registrar · Áureo');
});

test('validação: aviso role=alert, botão focável e foco no grupo que falta', async ({ page }) => {
  await openApp(page);
  const save = page.getByRole('button', { name: 'Salvar registro' });

  await page.getByRole('button', { name: 'Caminhada' }).click();
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText('Escolha a duração do exercício.');
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await expect(save).toHaveAccessibleDescription('Escolha a duração do exercício.');
  const duration = page.getByRole('group', { name: 'Duração do exercício' });
  await expect(duration).toHaveAccessibleDescription('Duração · obrigatória');

  // O botão continua focável; ativá-lo leva o foco à primeira opção do grupo inválido.
  await save.focus();
  await expect(save).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(duration.getByRole('button', { name: '30 min' })).toBeFocused();
  expect((await mock.log()).filter((line) => !line.startsWith('GET'))).toEqual([]);

  // Corrigido: o aviso some e o salvamento devolve o foco ao botão.
  await page.keyboard.press('Enter');
  await expect(alert).toHaveCount(0);
  await expect(duration).not.toHaveAttribute('aria-describedby');
  await save.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Registro salvo');
  await expect(page.getByRole('button', { name: 'Tudo salvo' })).toBeFocused();
  await expect(page.locator('form').getByText('Registro salvo', { exact: true })).toBeAttached();
});

test('faixa da semana: 7 dias até hoje, rótulos com o estado e data por botão', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const entries = Object.values(await mock.entries());
  const days = page.getByRole('group', { name: 'Escolher dia' }).getByRole('button');

  // Nunca mostra dias futuros: hoje é o último dos 7.
  await expect(days).toHaveCount(7);
  await expect(days.last()).toHaveAttribute('aria-pressed', 'true');
  const dayNumber = (iso) => String(Number(iso.slice(8)));
  await expect(days.last()).toHaveAccessibleName(new RegExp(`^${dayNumber(today)} de .*, hoje: sem registro$`));
  const yesterday = entries.find((e) => e.date === addDays(today, -1));
  await expect(days.nth(5)).toHaveAccessibleName(
    new RegExp(`^${dayNumber(yesterday.date)} de .*: ${yesterday.diet ? 'dieta cumprida' : 'dieta não cumprida'}`),
  );

  // Próxima semana fica desativada (aria-disabled), sem perder o foco.
  const next = page.getByRole('button', { name: 'Próxima semana' });
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Semana anterior' }).click();
  await expect(days.last()).toHaveAccessibleName(new RegExp(`^${dayNumber(addDays(today, -7))} de `));
  await expect(next).toHaveAttribute('aria-disabled', 'false');
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('heading', { level: 2, name: 'Hoje' })).toBeVisible();

  // O seletor de data é um botão de verdade; o campo nativo fica fora da ordem do Tab.
  const picker = page.getByRole('button', { name: `Escolher data, ${await longDate(page, today)}` });
  await picker.focus();
  await expect(picker).toBeFocused();
  const input = page.locator('input[type="date"]');
  await expect(input).toHaveAttribute('tabindex', '-1');
  await input.fill(addDays(today, -10));
  await expect(
    page.getByRole('button', { name: `Escolher data, ${await longDate(page, addDays(today, -10))}` }),
  ).toBeVisible();

  // "Hoje" some ao voltar para hoje: o foco vai para o dia de hoje na faixa.
  await page.getByRole('button', { name: 'Hoje', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(days.last()).toBeFocused();
  await expect(days.last()).toHaveAttribute('aria-pressed', 'true');
});

test('aviso de exclusão: tom neutro, anúncio com "Desfazer disponível" e botão de fechar', async ({ page }) => {
  await openApp(page);
  const total = Object.keys(await mock.entries()).length;
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await editHistory(page);
  await page
    .getByRole('button', { name: /^Excluir registro de/ })
    .first()
    .click();

  await expect(page.getByRole('status')).toContainText(/^Registro de \d{2}\/\d{2} excluído\. Desfazer disponível$/);
  const toast = page.locator('[data-toast]');
  await expect(toast).toBeVisible();

  // O tempo para enquanto o ponteiro está no aviso.
  const bar = toast.locator('[style*="animation"]');
  await toast.hover();
  await expect(bar).toHaveCSS('animation-play-state', 'paused');

  // Fechar tira o aviso sem desfazer; o foco vai para o título da tela.
  await toast.getByRole('button', { name: 'Fechar aviso' }).click();
  await expect(toast).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: 'Histórico' })).toBeFocused();
  await expect.poll(async () => Object.keys(await mock.entries()).length).toBe(total - 1);
});

test('primeira abertura sem internet mostra "Sem conexão" em vez de uma lista vazia', async ({ page }) => {
  await mock.offline(true);
  await openApp(page);
  await expect(page.getByRole('heading', { name: 'Sem conexão' })).toBeVisible();
  await expect(page.getByText('Seus registros aparecem assim que a internet voltar.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Hoje' })).toHaveCount(0);

  // Nas outras abas também (e não "Nenhum registro ainda"), inclusive ao reabrir ainda offline.
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sem conexão' })).toBeVisible();
  await expect(page.getByText('Nenhum registro ainda')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sem conexão' })).toBeVisible();

  // Com a internet de volta, "Tentar de novo" carrega os registros.
  await mock.offline(false);
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Hoje' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sem conexão' })).toHaveCount(0);
  // O formulário já aparece enquanto a busca está em andamento: espera ela terminar antes de
  // desligar a internet de novo, senão não há cópia local para mostrar.
  await expect(page.getByRole('button', { name: /^Sincronizado/ })).toBeVisible();

  // Depois de uma sincronização, ficar offline mostra a cópia local normalmente.
  await mock.offline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: /Offline/ })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Hoje' })).toBeVisible();
  await mock.offline(false);
});
