import assert from 'node:assert/strict';
import { test } from 'node:test';
import { entriesToCSV } from './csv.js';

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
  assert.equal(header.split(',').length, 11);
  assert.equal(row, '"2026-01-10","Não","","0","","Não","","Sim","Pizza ""quatro queijos"", com borda","",""');
});

test('entriesToCSV inclui peso e anotação no final, com vírgulas, aspas e quebras de linha', () => {
  const note = 'Treino "pesado", mas rendeu.\nAmanhã: pernas, água\r\ne marmita';
  const csv = entriesToCSV([
    oldEntry,
    { ...oldEntry, date: '2026-01-11', cheatMeal: false, cheatMealDesc: null, weight: 82.4, note },
    { ...oldEntry, date: '2026-01-12', weight: 80 },
  ]);
  const [header, withoutWeight, withNote, roundWeight] = parseCSV(csv);
  assert.deepEqual(header.slice(-3), ['Descrição', 'Peso (kg)', 'Anotação']);
  assert.deepEqual(withoutWeight.slice(-2), ['', '']);
  assert.equal(withNote.length, 11);
  assert.deepEqual(withNote.slice(-2), ['82,4', note]);
  assert.deepEqual(roundWeight.slice(-2), ['80,0', '']);
  assert.equal(parseCSV(csv).length, 4);
});
