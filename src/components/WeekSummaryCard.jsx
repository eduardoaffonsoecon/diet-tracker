import { CalendarCheck, Check, ChevronDown, Footprints, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { cx } from '../lib/cx.js';
import { formatDayMonth } from '../lib/dates.js';
import { WEEK_SUMMARY_DISMISSED_KEY, buildWeekSummary } from '../lib/week-summary.js';
import { useSettings } from './settings-context.js';
import { useSteps } from './steps-context.js';
import { BODY, HABITS, HEART } from './theme.js';
import { Card } from './ui.jsx';

const ROW_STYLES = {
  weight: BODY,
  diet: HABITS.diet,
  exercise: HABITS.exercise,
  sleep: HABITS.sleep,
  cheat: HABITS.cheat,
  steps: { ...HABITS.exercise, Icon: Footprints },
  slept: HABITS.sleep,
  heart: HEART,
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
// Aparece só em "hoje", some ao ser dispensado e volta na semana seguinte. Vem recolhido, com o
// essencial em uma linha: no dia da pesagem, o campo de peso logo abaixo continua à vista.
export default function WeekSummaryCard({ entriesByDate, today }) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const settings = useSettings();
  const { steps, heart, sleep } = useSteps();
  const [dismissed, setDismissed] = useState(readDismissed);
  const summary = useMemo(
    () => buildWeekSummary({ entriesByDate, steps, heart, sleep, settings, today }),
    [entriesByDate, steps, heart, sleep, settings, today],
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

  const text = (id) => summary.rows.find((row) => row.id === id).value;
  return (
    <Card aria-label="Resumo da semana" data-week-summary className="p-3! motion-safe:animate-fade-up">
      <div className="flex items-center gap-1">
        <h2 className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls={listId}
            className="flex w-full items-center gap-3 rounded-2xl p-1 text-left transition-colors hover:bg-white/4 motion-reduce:transition-none"
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gold-400/15 text-gold-300">
              <CalendarCheck size={20} strokeWidth={2.2} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold leading-tight text-zinc-100">Resumo da semana</span>
              <span className={`mt-0.5 block text-sm font-normal text-zinc-400 ${open ? 'leading-snug' : 'truncate'}`}>
                {open
                  ? `${formatDayMonth(summary.from)} a ${formatDayMonth(summary.to)} · ${summary.recorded}/7 registrados`
                  : `Dieta: ${text('diet')}`}
              </span>
            </span>
            <ChevronDown
              size={18}
              strokeWidth={2.4}
              aria-hidden
              className={cx(
                'shrink-0 text-zinc-400 transition-transform duration-300 motion-reduce:transition-none',
                open && 'rotate-180',
              )}
            />
          </button>
        </h2>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dispensar o resumo desta semana"
          title="Dispensar"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/6 hover:text-zinc-200 motion-reduce:transition-none"
        >
          <X size={16} strokeWidth={2.4} aria-hidden />
        </button>
      </div>
      <ul id={listId} hidden={!open} className="mt-1 divide-y divide-white/6 px-1">
        {summary.rows.map((row) => (
          <Row key={row.id} row={row} />
        ))}
      </ul>
    </Card>
  );
}
