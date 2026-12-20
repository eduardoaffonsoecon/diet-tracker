import { Check } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { hasExercise } from '../lib/entries.js';
import { useSettings } from './settings-context.js';
import { HABITS } from './theme.js';

// Progresso da meta semanal de exercício, embaixo da faixa da semana.
// Só aparece quando há meta definida em Ajustes (o padrão é sem meta).
export default function WeekGoals({ days, entriesByDate }) {
  const { exerciseDaysPerWeek: goal } = useSettings();
  if (!goal) return null;

  const done = days.filter((day) => hasExercise(entriesByDate.get(day))).length;
  const reached = done >= goal;
  const Icon = HABITS.exercise.Icon;

  return (
    <div className="mt-3 flex items-center gap-2.5 border-t border-white/6 pt-3">
      <span className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-lg', HABITS.exercise.badge)}>
        <Icon size={15} strokeWidth={2.2} aria-hidden />
      </span>
      <p className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-300">
        Exercício na semana
        <span className="sr-only">
          : {done} de {goal} {goal === 1 ? 'dia' : 'dias'}
          {reached && ', meta cumprida'}
        </span>
      </p>
      <span className="flex w-16 shrink-0 gap-1" aria-hidden>
        {Array.from({ length: goal }, (_, i) => (
          <span
            key={i}
            className={cx(
              'h-1.5 flex-1 rounded-full transition-colors duration-300 motion-reduce:transition-none',
              i < done ? 'bg-sky-400' : 'bg-white/10',
            )}
          />
        ))}
      </span>
      <span
        aria-hidden
        className={cx(
          'flex min-w-9 items-center justify-end gap-1 text-sm font-bold tabular-nums',
          reached ? 'text-sky-300' : 'text-zinc-400',
        )}
      >
        {reached && <Check size={14} strokeWidth={3} />}
        {done}/{goal}
      </span>
    </div>
  );
}
