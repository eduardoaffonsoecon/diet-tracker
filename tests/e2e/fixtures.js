import { test as base, expect } from '@playwright/test';

export const MOCK = `http://localhost:${process.env.E2E_MOCK_PORT || 9400}`;
// Endereço que o app de teste consulta no lugar do GitHub (playwright.config.js); sem page.route,
// o mock responde 404, como um repositório sem release.
export const UPDATE_API = `${MOCK}/__update/releases/latest`;

export const mock = {
  reset: () => fetch(`${MOCK}/__reset`, { method: 'POST' }),
  offline: (on) => fetch(`${MOCK}/__offline?v=${on ? 1 : 0}`, { method: 'POST' }),
  // Segura as gravações (requisição em andamento); ao soltar, processa as que seguem abertas.
  hold: (on) => fetch(`${MOCK}/__hold?v=${on ? 1 : 0}`, { method: 'POST' }),
  // Recusa (com o status) as gravações cujo caminho contém `match`; sem status, para de recusar.
  reject: (status, match = '') =>
    fetch(`${MOCK}/__reject?status=${status ?? ''}&match=${encodeURIComponent(match)}`, { method: 'POST' }),
  entries: async () => (await (await fetch(`${MOCK}/__db`)).json()).users.teste.entries ?? {},
  steps: async () => (await (await fetch(`${MOCK}/__db`)).json()).users.teste.steps ?? {},
  heart: async () => (await (await fetch(`${MOCK}/__db`)).json()).users.teste.heart ?? {},
  sleep: async () => (await (await fetch(`${MOCK}/__db`)).json()).users.teste.sleep ?? {},
  settings: async () => (await (await fetch(`${MOCK}/__db`)).json()).users.teste.settings,
  log: async () => (await fetch(`${MOCK}/__log`)).json(),
};

// Toda página de teste: mock zerado, nenhuma requisição ao Firebase real nem à API do GitHub
// (qualquer tentativa é bloqueada e faz o teste falhar) e confirmações aceitas.
export const test = base.extend({
  page: async ({ page }, use) => {
    await mock.reset();
    const realFirebase = [];
    await page.route(/firebaseio\.com|firebasedatabase\.app/, (route) => {
      realFirebase.push(route.request().url());
      return route.abort();
    });
    const realGitHub = [];
    await page.route(/^https?:\/\/([^/]*\.)?github\.com\//, (route) => {
      realGitHub.push(route.request().url());
      return route.abort();
    });
    page.on('dialog', (dialog) => dialog.accept());
    await use(page);
    expect(realFirebase, 'o app tentou acessar o Firebase real').toEqual([]);
    expect(realGitHub, 'o app tentou acessar o GitHub real').toEqual([]);
  },
});

export { expect };

export async function openApp(page) {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Sincronizar agora/ })).toBeVisible();
}

// Recarrega a página depois de fechar uma tela (diálogo, tela cheia, página de Ajustes). Ao fechar
// pela interface, o app desfaz a entrada dela no histórico logo em seguida (components/back-stack.js),
// e recarregar no meio disso aborta a navegação (net::ERR_ABORTED). Espera o histórico chegar à
// profundidade das telas que continuam abertas: 0 sem nenhuma, 1 no menu de Ajustes, 2 numa página dele.
export async function reloadSettled(page, depth = 0) {
  await page.waitForFunction((expected) => (window.history.state?.backDepth ?? 0) === expected, depth);
  await page.reload();
}

// Abre uma página de Ajustes pelo menu (os ids estão em src/components/settings-pages.js), de
// qualquer aba ou de outra página de Ajustes (nela, a engrenagem volta para o menu).
export async function openSettingsPage(page, id) {
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await page.locator(`[data-settings-row="${id}"]`).click();
  const screen = page.locator(`[data-settings-page="${id}"]`);
  await expect(screen).toBeVisible();
  return screen;
}

// "Voltar" duas vezes: da página para o menu de Ajustes, e dele para a aba de origem.
export async function leaveSettings(page) {
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(page.locator('[data-settings-menu]')).toBeVisible();
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(page.locator('[data-settings-menu]')).toHaveCount(0);
}

// As exportações separadas (JSON, fotos, CSV) ficam recolhidas na página Backup e fotos.
export async function openOtherExports(page) {
  const others = page.locator('[data-other-exports]');
  await others.getByText('Outras exportações').click();
  await expect(others.getByRole('button')).toHaveCount(3);
  return others;
}

// Abre o Relatório numa das abas dele: 'Resumo' (a primeira), 'Dia a dia', 'Corpo' ou 'Longo prazo'.
export async function openReportTab(page, name) {
  await page.getByRole('button', { name: 'Relatório', exact: true }).click();
  await page.getByRole('tab', { name, exact: true }).click();
  await expect(page.getByRole('tabpanel', { name, exact: true })).toBeVisible();
}

// Linha "Exportar dados" do Resumo: aberta, mostra a prévia e o botão do CSV.
export const openExport = (page) => page.getByRole('button', { name: 'Exportar dados', exact: true }).click();

// "Hoje" no fuso dos testes (o mesmo do mock).
const todaySP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

// Põe o relógio do navegador num dia da semana (0 = domingo … 6 = sábado): a data mais próxima,
// de hoje em diante, que cai nesse dia, no horário de Brasília. Chame antes de abrir o app.
// Devolve a data (AAAA-MM-DD). Os dados do mock são relativos ao hoje real: com o relógio
// adiantado, o último registro do seed fica alguns dias para trás, e o dia escolhido, sem registro.
export async function setWeekday(page, weekday, time = '10:00') {
  const today = todaySP();
  const day = new Date(`${today}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + ((weekday - day.getUTCDay() + 7) % 7));
  const date = day.toISOString().slice(0, 10);
  await page.clock.install({ time: new Date(`${date}T${time}:00-03:00`) });
  return date;
}

// Anotação do dia: o campo e, enquanto ela está vazia, a ação que o abre. O formulário sempre tem um
// dos dois (noteArea), o que também serve para saber que ele está na tela.
export const noteField = (page) => page.getByRole('textbox', { name: 'Anotação do dia' });
export const noteAction = (page) => page.getByRole('button', { name: 'Escrever anotação do dia' });
export const noteArea = (page) => noteField(page).or(noteAction(page));

// Campo da anotação aberto: com texto ele já aparece; vazio, abre com um toque, já com o foco.
export async function showNoteField(page) {
  await expect(noteArea(page)).toBeVisible();
  if (await noteAction(page).count()) {
    await noteAction(page).click();
    await expect(noteField(page)).toBeFocused();
  }
  return noteField(page);
}

// Campo de peso do formulário aberto. A pesagem é semanal: fora do dia de pesagem, e se o dia
// ainda não tem peso, o campo fica atrás do link "Registrar peso hoje" (ou "… neste dia").
export async function showWeightField(page) {
  await expect(noteArea(page)).toBeVisible();
  const reveal = page.getByRole('button', { name: /^Registrar peso (hoje|neste dia)$/ });
  if (await reveal.count()) await reveal.click();
  const field = page.getByLabel('Peso (kg)');
  await expect(field).toBeVisible();
  return field;
}

// Histórico em lista: "Editar" mostra as lixeiras, uma por dia.
export const editHistory = (page) => page.getByRole('button', { name: 'Editar a lista' }).click();
