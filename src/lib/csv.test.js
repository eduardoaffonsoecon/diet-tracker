import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CSV_MIME, csvFileText, entriesToCSV, neutralizeFormula } from './csv.js';

// Leitor de CSV (RFC 4180) só para os testes: campos entre aspas podem ter vírgulas,
// aspas duplicadas e quebras de linha.
function parseCSV(text) {
  const rows = [[]];
  let field = '';
  let quoted = false;
  const endField = () => {
    rows[rows.length - 1].push(field);
    field = '';
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted && char === '"' && text[i + 1] === '"') field += text[++i];
    else if (char === '"') quoted = !quoted;
    else if (quoted) field += char;
    else if (char === ',') endField();
    else if (char === '\n') {
      endField();
      rows.push([]);
    } else field += char;
  }
  endField();
  return rows;
}

const oldEntry = {
  date: '2026-01-10',
  diet: false,
  exercise: null,
  exerciseMinutes: 0,
  sleepCategory: '',
  studied: false,
  studyHours: null,
  cheatMeal: true,
  cheatMealDesc: 'Pizza "quatro queijos", com borda',
};

test('entriesToCSV escapa aspas e preenche campos vazios', () => {
  const csv = entriesToCSV([oldEntry]);
  const [header, row] = csv.split('\n');
  assert.equal(header.split(',').length, 12);
  assert.equal(row, '"2026-01-10","Não","","0","","Não","","Sim","Pizza ""quatro queijos"", com borda","","",""');
});

test('entriesToCSV inclui peso e anotação no final, com vírgulas, aspas e quebras de linha', () => {
  const note = 'Treino "pesado", mas rendeu.\nAmanhã: pernas, água\r\ne marmita';
  const csv = entriesToCSV([
    oldEntry,
    { ...oldEntry, date: '2026-01-11', cheatMeal: false, cheatMealDesc: null, weight: 82.4, note },
    { ...oldEntry, date: '2026-01-12', weight: 80 },
  ]);
  const [header, withoutWeight, withNote, roundWeight] = parseCSV(csv);
  assert.deepEqual(header.slice(-4), ['Descrição', 'Peso (kg)', 'Anotação', 'Passos']);
  assert.deepEqual(withoutWeight.slice(-3), ['', '', '']);
  assert.equal(withNote.length, 12);
  assert.deepEqual(withNote.slice(-3), ['82,4', note, '']);
  assert.deepEqual(roundWeight.slice(-3), ['80,0', '', '']);
  assert.equal(parseCSV(csv).length, 4);
});

test('neutralizeFormula põe apóstrofo no texto que a planilha leria como fórmula', () => {
  for (const text of ['=1+1', '+5511999999999', '-2 kg na semana', '@SUM(A1)', '\t=1', '\r=1']) {
    assert.equal(neutralizeFormula(text), `'${text}`);
  }
  for (const text of ['Pizza', ' =1+1', '1+1', "'=já protegido", '', 'a=b']) {
    assert.equal(neutralizeFormula(text), text);
  }
  assert.equal(neutralizeFormula(null), '');
  assert.equal(neutralizeFormula(undefined), '');
  assert.equal(neutralizeFormula(42), '');
});

test('entriesToCSV protege todo texto livre contra fórmulas, sem mexer nos números', () => {
  const csv = entriesToCSV([
    {
      date: '2026-01-13',
      diet: true,
      exercise: '=cmd',
      exerciseMinutes: 45,
      sleepCategory: '+8h',
      studied: true,
      studyHours: '-2h',
      cheatMeal: true,
      cheatMealDesc: '=HYPERLINK("http://exemplo.test","clique")',
      weight: 82.4,
      note: '@lembrete\n=1+1 no meio não é fórmula',
    },
  ]);
  const [, row] = parseCSV(csv);
  assert.deepEqual(row, [
    '2026-01-13',
    'Sim',
    "'=cmd",
    '45',
    "'+8h",
    'Sim',
    "'-2h",
    'Sim',
    '\'=HYPERLINK("http://exemplo.test","clique")',
    '82,4',
    "'@lembrete\n=1+1 no meio não é fórmula",
    '',
  ]);
});

test('entriesToCSV traz os passos do dia na última coluna', () => {
  const steps = { '2026-01-10': { count: 8240, source: 'health-connect' }, '2026-01-12': { count: 0 } };
  const csv = entriesToCSV([oldEntry, { ...oldEntry, date: '2026-01-11' }, { ...oldEntry, date: '2026-01-12' }], steps);
  const [header, ...rows] = parseCSV(csv);
  assert.equal(header.at(-1), 'Passos');
  assert.deepEqual(
    rows.map((row) => row.at(-1)),
    ['8240', '', '0'],
  );
});

test('entriesToCSV: as colunas dos batimentos vêm depois de todas e só quando há algum', () => {
  const heart = {
    '2026-01-10': { avg: 72, min: 50, max: 140, maxAt: '18:42' },
    '2026-02-01': { avg: 80, min: 60, max: 120 },
  };
  const [header, first, second] = parseCSV(
    entriesToCSV([oldEntry, { ...oldEntry, date: '2026-01-11' }], { '2026-01-10': { count: 8240 } }, heart),
  );
  assert.deepEqual(header.slice(-4), ['Passos', 'Batimentos (média)', 'Batimentos (pico)', 'Hora do pico']);
  assert.deepEqual(first.slice(-4), ['8240', '72', '140', '18:42']);
  assert.deepEqual(second.slice(-4), ['', '', '', '']);
  // Nenhum dos dias exportados tem batimentos: o arquivo é o mesmo de antes.
  const other = [{ ...oldEntry, date: '2026-01-11' }];
  assert.equal(entriesToCSV(other, {}, heart), entriesToCSV(other, {}));
});

test('csvFileText põe o BOM na frente, para o Excel reconhecer o UTF-8', () => {
  const text = csvFileText('"Data"\n"2026-12-22"');
  assert.equal(text.charCodeAt(0), 0xfeff);
  assert.equal(text.slice(1), '"Data"\n"2026-12-22"');
  assert.deepEqual([...new TextEncoder().encode(text).subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.match(CSV_MIME, /^text\/csv;charset=utf-8/);
});
