// Plano de caminhada: dias da semana e cálculo do próximo lembrete (o mesmo do app Android,
// em android/.../walk/WalkPlan.kt: o próximo horário estritamente depois de agora).
import { normalizeTime } from '../native/plan.js';

// 0 = domingo … 6 = sábado, como em Date.getDay() e no contrato de src/native/index.js.
export const WALK_WEEKDAYS = [
  { day: 0, initial: 'D', short: 'domingo', name: 'domingo' },
  { day: 1, initial: 'S', short: 'segunda', name: 'segunda-feira' },
  { day: 2, initial: 'T', short: 'terça', name: 'terça-feira' },
  { day: 3, initial: 'Q', short: 'quarta', name: 'quarta-feira' },
  { day: 4, initial: 'Q', short: 'quinta', name: 'quinta-feira' },
  { day: 5, initial: 'S', short: 'sexta', name: 'sexta-feira' },
  { day: 6, initial: 'S', short: 'sábado', name: 'sábado' },
];

const DAY_MS = 86_400_000;
const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

// Próximo lembrete do plano (Date), estritamente depois de `now`, ou null se o plano estiver
// desligado, sem dias ou com horário inválido. `skipToday`: o lembrete de hoje não conta (ex.: a
// meta de passos já foi batida e o plano só avisa abaixo dela).
export function nextReminder(plan, now = new Date(), { skipToday = false } = {}) {
  const time = normalizeTime(plan?.time);
  if (!plan?.enabled || !Array.isArray(plan.days) || plan.days.length === 0 || !time) return null;
  const [hours, minutes] = time.split(':').map(Number);
  for (let offset = 0; offset <= 7; offset++) {
    const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, hours, minutes);
    if (offset === 0 && skipToday) continue;
    if (candidate > now && plan.days.includes(candidate.getDay())) return candidate;
  }
  return null;
}

// Texto do próximo lembrete: { label: 'quarta, 18:00', spoken: 'quarta-feira às 18:00' }, com
// "hoje", "amanhã" e "… que vem" (o mesmo dia da semana de hoje, daqui a 7 dias).
export function describeReminder(date, now = new Date()) {
  const days = Math.round((startOfDay(date) - startOfDay(now)) / DAY_MS);
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const weekday = WALK_WEEKDAYS[date.getDay()];
  if (days === 0) return { label: `hoje, ${time}`, spoken: `hoje às ${time}` };
  if (days === 1) return { label: `amanhã, ${time}`, spoken: `amanhã às ${time}` };
  const suffix = days >= 7 ? ' que vem' : '';
  return { label: `${weekday.short}${suffix}, ${time}`, spoken: `${weekday.name}${suffix} às ${time}` };
}

// "segunda, quarta e sexta"; todos os dias, "todos os dias"; dias úteis, "de segunda a sexta".
export function describeDays(days) {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sorted.length === 7) return 'todos os dias';
  if (sorted.join() === '1,2,3,4,5') return 'de segunda a sexta';
  if (sorted.join() === '0,6') return 'nos fins de semana';
  const names = sorted.map((day) => WALK_WEEKDAYS[day].short);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : (names[0] ?? '');
}
