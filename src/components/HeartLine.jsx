import { ChevronRight } from 'lucide-react';
import { Suspense, lazy, useState } from 'react';
import { useSteps } from './steps-context.js';
import { HEART } from './theme.js';

const HeartDayDialog = lazy(() => import('./HeartDay.jsx').then((module) => ({ default: module.HeartDayDialog })));

// "72 bpm em média hoje · pico de 138 às 18:42": os batimentos do dia no cartão de passos do Registrar. Só
// aparece quando o relógio mediu alguma coisa nesse dia. O toque abre o dia hora a hora (HeartDay.jsx).
export default function HeartLine({ date, today }) {
  const day = useSteps().heart[date];
  const [open, setOpen] = useState(false);
  if (!day) return null;
  return (
    <>
      <button
        type="button"
        data-heart-line
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="relative -mx-2 -mb-1.5 flex min-h-9 items-center gap-1.5 rounded-xl px-2 text-left text-xs text-zinc-400 hover:bg-white/5"
      >
        <HEART.Icon size={13} strokeWidth={2.4} className={HEART.text} aria-hidden />
        <span>
          <span className="font-semibold tabular-nums text-zinc-200">{day.avg} bpm</span> em média
          {date === today && ' hoje'} · pico de{' '}
          <span className="font-semibold tabular-nums text-zinc-200">{day.max}</span>
          {day.maxAt && ` às ${day.maxAt}`}
        </span>
        <ChevronRight size={14} strokeWidth={2.4} className="shrink-0 text-zinc-500" aria-hidden />
      </button>
      {open && (
        <Suspense fallback={null}>
          <HeartDayDialog date={date} today={today} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
