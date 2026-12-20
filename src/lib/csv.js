import { stepsOf } from './steps.js';
import { formatWeight, hasWeight } from './weight.js';

const HEADERS = ['Data', 'Dieta', 'Exercício', 'Minutos', 'Sono', 'Estudou', 'Horas Estudo', 'Cheat Meal', 'Descrição'];
// Campos opcionais que vieram depois: ficam no final, para não deslocar as colunas antigas.
HEADERS.push('Peso (kg)', 'Anotação', 'Passos');

const yesNo = (value) => (value ? 'Sim' : 'Não');

// Texto livre que começa com = + - @ (ou tab/CR) vira fórmula no Excel e no Google Planilhas:
// "=HYPERLINK(...)" numa anotação seria executado ao abrir o arquivo. O apóstrofo no início faz a
// planilha tratar o valor como texto. Só para texto: números (peso, minutos) não passam por aqui.
const FORMULA_START = /^[=+\-@\t\r]/;
export const neutralizeFormula = (value) => {
  const text = typeof value === 'string' ? value : '';
  return FORMULA_START.test(text) ? `'${text}` : text;
};

// Aspas dentro do texto são duplicadas, como manda o formato CSV.
// Como todo campo vai entre aspas, vírgulas e quebras de linha (comuns nas anotações) ficam no campo.
const quote = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

// `steps`: passos por dia ({ 'AAAA-MM-DD': { count } }); dia sem passos fica com a coluna vazia.
export function entriesToCSV(entries, steps = {}) {
  const rows = entries.map((e) => [
    e.date,
    yesNo(e.diet),
    neutralizeFormula(e.exercise),
    e.exerciseMinutes || 0,
    neutralizeFormula(e.sleepCategory),
    yesNo(e.studied),
    neutralizeFormula(e.studyHours),
    yesNo(e.cheatMeal),
    neutralizeFormula(e.cheatMealDesc),
    hasWeight(e) ? formatWeight(e.weight) : '',
    neutralizeFormula(e.note),
    stepsOf(steps, e.date) ?? '',
  ]);
  return [HEADERS, ...rows].map((row) => row.map(quote).join(',')).join('\n');
}

// O BOM no início faz o Excel reconhecer o UTF-8 e exibir os acentos corretamente.
export function downloadCSV(filename, content) {
  const blob = new Blob(['﻿' + content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
