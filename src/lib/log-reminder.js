// Lembrete diário de registro ("Como foi seu dia? 📝"), agendado pelo app Android no horário dos
// ajustes (settings.logReminder). Na hora do lembrete, o app não avisa se o dia já foi registrado:
// a interface manda ao Android os dias recentes com registro (loggedDays) depois de cada carga e
// de cada gravação, e o Android também confere o registro de hoje direto na nuvem.
import { addDays, isISODate } from './dates.js';
import { normalizeTime } from '../native/plan.js';

// Dias mandados ao app Android: hoje e os 13 anteriores (o lembrete só olha hoje, mas uma
// margem cobre a virada do dia e o fuso).
export const LOGGED_DAYS_WINDOW = 14;

// Datas (AAAA-MM-DD) com registro entre `today` e os `window - 1` dias anteriores, em ordem.
export function loggedDays(entries, today, window = LOGGED_DAYS_WINDOW) {
  if (!isISODate(today) || !Array.isArray(entries)) return [];
  const from = addDays(today, -(window - 1));
  const days = new Set();
  for (const entry of entries) {
    if (isISODate(entry?.date) && entry.date >= from && entry.date <= today) days.add(entry.date);
  }
  return [...days].sort();
}

// Próximo lembrete (Date), estritamente depois de `now`, ou null se estiver desligado ou com
// horário inválido. Com o dia de hoje já registrado (`loggedToday`), o de hoje não aparece: o
// próximo é amanhã.
export function nextLogReminder(plan, now = new Date(), { loggedToday = false } = {}) {
  const time = normalizeTime(plan?.time);
  if (!plan?.enabled || !time) return null;
  const [hours, minutes] = time.split(':').map(Number);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes);
  if (today > now && !loggedToday) return today;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hours, minutes);
}
