// Pesagem semanal. O peso não é mais pedido todo dia: o ajuste `weighInDay` (0 = domingo …
// 6 = sábado, padrão domingo) diz em que dia da semana o campo aparece em destaque no formulário.
// Nos outros dias a pesagem continua possível, mas fica atrás de um link.
//
// Tudo aqui é puro e trabalha com datas locais "AAAA-MM-DD" (lib/dates.js): o dia da semana de
// uma data não depende do fuso nem do horário em que o app está aberto.
import { addDays, parseISODate } from './dates.js';
import { dayNumber, hasWeight } from './weight.js';

export const DEFAULT_WEIGH_IN_DAY = 0;
// Depois de um dia de pesagem sem peso, o lembrete "Você não se pesou…" aparece por 2 dias.
export const CATCH_UP_DAYS = 2;
// Dia de pesagem (AAAA-MM-DD) cujo lembrete foi dispensado neste aparelho.
export const WEIGH_IN_DISMISSED_KEY = 'diet-weighin-dismissed';

// `on`: como o dia entra numa frase ("Você não se pesou no domingo"); `every`: "todo domingo".
export const WEIGH_IN_WEEKDAYS = [
  { day: 0, initial: 'D', name: 'domingo', on: 'no domingo', every: 'todo domingo' },
  { day: 1, initial: 'S', name: 'segunda-feira', on: 'na segunda', every: 'toda segunda' },
  { day: 2, initial: 'T', name: 'terça-feira', on: 'na terça', every: 'toda terça' },
  { day: 3, initial: 'Q', name: 'quarta-feira', on: 'na quarta', every: 'toda quarta' },
  { day: 4, initial: 'Q', name: 'quinta-feira', on: 'na quinta', every: 'toda quinta' },
  { day: 5, initial: 'S', name: 'sexta-feira', on: 'na sexta', every: 'toda sexta' },
  { day: 6, initial: 'S', name: 'sábado', on: 'no sábado', every: 'todo sábado' },
];

// Um valor que não é um dia da semana (ajuste ausente, de outra versão ou corrompido) vale domingo.
export const normalizeWeighInDay = (value) =>
  Number.isInteger(value) && value >= 0 && value <= 6 ? value : DEFAULT_WEIGH_IN_DAY;

const weekdayOf = (date) => parseISODate(date).getDay();

export const isWeighInDay = (date, weighInDay) => weekdayOf(date) === normalizeWeighInDay(weighInDay);

// O dia de pesagem mais recente até `date` (a própria data, quando ela é dia de pesagem).
export function lastWeighInDate(date, weighInDay) {
  return addDays(date, -((weekdayOf(date) - normalizeWeighInDay(weighInDay) + 7) % 7));
}

// O próximo dia de pesagem a partir de `date`. A própria data conta, a menos que `after` seja true.
export function nextWeighInDate(date, weighInDay, { after = false } = {}) {
  const ahead = (normalizeWeighInDay(weighInDay) - weekdayOf(date) + 7) % 7;
  return addDays(date, ahead === 0 && after ? 7 : ahead);
}

// `date` cai 1 ou 2 dias depois de um dia de pesagem que ficou sem peso, e não houve pesagem
// entre esse dia e a véspera de `date`: um peso em `date` vale pela pesagem da semana.
// Devolve a data do dia de pesagem perdido, ou null.
// `entriesByDate`: Map de data → registro.
export function lateWeighIn(date, weighInDay, entriesByDate) {
  const missed = lastWeighInDate(date, weighInDay);
  const late = dayNumber(date) - dayNumber(missed);
  if (late < 1 || late > CATCH_UP_DAYS) return null;
  for (let day = missed; day < date; day = addDays(day, 1)) {
    if (hasWeight(entriesByDate.get(day))) return null;
  }
  return missed;
}

// Pesagem atrasada que ainda vale lembrar: a de lateWeighIn, enquanto `date` também está sem
// peso. Só para quem já registrou algum peso antes: quem não acompanha o peso não é lembrado de
// uma pesagem que nunca fez. Devolve a data do dia de pesagem perdido, ou null.
export function missedWeighIn(date, weighInDay, entriesByDate) {
  const missed = lateWeighIn(date, weighInDay, entriesByDate);
  if (!missed || hasWeight(entriesByDate.get(date))) return null;
  for (const entry of entriesByDate.values()) {
    if (hasWeight(entry) && entry.date < missed) return missed;
  }
  return null;
}

// Onde fica o campo de peso no formulário de um dia:
// - 'featured': em destaque, no topo. É o dia de pesagem, ou o peso do dia vale pela pesagem
//   da semana (`late`: o dia de pesagem ficou sem peso há até 2 dias);
// - 'inline': no cartão "Corpo e notas" (uma pesagem extra, fora do dia de pesagem);
// - 'hidden': só o link "Registrar peso hoje".
// `hasValue`: o dia tem peso (gravado ou digitado); `revealed`: a pessoa pediu o campo, pelo
// link ou pelo lembrete de pesagem atrasada.
export function weightFieldPlacement({ weighInDay, late = false, hasValue, revealed }) {
  if (weighInDay) return 'featured';
  if (!hasValue && !revealed) return 'hidden';
  return late ? 'featured' : 'inline';
}

// Próxima pesagem vista de `today`: hoje, se for dia de pesagem e ainda não houver peso; senão,
// o próximo dia de pesagem. `label` é o texto de "Próxima pesagem: …" e `spoken`, a versão por
// extenso para leitores de tela.
export function describeNextWeighIn(today, weighInDay, weighedToday = false) {
  const date = nextWeighInDate(today, weighInDay, { after: weighedToday });
  const days = dayNumber(date) - dayNumber(today);
  const { name } = WEIGH_IN_WEEKDAYS[normalizeWeighInDay(weighInDay)];
  if (days === 0) return { date, days, label: 'hoje', spoken: `hoje, ${name}` };
  if (days === 1) return { date, days, label: `amanhã, ${name}`, spoken: `amanhã, ${name}` };
  // Hoje já teve pesagem: o mesmo dia da semana, daqui a 7 dias.
  const text = days >= 7 ? `${name} que vem` : name;
  return { date, days, label: text, spoken: text };
}
