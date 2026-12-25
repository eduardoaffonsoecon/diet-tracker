// O ritmo das fotos de progresso: uma vez a cada duas semanas, no dia da pesagem (settings.weighInDay),
// para o peso, as medidas e as fotos saírem juntos. Fora desse dia o app não convida; quem quiser ainda
// pode tirar uma foto extra.
//
// Só faz contas com datas (AAAA-MM-DD): não lê o acervo de fotos (lib/photos.js).
import { addDays } from './dates.js';
import { lastWeighInDate, nextWeighInDate } from './weighin.js';

export const PHOTO_INTERVAL_DAYS = 14;

// O próximo dia de fotos depois de `last`: o dia de pesagem mais perto de duas semanas à frente.
// Fotos fora do dia de pesagem não tiram as próximas do ritmo (ficam de 11 a 17 dias depois).
export function nextPhotoDate(last, weighInDay) {
  const target = addDays(last, PHOTO_INTERVAL_DAYS);
  const after = nextWeighInDate(target, weighInDay);
  return after > addDays(target, 3) ? lastWeighInDate(target, weighInDay) : after;
}

// As fotos vistas de `date`. `dates`: os dias com alguma foto, em qualquer ordem.
// - due: `date` pede fotos (nunca houve uma antes, ou já passaram as duas semanas);
// - next: o próximo dia de fotos, ou null quando não há nenhuma por perto.
// Um dia do passado com fotos tiradas até duas semanas depois dele não pede nada.
export function photoPlan(dates, date, weighInDay) {
  const later = dates.reduce((min, day) => (day > date && (!min || day < min) ? day : min), null);
  if (later && later <= addDays(date, PHOTO_INTERVAL_DAYS)) return { due: false, next: later };
  const last = dates.reduce((max, day) => (day < date && (!max || day > max) ? day : max), null);
  if (!last) return { due: true, next: null };
  const next = nextPhotoDate(last, weighInDay);
  return { due: date >= next, next };
}

// A partir de que dia o lembrete de registro fala das fotos: o próximo dia delas. Quem nunca tirou uma é
// convidado só no dia da pesagem.
export function photoReminderDate(dates, today, weighInDay) {
  if (!dates.length) return nextWeighInDate(today, weighInDay);
  return nextPhotoDate(
    dates.reduce((max, day) => (day > max ? day : max)),
    weighInDay,
  );
}
