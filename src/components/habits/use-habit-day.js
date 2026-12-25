import { useEffect, useEffectEvent, useState } from 'react';
import { clearHabitDraft, readHabitDraft, writeHabitDraft } from '../../lib/habit-draft.js';
import { activeHabits, tapHabit, untapHabit } from '../../lib/habits.js';
import { tap } from '../../lib/haptics.js';
import { useSettings } from '../settings-context.js';

const NONE = Object.freeze({});

// Os hábitos personalizados de um dia no Registrar: os valores e o que cada toque faz.
//
// Quando grava:
// - o dia já tem registro: o toque grava na hora, no próprio registro (onSaveHabits, em App.jsx),
//   pela fila de envio de sempre. Não passa pelo botão de salvar nem mexe nos outros campos do
//   formulário, que continuam como estavam (salvos ou não). Os valores na tela são sempre os do
//   registro: se o servidor recusar a gravação, a tela volta ao que está na nuvem;
// - o dia ainda não tem registro: o toque fica no rascunho do aparelho (lib/habit-draft.js) e sobe
//   junto quando o registro do dia é salvo (forSave). Criar o registro aqui marcaria a dieta e
//   calaria o lembrete do dia. Se o registro do dia chegar por outro caminho (salvo em outro
//   aparelho), o que o rascunho tem e o registro não tem entra nele.
export function useHabitDay({ date, existing, onSaveHabits }) {
  const { habits: definitions } = useSettings();
  const saved = Boolean(existing);
  const [draft, setDraft] = useState(() => (existing ? NONE : (readHabitDraft(date) ?? NONE)));
  const values = saved ? (existing.habits ?? NONE) : draft;

  // O registro do dia existe: o rascunho não é mais preciso. Quase sempre ele já subiu com o
  // registro; o que ainda faltar (o registro veio de outro aparelho) é gravado agora, sem trocar
  // um valor que o registro já tenha.
  const settleDraft = useEffectEvent(() => {
    const pending = readHabitDraft(date);
    if (!pending) return;
    clearHabitDraft(date);
    const missing = Object.entries(pending).filter(([id]) => !(id in values));
    if (missing.length) onSaveHabits?.({ ...values, ...Object.fromEntries(missing) });
  });
  useEffect(() => {
    if (saved) settleDraft();
  }, [saved, date]);

  const apply = (next) => {
    if (saved) return onSaveHabits?.(next);
    setDraft(next);
    writeHabitDraft(date, next);
  };

  return {
    habits: activeHabits(definitions),
    values,
    saved,
    // O "sim ou não" vibra pelo <main> (botão com aria-pressed); a contagem, por aqui.
    tap(habit) {
      if (habit.type === 'count') tap();
      apply(tapHabit(values, habit.id, habit));
    },
    untap(habit) {
      tap();
      apply(untapHabit(values, habit.id, habit));
    },
    // O que entra no salvamento do registro do dia: num dia novo, os toques guardados; num dia já
    // salvo, nada (os hábitos já estão no registro e o formulário não os toca).
    forSave: () => (saved ? {} : { habits: Object.keys(values).length ? values : undefined }),
  };
}
