import { readFile } from 'node:fs/promises';
import {
  expect,
  MOCK,
  mock,
  noteAction,
  noteField,
  openApp,
  openExport,
  openReportTab,
  setWeekday,
  showNoteField,
  showWeightField,
  test,
} from './fixtures.js';

// A pesagem é semanal (domingo, por padrão): os testes do formulário rodam numa quarta-feira,
// em que o campo de peso fica atrás do link "Registrar peso hoje". O dia de pesagem, o lembrete
// de pesagem atrasada e o ajuste do dia ficam em weigh-in.spec.js.
const WEDNESDAY = 3;

const formStatus = (page) => page.locator('form').getByText(/^(Novo registro|Alterações não salvas|Registro salvo)$/);
const weightField = (page) => page.getByLabel('Peso (kg)');
const weightSection = (page) => page.getByRole('region', { name: 'Peso', exact: true });

// Mesmos formatos do app (pt-BR).
const kg = (n) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const change = (n) => (Math.round(n * 10) === 0 ? '0,0' : `${n > 0 ? '+' : '−'}${kg(Math.abs(n))}`);
const dayMonth = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fullDate = (iso) => `${dayMonth(iso)}/${iso.slice(0, 4)}`;
// Botão de edição de um registro do histórico: o nome vem do conteúdo da linha,
// ex.: "Editar registro de Ontem 19 de dezembro: Dieta cumprida, …".
const editName = (iso) => {
  const month = new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' });
  return new RegExp(`^Editar registro de \\S+ ${Number(iso.slice(8))} de ${month}:`);
};
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const byDate = (entries) => Object.values(entries).sort((a, b) => a.date.localeCompare(b.date));
const weighed = (entries) => byDate(entries).filter((e) => typeof e.weight === 'number');

// Ritmo em kg por semana: inclinação da reta de mínimos quadrados das pesagens (lib/weight.js).
const dayOf = (iso) => Date.parse(`${iso}T12:00:00Z`) / 86_400_000;
function pacePerWeek(points) {
  const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const x = mean(points.map((p) => dayOf(p.date)));
  const y = mean(points.map((p) => p.weight));
  const covariance = points.reduce((sum, p) => sum + (dayOf(p.date) - x) * (p.weight - y), 0);
  const variance = points.reduce((sum, p) => sum + (dayOf(p.date) - x) ** 2, 0);
  return (covariance / variance) * 7;
}

async function todayIn(page) {
  return page.evaluate(() => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

// Troca os registros do mock (depois do reset feito pela fixture).
const putEntries = (entries) =>
  fetch(`${MOCK}/users/teste/entries.json`, { method: 'PUT', body: JSON.stringify(entries) });

test('registra peso e anotação e grava os campos novos no registro', async ({ page }) => {
  await setWeekday(page, WEDNESDAY);
  await openApp(page);
  const today = await todayIn(page);
  const last = weighed(await mock.entries())
    .filter((e) => e.date < today)
    .at(-1);

  // Sem nada preenchido, só as duas ações; cada campo aparece depois do toque na sua.
  await expect(noteAction(page)).toBeVisible();
  await expect(noteField(page)).toHaveCount(0);
  await expect(weightField(page)).toHaveCount(0);
  await showWeightField(page);
  await expect(weightField(page)).toHaveAttribute('placeholder', `último: ${kg(last.weight)} kg`);
  await expect(weightField(page)).toHaveAttribute('inputmode', 'decimal');

  // Ponto vira vírgula e só fica uma casa decimal.
  await weightField(page).fill('81.75');
  await expect(weightField(page)).toHaveValue('81,7');
  await expect(page.getByText(`${change(81.7 - last.weight)} kg`)).toBeVisible();

  const note = 'Treino "leve", caminhada no parque.\nAmanhã: pernas';
  await (await showNoteField(page)).fill(note);
  await expect(page.getByText(`${note.length}/280`)).toBeVisible();
  await expect(page.getByText('81,7 kg · com anotação')).toBeVisible();

  await page.getByRole('button', { name: 'Salvar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro salvo');
  await expect(formStatus(page)).toHaveText('Registro salvo');

  const saved = Object.values(await mock.entries()).find((e) => e.date === today);
  expect(saved).toMatchObject({ date: today, diet: true, weight: 81.7, note });
  const writes = (await mock.log()).filter((line) => !line.startsWith('GET'));
  expect(writes).toEqual([`PUT /users/teste/entries/${saved.id}.json`]);

  // Ao reabrir, o dia volta com os valores salvos e sem alterações pendentes.
  await openApp(page);
  await expect(weightField(page)).toHaveValue('81,7');
  await expect(noteField(page)).toHaveValue(note);
  await expect(formStatus(page)).toHaveText('Registro salvo');
});

test('valida o peso e limita a anotação a 280 caracteres', async ({ page }) => {
  await setWeekday(page, WEDNESDAY);
  await openApp(page);
  await showWeightField(page);
  const save = page.getByRole('button', { name: 'Salvar registro' });
  // O detalhe fica ao lado do campo; o rodapé (role="alert") diz só o que fazer.
  const message = page.getByRole('alert').filter({ hasText: 'Corrija o peso para salvar.' });

  for (const invalid of ['25', '300,5', ',']) {
    await weightField(page).fill(invalid);
    await expect(message).toBeVisible();
    await expect(page.getByText('Entre 30 e 300 kg', { exact: true })).toBeVisible();
    await expect(weightField(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(save).toBeDisabled();
  }

  await weightField(page).fill('300');
  await expect(message).toBeHidden();
  await expect(weightField(page)).not.toHaveAttribute('aria-invalid');
  await expect(save).toBeEnabled();

  // A máscara descarta letras; campo vazio é válido (o peso é opcional).
  await weightField(page).fill('abc');
  await expect(weightField(page)).toHaveValue('');
  await expect(save).toBeEnabled();

  await (await showNoteField(page)).fill('x'.repeat(300));
  await expect(noteField(page)).toHaveValue('x'.repeat(280));
  await expect(page.getByText('280/280')).toBeVisible();

  // Só espaços não contam como anotação: o registro é salvo sem os campos novos.
  await noteField(page).fill('   ');
  await save.click();
  await expect(page.getByRole('status')).toContainText('Registro salvo');
  const today = await todayIn(page);
  const saved = Object.values(await mock.entries()).find((e) => e.date === today);
  expect(saved).not.toHaveProperty('weight');
  expect(saved).not.toHaveProperty('note');
});

test('editar o peso marca alterações e apagar os campos os remove do registro', async ({ page }) => {
  await openApp(page);
  const before = weighed(await mock.entries()).findLast((e) => e.note);
  const input = before.weight.toLocaleString('pt-BR');

  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await page.getByRole('button', { name: editName(before.date) }).click();
  await expect(weightField(page)).toHaveValue(input);
  await expect(noteField(page)).toHaveValue(before.note);
  await expect(formStatus(page)).toHaveText('Registro salvo');

  await weightField(page).fill(String(before.weight + 1));
  await expect(formStatus(page)).toHaveText('Alterações não salvas');
  await weightField(page).fill(String(before.weight)); // com ponto: mesmo valor
  await expect(formStatus(page)).toHaveText('Registro salvo');
  await noteField(page).fill(`${before.note}  `); // espaços no fim não contam
  await expect(formStatus(page)).toHaveText('Registro salvo');

  await weightField(page).fill('');
  await noteField(page).fill('');
  await expect(formStatus(page)).toHaveText('Alterações não salvas');
  await page.getByRole('button', { name: 'Atualizar registro' }).click();
  await expect(page.getByRole('status')).toContainText('Registro atualizado');

  const after = (await mock.entries())[before.id];
  expect(after).not.toHaveProperty('weight');
  expect(after).not.toHaveProperty('note');
  const unchanged = { ...before };
  for (const key of ['weight', 'note', 'updatedAt']) delete unchanged[key];
  expect(after).toMatchObject(unchanged);
});

test('histórico mostra o peso como etiqueta e a anotação, que expande ao tocar', async ({ page }) => {
  await openApp(page);
  const entries = await mock.entries();
  const longNote = byDate(entries).findLast((e) => e.note?.length > 120);
  const shortNote = byDate(entries).findLast((e) => e.note && e.note.length < 30);
  const row = (entry) =>
    page.getByRole('listitem').filter({
      has: page.getByRole('button', { name: editName(entry.date) }),
    });

  await page.getByRole('button', { name: 'Histórico', exact: true }).click();

  // Uma etiqueta de peso por registro com peso; registros antigos, sem peso, continuam iguais.
  await expect(page.getByText(/^\d+,\d kg$/)).toHaveCount(weighed(entries).length);
  if (longNote.weight) {
    await expect(row(longNote).getByText(`${kg(longNote.weight)} kg`, { exact: true })).toBeVisible();
    await expect(row(longNote).getByRole('button', { name: editName(longNote.date) })).toHaveAccessibleName(
      new RegExp(`peso ${kg(longNote.weight)} kg$`),
    );
  }

  const text = row(longNote).getByText(longNote.note);
  await expect(text).toBeVisible();
  const collapsed = (await text.boundingBox()).height;
  const toggle = row(longNote).getByRole('button', { name: 'Mostrar anotação completa' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  const collapse = row(longNote).getByRole('button', { name: 'Recolher anotação' });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  expect((await text.boundingBox()).height).toBeGreaterThan(collapsed * 1.5);
  await collapse.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  // Anotação curta cabe em 2 linhas: sem botão de expandir.
  await expect(row(shortNote).getByText(shortNote.note)).toBeVisible();
  await expect(row(shortNote).getByRole('button', { name: /anotação/ })).toHaveCount(0);
});

test('relatório mostra a seção de peso com resumo, média móvel e CSV', async ({ page }) => {
  await openApp(page);
  const today = await todayIn(page);
  const entries = await mock.entries();
  const from = addDays(today, -13); // período padrão: 14 dias
  const points = weighed(entries).filter((e) => e.date >= from);
  const first = points[0];
  const current = points.at(-1);
  const previous = points.at(-2);
  const min = points.reduce((a, b) => (b.weight <= a.weight ? b : a));
  const max = points.reduce((a, b) => (b.weight >= a.weight ? b : a));

  await openReportTab(page, 'Corpo');
  const section = weightSection(page);
  // Números do resumo, pelo rótulo: "No período", "Ritmo", "Mínimo" e "Máximo".
  const tile = (label) =>
    section
      .locator('dl > div')
      .filter({ has: page.getByRole('term').filter({ hasText: new RegExp(`^${label}$`) }) })
      .getByRole('definition');
  await expect(section).toBeVisible();
  await expect(section).toContainText(`${points.length} pesagens no período`);
  await expect(section).toContainText(`${kg(current.weight)}kg`);
  await expect(section).toContainText(`Atual · ${dayMonth(current.date)}`);
  await expect(section).toContainText(
    `Variação desde a pesagem anterior: ${change(current.weight - previous.weight)} kg`,
  );
  await expect(section).toContainText(`Desde a pesagem de ${dayMonth(previous.date)}`);
  await expect(section.getByRole('term')).toHaveText(['No período', 'Ritmo', 'Mínimo', 'Máximo']);
  await expect(tile('No período')).toHaveText(
    `${change(current.weight - first.weight)} kg desde ${dayMonth(first.date)}`,
  );
  // Em 14 dias (o seed vai até ontem) as pesagens não chegam a 2 semanas de intervalo: sem ritmo.
  await expect(tile('Ritmo')).toContainText('em um período maior');
  await expect(tile('Mínimo')).toHaveText(`${kg(min.weight)} kg ${dayMonth(min.date)}`);
  await expect(tile('Máximo')).toHaveText(`${kg(max.weight)} kg ${dayMonth(max.date)}`);
  await expect(section.getByText(/^Próxima pesagem: /)).toBeVisible();

  // Pesagens quase diárias: duas linhas (peso e média), um ponto por pesagem, legenda e tooltip.
  await expect(section.locator('.recharts-line')).toHaveCount(2);
  await expect(section.locator('.recharts-line-dots circle')).toHaveCount(points.length);
  // A legenda (a tabela sr-only do gráfico também tem uma coluna "Média de 7 dias").
  await expect(section.getByRole('columnheader', { name: 'Média de 7 dias' })).toHaveCount(1);
  await expect(section.getByText('Média de 7 dias', { exact: true }).last()).toBeVisible();
  const lastDot = section.locator('.recharts-line-dots circle').last();
  await lastDot.scrollIntoViewIfNeeded();
  // Ao rolar, o cabeçalho muda de fundo e o Recharts recria os pontos: o ponto antigo pode sair do
  // DOM entre a busca e a medida. Espera o ponto (novo) ter posição antes de passar o mouse.
  let box = null;
  await expect.poll(async () => (box = await lastDot.boundingBox())).not.toBeNull();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const tooltip = section.locator('.recharts-tooltip-wrapper');
  await expect(tooltip).toContainText(fullDate(current.date));
  await expect(tooltip).toContainText(`Peso: ${kg(current.weight)} kg`);
  await expect(tooltip).toContainText('Média de 7 dias:');

  await page.getByRole('button', { name: 'Tudo', exact: true }).click();
  await expect(section).toContainText(`${weighed(entries).length} pesagens no período`);
  // Com o histórico todo há ritmo, e as pesagens quase diárias seguem com a média móvel.
  await expect(tile('Ritmo')).toHaveText(`${change(pacePerWeek(weighed(entries)))} kg por semana`);
  await expect(section.getByText('Média de 7 dias', { exact: true }).last()).toBeVisible();
  await expect(section.getByText('Tendência', { exact: true })).toHaveCount(0);

  // CSV: colunas novas no final, com a anotação escapada.
  await page.getByRole('tab', { name: 'Resumo' }).click();
  await openExport(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar CSV' }).click(),
  ]);
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv.split('\n')[0]).toMatch(/,"Peso \(kg\)","Anotação","Passos"$/);
  const quoted = byDate(entries).find((e) => e.note?.includes('"'));
  expect(csv).toContain(`"${kg(quoted.weight)}","${quoted.note.replaceAll('"', '""')}"`);
});

test('relatório com uma só pesagem mostra os números sem gráfico, e sem pesagem esconde a seção', async ({ page }) => {
  const entries = await mock.entries();
  const sorted = byDate(entries);
  for (const entry of sorted.slice(0, -1)) delete entry.weight;
  sorted.at(-1).weight = 79.5;
  await putEntries(entries);

  await openApp(page);
  await openReportTab(page, 'Corpo');
  await page.getByRole('button', { name: '7d', exact: true }).click();
  const section = weightSection(page);
  await expect(section).toContainText('1 pesagem no período');
  await expect(section).toContainText('79,5kg');
  await expect(section).toContainText('Só uma pesagem no período');
  await expect(section).toContainText('Primeira pesagem');
  await expect(section.locator('.recharts-line')).toHaveCount(0);
  await expect(section.getByRole('definition')).toHaveText([
    /só uma pesagem$/,
    /a partir da 3ª pesagem$/,
    /^79,5 kg/,
    /^79,5 kg/,
  ]);

  // Registros antigos, sem nenhum peso: o relatório segue igual, sem a seção, e diz o que falta.
  delete sorted.at(-1).weight;
  await putEntries(entries);
  await openApp(page);
  await openReportTab(page, 'Corpo');
  await expect(page.getByText('Registre seu peso ou suas medidas em Registrar')).toBeVisible();
  await expect(weightSection(page)).toHaveCount(0);
  await page.getByRole('tab', { name: 'Dia a dia' }).click();
  await expect(page.getByText('Sono por dia')).toBeVisible();
  await page.getByRole('tab', { name: 'Resumo' }).click();
  await expect(page.getByText('Aderência às metas')).toBeVisible();
});
