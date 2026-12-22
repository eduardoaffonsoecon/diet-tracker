import { useMemo, useState } from 'react';
import { hasWeight } from '../lib/weight.js';
import {
  WEIGH_IN_DISMISSED_KEY,
  WEIGH_IN_WEEKDAYS,
  describeNextWeighIn,
  isWeighInDay,
  lateWeighIn,
  missedWeighIn,
  normalizeWeighInDay,
  weightFieldPlacement,
} from '../lib/weighin.js';
import { useSettings } from './settings-context.js';

const readDismissed = () => {
  try {
    return localStorage.getItem(WEIGH_IN_DISMISSED_KEY);
  } catch {
    return null; // armazenamento bloqueado (modo privado): o lembrete só some até recarregar
  }
};

const writeDismissed = (date) => {
  try {
    localStorage.setItem(WEIGH_IN_DISMISSED_KEY, date);
  } catch {
    // idem
  }
};

// Pesagem semanal no formulário de um dia (EntryForm): onde fica o campo de peso, o lembrete de
// pesagem atrasada e a próxima pesagem. As regras estão em lib/weighin.js; aqui fica só o estado
// da tela.
//
// `weight`: texto do campo; `savedWeight`: texto do peso já gravado no dia ('' se não houver).
// Devolve:
// - placement: 'featured' (cartão de pesagem, no topo), 'inline' (em "Corpo e notas") ou 'hidden';
// - weekday: o dia da pesagem ({ day, name, on, every });
// - featuredDay: a data do formulário é dia de pesagem;
// - catchUp: { date, weekday } quando cabe o lembrete "Você não se pesou no domingo" (só hoje,
//   por 2 dias, e até ser dispensado); senão null;
// - next: a próxima pesagem ({ label, spoken }), vista de hoje;
// - focus: o campo acabou de ser aberto por um toque e deve receber o foco;
// - reveal(), dismiss(): ações do link e do lembrete (abrir o campo) e do botão de dispensar.
export function useWeighIn({ date, today, weight, savedWeight, entriesByDate }) {
  const weighInDay = normalizeWeighInDay(useSettings().weighInDay);
  const [revealed, setRevealed] = useState(false);
  const [dismissed, setDismissed] = useState(readDismissed);
  // Um campo que já apareceu não some enquanto o dia está aberto (ex.: ao apagar o peso gravado).
  const [shown, setShown] = useState(false);
  const hasValue = Boolean(weight) || Boolean(savedWeight);
  if (hasValue && !shown) setShown(true);

  const featuredDay = isWeighInDay(date, weighInDay);
  // O dia de pesagem passou sem peso há até 2 dias: o peso deste dia vale pela pesagem da semana
  // e fica em destaque, antes e depois de salvar.
  const late = lateWeighIn(date, weighInDay, entriesByDate) !== null;
  const placement = weightFieldPlacement({ weighInDay: featuredDay, late, hasValue: hasValue || shown, revealed });
  const weekday = WEIGH_IN_WEEKDAYS[weighInDay];

  const missed = useMemo(
    () => (date === today ? missedWeighIn(date, weighInDay, entriesByDate) : null),
    [date, today, weighInDay, entriesByDate],
  );
  const catchUp = placement === 'hidden' && missed && missed !== dismissed ? { date: missed, weekday } : null;
  const next = useMemo(
    () => describeNextWeighIn(today, weighInDay, hasWeight(entriesByDate.get(today))),
    [today, weighInDay, entriesByDate],
  );

  return {
    placement,
    weekday,
    featuredDay,
    catchUp,
    next,
    focus: revealed,
    reveal: () => setRevealed(true),
    dismiss: () => {
      if (!missed) return;
      writeDismissed(missed);
      setDismissed(missed);
    },
  };
}
