// O que o widget Semana do app Android recebe além da sequência e da meta de passos: os dias
// recentes com registro e, em cada um, só se a dieta foi cumprida. Peso, anotações, fotos e o
// registro privado nunca entram aqui.
import { addDays, isISODate } from './dates.js';

// Hoje e os 13 dias anteriores: cobre a semana corrente inteira (domingo a sábado) e sobra para a
// virada da semana com o app fechado.
export const WIDGET_DAYS_WINDOW = 14;

// { 'AAAA-MM-DD': boolean } dos dias com registro entre `today` e os `window - 1` anteriores, em
// ordem (true = dieta cumprida). Com dois registros no mesmo dia, vale o último da lista, como no app.
export function recentDietDays(entries, today, window = WIDGET_DAYS_WINDOW) {
  if (!isISODate(today) || !Array.isArray(entries)) return {};
  const from = addDays(today, -(window - 1));
  const days = new Map();
  for (const entry of entries) {
    if (isISODate(entry?.date) && entry.date >= from && entry.date <= today) days.set(entry.date, entry.diet === true);
  }
  return Object.fromEntries([...days].sort(([a], [b]) => (a < b ? -1 : 1)));
}
