import { Camera, Lock, Share2, UtensilsCrossed } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { formatDayMonthLong, formatMonth, formatWeekdayName, relativeDayLabel } from '../../lib/dates.js';
import { MEAL_KIND_LABELS, dayIsFull, formatMealCount, mealLabel, mealTime } from '../../lib/meals.js';
import { formatBytes } from '../../lib/photos.js';
import DrivePlace from '../DrivePlace.jsx';
import { BUTTON } from '../theme.js';
import { Card, Spinner } from '../ui.jsx';
import { mealOverlays } from './meal-overlays.js';
import { useMealURL, useMeals } from './meal-store.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Fica true quando o elemento chega perto da área visível (e não volta atrás): as miniaturas só
// são lidas do aparelho quando vão aparecer.
function useNearViewport(ref) {
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return near;
}

function Thumb({ meal, dateText, visible }) {
  const url = useMealURL(meal, 'thumb', visible);
  const label = `${mealLabel(meal)}, ${dateText}. Toque para ampliar`;
  return (
    <li>
      <button
        type="button"
        data-meal-thumb={meal.id}
        aria-label={label}
        onClick={() => mealOverlays.openViewer({ mealId: meal.id })}
        className="relative block aspect-square w-full overflow-hidden rounded-xl bg-black ring-1 ring-inset ring-white/10 transition hover:ring-gold-300/50 active:scale-[0.97] motion-reduce:transition-none"
      >
        {url ? (
          <img
            src={url}
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <span aria-hidden className="absolute inset-0 bg-white/4 motion-safe:animate-pulse" />
        )}
        <span
          aria-hidden
          data-dark
          className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-x-1 gap-y-0.5 bg-linear-to-t from-black/85 to-transparent px-1.5 pb-1.5 pt-6 text-left text-[11px] font-bold leading-none text-zinc-50"
        >
          <span>{MEAL_KIND_LABELS[meal.kind] ?? 'Refeição'}</span>
          <span className="tabular-nums text-zinc-300">{mealTime(meal.id)}</span>
        </span>
      </button>
    </li>
  );
}

function DayCard({ day, today }) {
  const ref = useRef(null);
  const visible = useNearViewport(ref);
  const [sharing, setSharing] = useState(false);
  const [notice, setNotice] = useState(null); // { tone, text }
  const label = relativeDayLabel(day.date, today);
  const dateText = formatDayMonthLong(day.date, today);

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    setNotice(null);
    try {
      // O código que monta a imagem só é baixado quando a pessoa pede.
      const { shareMealDay } = await import('./meal-share.js');
      const outcome = await shareMealDay(day.date);
      if (outcome === 'downloaded') setNotice({ tone: 'info', text: 'Imagem do dia baixada.' });
    } catch {
      setNotice({ tone: 'error', text: 'Não foi possível montar a imagem do dia. Tente de novo.' });
    } finally {
      setSharing(false);
    }
  };

  return (
    <li ref={ref} className="rounded-3xl border border-white/6 bg-surface p-2.5" data-meal-day={day.date}>
      <div className="mb-1.5 flex items-center gap-2 pl-1.5">
        <p className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold leading-tight text-zinc-100">
            {label ?? formatWeekdayName(day.date)}
          </span>
          <span className="block truncate text-xs leading-tight text-zinc-400">
            {dateText} · {formatMealCount(day.meals.length)}
          </span>
        </p>
        <button
          type="button"
          onClick={share}
          aria-disabled={sharing}
          aria-label={`Compartilhar o dia: ${dateText}`}
          data-meal-share
          className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-white/8 bg-white/4 px-3 text-xs font-bold text-zinc-200 transition-colors hover:bg-white/8"
        >
          {sharing ? (
            <Spinner size={15} className="text-gold-300" />
          ) : (
            <Share2 size={15} strokeWidth={2.2} className="text-gold-300" aria-hidden />
          )}
          {/* Em tela estreita fica só o ícone: o nome completo está no aria-label. */}
          <span className="hidden min-[360px]:inline">Compartilhar</span>
        </button>
      </div>
      {notice && (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={cx('mb-1.5 px-1.5 text-xs', notice.tone === 'error' ? 'text-rose-300' : 'text-zinc-300')}
        >
          {notice.text}
        </p>
      )}
      <ul className="grid grid-cols-3 gap-1.5 min-[420px]:grid-cols-4">
        {day.meals.map((meal) => (
          <Thumb key={meal.id} meal={meal} dateText={dateText} visible={visible} />
        ))}
      </ul>
    </li>
  );
}

// Os dias, do mais recente para o mais antigo, agrupados por mês.
function groupByMonth(days) {
  const months = [];
  for (const day of [...days].reverse()) {
    const key = day.date.slice(0, 7);
    const last = months.at(-1);
    if (last?.key === key) last.days.push(day);
    else months.push({ key, label: formatMonth(day.date), days: [day] });
  }
  return months;
}

// "Refeições" da visualização Fotos do Histórico: os dias em ordem, as fotos de cada um em grade.
// Tocar em uma foto abre o visualizador, que passa por todas; "Compartilhar" monta a imagem do dia.
export default function MealsTimeline({ today }) {
  const meals = useMeals();

  if (!meals.ready) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-400">
        <Spinner size={16} /> Carregando as fotos…
      </p>
    );
  }

  const todayFull = dayIsFull(meals.byDate.get(today));
  // `short`: ao lado do resumo, o botão diz só "Fotografar" (o nome completo vai no aria-label).
  const shootButton = (className, short = false) => (
    <button
      type="button"
      data-meal-camera
      onClick={() => mealOverlays.openCapture({ date: today })}
      disabled={!meals.available || todayFull}
      aria-label={short ? 'Fotografar refeição' : undefined}
      className={className}
    >
      <Camera size={16} strokeWidth={2.4} aria-hidden />
      {short ? 'Fotografar' : 'Fotografar refeição'}
    </button>
  );

  if (!meals.available || meals.count === 0) {
    return (
      <Card highlight className="flex flex-col items-center px-6 py-8 text-center" data-meals-empty>
        <span className="mb-3 grid h-14 w-14 place-items-center rounded-3xl bg-gold-400/10 text-gold-300 ring-1 ring-inset ring-gold-400/15">
          <UtensilsCrossed size={26} strokeWidth={1.8} aria-hidden />
        </span>
        <h3 className="text-lg font-bold text-zinc-100">Diário de refeições</h3>
        <p className="mx-auto mt-1 max-w-[19rem] text-sm text-zinc-400">
          {meals.available
            ? 'Fotografe o que comeu, sem digitar nada. Depois é só mostrar o dia para a nutricionista.'
            : 'Este navegador não deixa o app guardar fotos (janela anônima?). Abra o app fora do modo privado.'}
        </p>
        {meals.available && (
          <>
            {shootButton(
              cx(
                BUTTON.primary,
                'mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-bold transition active:scale-[0.98] motion-reduce:transition-none',
              ),
            )}
            <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-zinc-400">
              <Lock size={13} strokeWidth={2.4} className="shrink-0 text-gold-300" aria-hidden />
              <DrivePlace
                off="As fotos ficam neste aparelho. O backup leva junto."
                on="As fotos ficam neste aparelho e no seu Google Drive."
              />
            </p>
          </>
        )}
      </Card>
    );
  }

  return (
    <div className="space-y-4" data-meals-timeline>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm leading-tight text-zinc-400">
          <span className="block truncate">
            <span className="font-semibold text-zinc-200">{plural(meals.count, 'foto', 'fotos')}</span> em{' '}
            {plural(meals.days.length, 'dia', 'dias')}
          </span>
          <span className="block truncate text-xs">{formatBytes(meals.bytes)} neste aparelho</span>
        </p>
        {!todayFull &&
          shootButton(
            'flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-gold-400/15 px-4 text-sm font-bold text-gold-300 ring-1 ring-inset ring-gold-400/20 transition-colors hover:bg-gold-400/25',
            true,
          )}
      </div>

      {groupByMonth(meals.days).map((month) => (
        <section key={month.key} aria-label={month.label}>
          <h3 className="mb-2 flex items-baseline justify-between gap-2 px-1">
            <span className="text-[11px] font-bold uppercase tracking-widest text-zinc-400">{month.label}</span>
            <span className="text-xs font-normal text-zinc-400">{plural(month.days.length, 'dia', 'dias')}</span>
          </h3>
          <ul className="space-y-3">
            {month.days.map((day) => (
              <DayCard key={day.date} day={day} today={today} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
