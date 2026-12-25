import { habitColumns } from './habits.js';
import { stepsOf } from './steps.js';
import { formatWeight, hasWeight } from './weight.js';

const HEADERS = ['Data', 'Dieta', 'Exercício', 'Minutos', 'Sono', 'Estudou', 'Horas Estudo', 'Cheat Meal', 'Descrição'];
// Campos opcionais que vieram depois: ficam no final, para não deslocar as colunas antigas.
HEADERS.push('Peso (kg)', 'Anotação', 'Passos');
// Só entra quando algum dia exportado tem batimentos: sem eles, o arquivo continua igual ao de sempre.
const HEART_HEADERS = ['Batimentos (média)', 'Batimentos (pico)', 'Hora do pico'];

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

// `steps`: passos por dia ({ 'AAAA-MM-DD': { count } }); `heart`: batimentos por dia ({ avg, max, maxAt }), em bpm.
// Dia sem o dado fica com a coluna vazia. `habits`: os hábitos personalizados dos ajustes
// (lib/habits.js); cada um que tiver algum valor nos dias exportados ganha uma coluna, no fim.
export function entriesToCSV(entries, steps = {}, heart = {}, habits = {}) {
  const beats = (e) => {
    const day = heart?.[e.date];
    return [day?.avg ?? '', day?.max ?? '', day?.maxAt ?? ''];
  };
  const withHeart = entries.some((e) => heart?.[e.date]);
  const custom = habitColumns(habits, entries);
  const headers = [
    ...HEADERS,
    ...(withHeart ? HEART_HEADERS : []),
    ...custom.map((column) => neutralizeFormula(column.header)),
  ];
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
    ...(withHeart ? beats(e) : []),
    ...custom.map((column) => column.value(e)),
  ]);
  return [headers, ...rows].map((row) => row.map(quote).join(',')).join('\n');
}

// O texto e o tipo do arquivo CSV. O BOM no início faz o Excel reconhecer o UTF-8 e exibir os
// acentos corretamente. Quem entrega o arquivo (download no navegador, folha de compartilhamento
// no app Android) é a tela que exporta.
export const CSV_MIME = 'text/csv;charset=utf-8;';
export const csvFileText = (content) => `\uFEFF${content}`;
