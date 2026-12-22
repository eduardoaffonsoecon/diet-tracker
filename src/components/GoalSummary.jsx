import { ChevronRight, Target } from 'lucide-react';
import { useState } from 'react';
import { cx } from '../lib/cx.js';
import { formatWeight } from '../lib/weight.js';
import { remainingLabel } from '../lib/weight-goal.js';
import GoalSheet from './GoalSheet.jsx';
import { useWeightGoal } from './use-weight-goal.js';

const kg = (value) => `${formatWeight(value)} kg`;

// Barra de progresso do ponto de partida até a meta. Decorativa: os números estão no texto.
export function GoalProgress({ value, className }) {
  return (
    <span aria-hidden className={cx('block h-1.5 overflow-hidden rounded-full bg-white/8', className)}>
      <span
        className="block h-full rounded-full bg-linear-to-r from-gold-600 via-gold-400 to-gold-200 transition-[width] duration-500 motion-reduce:transition-none"
        style={{ width: `${Math.round(value * 100)}%` }}
      />
    </span>
  );
}

// Resumo da meta de peso onde a pesagem acontece (cartão de pesagem e campo de peso do formulário):
// a meta, quanto falta e a previsão em uma frase. Tocar abre a folha para editar. Sem meta, vira
// um convite discreto para definir uma.
//
// `entries`: os registros; `draft`: { date, weight } com o texto do campo de peso do formulário,
// para o resumo acompanhar a pesagem que está sendo digitada; onSettingsChange grava os ajustes.
export default function GoalSummary({ entries, today, draft, onSettingsChange, className }) {
  const [editing, setEditing] = useState(false);
  const { goal, hasGoal, points, projection, messages } = useWeightGoal({ entries, today, draft });
  // Sem meta e sem nenhuma pesagem (nem a que está sendo digitada), ainda não há o que convidar.
  if (!onSettingsChange || (!hasGoal && !points.length)) return null;

  const save = (next) => {
    setEditing(false);
    onSettingsChange({ weightGoal: next });
  };
  const sheet = editing && (
    <GoalSheet goal={goal} points={points} today={today} onSave={save} onClose={() => setEditing(false)} />
  );

  if (!hasGoal) {
    return (
      <div className={className} data-goal-summary>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="relative inline-flex items-center gap-1.5 rounded-lg py-1 text-[13px] font-semibold text-gold-300 underline decoration-gold-400/40 underline-offset-4 before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-[''] hover:text-gold-200 hover:decoration-gold-300"
        >
          <Target size={14} strokeWidth={2.4} aria-hidden />
          Definir meta de peso
        </button>
        {sheet}
      </div>
    );
  }

  const remaining = remainingLabel(projection);
  return (
    <div className={className} data-goal-summary>
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="group flex w-full items-center gap-3 rounded-2xl bg-white/4 px-3.5 py-3 text-left ring-1 ring-inset ring-gold-400/15 transition-colors hover:bg-white/6"
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gold-400/12 text-gold-300">
          <Target size={18} strokeWidth={2.2} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
            <span className="font-bold text-zinc-100">
              Meta <span className="tabular-nums">{kg(goal.target)}</span>
            </span>
            {remaining && <span className="text-xs font-semibold tabular-nums text-gold-200">{remaining}</span>}
          </span>
          <GoalProgress value={projection.progress} className="mt-1.5" />
          <span className="mt-1.5 block text-xs leading-snug text-zinc-400">{messages.headline}</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-zinc-600 group-hover:text-zinc-400" aria-hidden />
        <span className="sr-only">. Editar meta</span>
      </button>
      {sheet}
    </div>
  );
}
