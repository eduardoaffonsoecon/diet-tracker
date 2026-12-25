import { useMemo } from 'react';
import { cx } from '../../lib/cx.js';
import { summarizeHabits } from '../../lib/habits.js';
import { CardTitle } from '../report/report-ui.jsx';
import { useSettings } from '../settings-context.js';
import { Card } from '../ui.jsx';
import HabitIcon from './HabitIcon.jsx';
import { HABIT_TONE } from './habit-icons.js';

const days = (n) => `${n} ${n === 1 ? 'dia' : 'dias'}`;
const number = (value) => value.toLocaleString('pt-BR');
// A média com uma casa, a não ser em números grandes (2.769 m, e não 2.769,2 m).
const decimal = (value) => value.toLocaleString('pt-BR', { maximumFractionDigits: value >= 100 ? 0 : 1 });

// Uma linha por hábito: o ícone e o nome, em quantos dias foi cumprido e a barra dessa proporção.
// Numa contagem, "cumprido" é o dia com a meta batida: a linha de baixo diz isso e dá a média por dia.
function HabitLine({ habit }) {
  const share = habit.days ? habit.done / habit.days : 0;
  const count = habit.type === 'count';
  return (
    <li data-habit-summary={habit.id}>
      <div className="flex items-center gap-2.5">
        <span className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-xl', HABIT_TONE.badge)}>
          <HabitIcon icon={habit.icon} size={16} />
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-zinc-100">{habit.name}</span>
        <span className="shrink-0 text-xs text-zinc-400">
          {habit.days === 0 ? (
            'Sem dias no período'
          ) : (
            <>
              <span className="font-bold tabular-nums text-zinc-100">{habit.done}</span> de {days(habit.days)}
            </>
          )}
        </span>
      </div>
      {/* A barra repete o número ao lado: é só um reforço visual. */}
      <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/6">
        <div
          className="h-full rounded-full bg-gold-400 transition-[width] duration-500 motion-reduce:transition-none"
          style={{ width: `${Math.round(share * 100)}%` }}
        />
      </div>
      {count && habit.days > 0 && (
        <p className="mt-1.5 text-xs leading-snug text-zinc-400">
          Dias na meta de {number(habit.goal)}
          {habit.unit ? ` ${habit.unit}` : ''} · média de{' '}
          <span className="font-semibold tabular-nums text-zinc-200">{decimal(habit.average)}</span> por dia
        </p>
      )}
    </li>
  );
}

// Cartão "Meus hábitos" da aba Dia a dia do Relatório: a aderência de cada hábito personalizado
// ativo nos registros do período (as regras estão em summarizeHabits, lib/habits.js). Sem hábito
// nenhum, não aparece.
export default function HabitsReport({ periodEntries }) {
  const { habits } = useSettings();
  const summary = useMemo(() => summarizeHabits(habits, periodEntries), [habits, periodEntries]);
  if (summary.length === 0) return null;
  return (
    <Card data-habits-report>
      <CardTitle>Meus hábitos</CardTitle>
      <ul className="space-y-4">
        {summary.map((habit) => (
          <HabitLine key={habit.id} habit={habit} />
        ))}
      </ul>
    </Card>
  );
}
