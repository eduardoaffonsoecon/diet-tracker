// Toques nos hábitos personalizados de um dia que ainda não tem registro.
//
// Num dia já salvo, o toque grava na hora, no próprio registro (lib/habits.js). Num dia sem registro
// não há onde gravar: criar o registro ali marcaria a dieta e calaria o lembrete do dia. Então o
// toque fica guardado aqui, só neste aparelho, e sobe junto quando o registro do dia é salvo. Assim
// ele não se perde se o app fechar no meio do dia.
//
// É um rascunho, não um dado: vale para os dias mais recentes e some assim que o dia tem registro.
import { isISODate } from './dates.js';
import { normalizeHabitValues } from './habits.js';

export const HABIT_DRAFT_KEY = 'diet-habit-draft';
// Dias guardados (os mais recentes): um rascunho mais velho que isso já não volta para a tela.
export const HABIT_DRAFT_DAYS = 7;

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

function readAll(storage) {
  try {
    const raw = JSON.parse(storage?.getItem(HABIT_DRAFT_KEY) ?? 'null');
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const drafts = {};
    for (const [date, values] of Object.entries(raw)) {
      const valid = isISODate(date) ? normalizeHabitValues(values) : null;
      if (valid) drafts[date] = valid;
    }
    return drafts;
  } catch {
    return {}; // armazenamento bloqueado ou texto estragado: sem rascunho
  }
}

function writeAll(storage, drafts) {
  const dates = Object.keys(drafts).sort().slice(-HABIT_DRAFT_DAYS);
  try {
    if (dates.length) {
      storage?.setItem(HABIT_DRAFT_KEY, JSON.stringify(Object.fromEntries(dates.map((date) => [date, drafts[date]]))));
    } else storage?.removeItem(HABIT_DRAFT_KEY);
  } catch {
    // Sem armazenamento: o toque vale enquanto o formulário estiver aberto.
  }
}

// Os valores guardados para o dia ({ [id]: valor }), ou null.
export const readHabitDraft = (date, storage = defaultStorage()) => readAll(storage)[date] ?? null;

// Guarda os valores do dia; sem nenhum valor, apaga o rascunho dele.
export function writeHabitDraft(date, values, storage = defaultStorage()) {
  if (!isISODate(date)) return;
  const drafts = readAll(storage);
  const valid = normalizeHabitValues(values);
  if (valid) drafts[date] = valid;
  else if (!(date in drafts)) return;
  else delete drafts[date];
  writeAll(storage, drafts);
}

export const clearHabitDraft = (date, storage = defaultStorage()) => writeHabitDraft(date, null, storage);
