// Datas dos registros são strings locais no formato AAAA-MM-DD.
// Nunca usar toISOString() para obter "hoje": ele converte para UTC e,
// no horário de Brasília, vira o dia seguinte a partir das 21h.

const pad = (n) => String(n).padStart(2, '0');

export const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const todayISO = () => toISODate(new Date());

// O carimbo `a` (ISO) é posterior a `b`? Falso se faltar algum dos dois.
export const isNewer = (a, b) => Date.parse(a) > Date.parse(b);

// "AAAA-MM-DD" de um dia que existe no calendário (rejeita 2026-02-30).
export const isISODate = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

// Meio-dia evita que fuso ou horário de verão empurrem a data para o dia vizinho.
export const parseISODate = (s) => new Date(`${s}T12:00:00`);

export const addDays = (s, days) => {
  const d = parseISODate(s);
  d.setDate(d.getDate() + days);
  return toISODate(d);
};

// Semanas começam no domingo.
export const startOfWeek = (s) => {
  const d = parseISODate(s);
  d.setDate(d.getDate() - d.getDay());
  return toISODate(d);
};

export const formatDayMonth = (s) => parseISODate(s).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

export const formatFull = (s) => parseISODate(s).toLocaleDateString('pt-BR');

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// "Segunda-feira"
export const formatWeekdayName = (s) => capitalize(parseISODate(s).toLocaleDateString('pt-BR', { weekday: 'long' }));

// "12 de outubro" (com o ano quando não é o ano corrente)
// O ano só aparece quando não é o de hoje: um prazo em "30/12", visto em janeiro, seria ambíguo.
export const formatDayMonthYear = (s, today = todayISO()) =>
  s.slice(0, 4) === today.slice(0, 4) ? formatDayMonth(s) : `${formatDayMonth(s)}/${s.slice(0, 4)}`;

export const formatDayMonthLong = (s, today = todayISO()) =>
  parseISODate(s).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    ...(s.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }),
  });

// "Outubro de 2026"
export const formatMonth = (s) =>
  capitalize(parseISODate(s).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));

export const relativeDayLabel = (s, today = todayISO()) => {
  if (s === today) return 'Hoje';
  if (s === addDays(today, -1)) return 'Ontem';
  return null;
};
