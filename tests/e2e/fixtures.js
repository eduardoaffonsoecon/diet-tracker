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

// Campo de peso do formulário aberto. A pesagem é semanal: fora do dia de pesagem, e se o dia
// ainda não tem peso, o campo fica atrás do link "Registrar peso hoje" (ou "… neste dia").
export async function showWeightField(page) {
  await expect(page.getByLabel('Anotação do dia')).toBeVisible();
  const reveal = page.getByRole('button', { name: /^Registrar peso (hoje|neste dia)$/ });
  if (await reveal.count()) await reveal.click();
  const field = page.getByLabel('Peso (kg)');
  await expect(field).toBeVisible();
  return field;
}
