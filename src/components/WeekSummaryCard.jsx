import { CalendarCheck, Check, Footprints, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { cx } from '../lib/cx.js';
import { formatDayMonth } from '../lib/dates.js';
import { WEEK_SUMMARY_DISMISSED_KEY, buildWeekSummary } from '../lib/week-summary.js';
import { useSettings } from './settings-context.js';
import { useSteps } from './steps-context.js';
import { BODY, HABITS } from './theme.js';
import { Card } from './ui.jsx';

const ROW_STYLES = {
  weight: BODY,
  diet: HABITS.diet,
  exercise: HABITS.exercise,
  sleep: HABITS.sleep,
  cheat: HABITS.cheat,
  steps: { ...HABITS.exercise, Icon: Footprints },
};

const readDismissed = () => {
  try {
    return localStorage.getItem(WEEK_SUMMARY_DISMISSED_KEY);
  } catch {
    return null; // armazenamento bloqueado (modo privado): o resumo só some até recarregar
  }
};

function Row({ row }) {
  const { Icon, badge } = ROW_STYLES[row.id];
  const aside = row.change ? `${row.change.text} desde ${formatDayMonth(row.change.since)}` : null;
  return (
    <li className="flex items-center gap-3 py-2.5" data-week-row={row.id}>
      <span className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-xl', badge)}>
        <Icon size={16} strokeWidth={2.2} aria-hidden />
      </span>
      <span className="min-w-0 flex-1 text-sm font-medium text-zinc-300">{row.label}</span>
      <span className="shrink-0 text-right leading-tight">
        <span className="flex items-center justify-end gap-1 text-sm font-bold tabular-nums text-zinc-100">
          {row.reached && (
            <>
              <Check size={14} strokeWidth={3} className="text-gold-300" aria-hidden />
              <span className="sr-only">Dentro da meta: </span>
            </>
          )}
          {row.value}
        </span>
        {(aside || row.previous) && (
          <span className="block text-xs tabular-nums text-zinc-400">{aside ?? `antes: ${row.previous}`}</span>
        )}
      </span>
    </li>
  );
}

// Resumo da semana no Registrar, no dia da pesagem (as regras estão em lib/week-summary.js).
// Aparece só em "hoje", some ao ser dispensado e volta na semana seguinte.
export default function WeekSummaryCard({ entriesByDate, today }) {
  const titleId = useId();
  const settings = useSettings();
  const { steps } = useSteps();
  const [dismissed, setDismissed] = useState(readDismissed);
  const summary = useMemo(
    () => buildWeekSummary({ entriesByDate, steps, settings, today }),
    [entriesByDate, steps, settings, today],
  );
  if (!summary || dismissed === today) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(WEEK_SUMMARY_DISMISSED_KEY, today);
    } catch {
      // idem
    }
    setDismissed(today);
    // O cartão some: o foco vai para o título do dia, em vez de se perder no início da página.
    document.querySelector('form [data-page-title]')?.focus({ preventScroll: true });
  };

  return (
    <Card aria-labelledby={titleId} data-week-summary className="motion-safe:animate-fade-up">
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gold-400/15 text-gold-300">
          <CalendarCheck size={20} strokeWidth={2.2} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="font-bold leading-tight text-zinc-100">
            Resumo da semana
          </h2>
          <p className="mt-0.5 text-sm text-zinc-400">
            {formatDayMonth(summary.from)} a {formatDayMonth(summary.to)} · {summary.recorded} de 7 dias registrados
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dispensar o resumo desta semana"
          title="Dispensar"
          className="-mr-1.5 -mt-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/6 hover:text-zinc-200 motion-reduce:transition-none"
        >
          <X size={16} strokeWidth={2.4} aria-hidden />
        </button>
      </div>
      <ul className="mt-2 divide-y divide-white/6">
        {summary.rows.map((row) => (
          <Row key={row.id} row={row} />
        ))}
      </ul>
    </Card>
  );
}
