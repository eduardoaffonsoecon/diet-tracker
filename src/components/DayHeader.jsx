import { Flame } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { formatDayMonthLong, formatWeekdayName, relativeDayLabel } from '../lib/dates.js';
import { dayPhrase, dayProgress } from '../lib/day-progress.js';
import DayRing from './DayRing.jsx';

// Estado do registro, só para leitores de tela (e para os testes): o anel mostra o mesmo com um
// check, um ponto ou o número de hábitos.
const STATUS_TEXT = {
  new: 'Novo registro',
  dirty: 'Alterações não salvas',
  filled: 'Dados do Samsung Health ainda não salvos',
  saved: 'Registro salvo',
};

// Cabeçalho do dia, no alto do formulário da aba Registrar: a data, o título ("Hoje", "Ontem" ou o
// dia da semana), uma linha com o progresso ("3 de 4 hábitos hoje", "Dia completo") e a sequência
// na dieta, e o anel do dia à direita.
// `arcs`: os hábitos do dia (lib/day-progress.js). `streak`: dias seguidos na dieta (0 esconde a
// chama); `streakUp`: o último salvamento aumentou a sequência, e a chama comemora.
// `celebrate`: o registro acabou de ser salvo (o anel fecha).
export default function DayHeader({ date, today, arcs, status, streak = 0, streakUp = false, celebrate = false }) {
  const label = relativeDayLabel(date, today);
  const progress = dayProgress(arcs);

  return (
    <div className="flex items-center justify-between gap-3 px-1 pt-1.5" data-day-header>
      <div className="min-w-0">
        <p className="truncate text-xs font-medium leading-4 text-zinc-400">
          {label ? `${formatWeekdayName(date)}, ${formatDayMonthLong(date)}` : formatDayMonthLong(date)}
        </p>
        <h2
          tabIndex={-1}
          data-page-title
          className="text-2xl font-extrabold leading-[1.875rem] tracking-tight text-zinc-50 outline-hidden"
        >
          {label ?? formatWeekdayName(date)}
        </h2>
        <p className="flex items-center gap-x-1.5 whitespace-nowrap text-[13px] font-semibold leading-5">
          <span className={cx('truncate', progress.complete ? 'text-gold-300' : 'text-zinc-300')} data-day-progress>
            {dayPhrase(progress, date === today)}
          </span>
          {streak > 0 && (
            <>
              <span aria-hidden className="text-zinc-600">
                ·
              </span>
              <span className="flex shrink-0 items-center gap-1 text-gold-300">
                <Flame
                  size={13}
                  strokeWidth={2.4}
                  aria-hidden
                  className={cx('shrink-0', celebrate && streakUp && 'motion-safe:animate-flame')}
                />
                <span data-streak>
                  {streak} {streak === 1 ? 'dia' : 'dias'}
                  <span className="max-[359px]:sr-only"> na dieta</span>
                </span>
              </span>
            </>
          )}
        </p>
        <p className="sr-only">{STATUS_TEXT[status]}</p>
      </div>
      <DayRing arcs={arcs} status={status} celebrate={celebrate && status === 'saved'} />
    </div>
  );
}
