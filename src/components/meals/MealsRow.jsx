import { Camera } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { cx } from '../../lib/cx.js';
import { todayISO } from '../../lib/dates.js';
import { MEALS_PER_DAY, dayIsFull, formatMealCount, mealLabel, mealTime } from '../../lib/meals.js';
import { Card } from '../ui.jsx';
import { mealOverlays } from './meal-overlays.js';
import { useMealURL, useMeals } from './meal-store.js';

// Miniatura de uma refeição do dia: abre o visualizador (tipo, legenda, excluir).
function Thumb({ meal }) {
  const url = useMealURL(meal, 'thumb');
  const label = mealLabel(meal);
  return (
    <li className="shrink-0">
      <button
        type="button"
        data-meal-thumb={meal.id}
        aria-label={`${label}. Toque para ampliar`}
        onClick={() => mealOverlays.openViewer({ mealId: meal.id })}
        className="relative block h-12 w-12 overflow-hidden rounded-xl bg-black ring-1 ring-inset ring-white/10 transition hover:ring-gold-300/50 focus-visible:outline-offset-[-2px] active:scale-[0.96] motion-reduce:transition-none"
      >
        {url ? (
          <img src={url} alt="" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <span aria-hidden className="absolute inset-0 bg-white/4 motion-safe:animate-pulse" />
        )}
        <span
          aria-hidden
          data-dark
          className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/85 to-transparent pb-0.5 pt-3 text-center text-[10px] font-bold leading-none tabular-nums text-zinc-50"
        >
          {mealTime(meal.id)}
        </span>
      </button>
    </li>
  );
}

// Linha "Refeições" da aba Registrar: um toque na câmera, a foto fica guardada com a hora e aparece
// aqui. As fotos são gravadas na hora, no acervo deste aparelho (lib/meals.js): não fazem parte do
// registro do dia, não dependem do botão Salvar e não deixam o formulário "com alterações".
export default function MealsRow({ date, today = todayISO() }) {
  const titleId = useId();
  const meals = useMeals();
  const list = meals.byDate.get(date) ?? [];
  const scroller = useRef(null);
  const future = date > today;
  const full = dayIsFull(list);
  const blocked = future || !meals.available || full;

  // A foto que acabou de entrar é a última da fila: a fila rola até ela.
  const count = list.length;
  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollLeft = element.scrollWidth;
  }, [count, date]);

  const hint = !meals.ready
    ? null
    : !meals.available
      ? 'Indisponível neste navegador'
      : future
        ? 'Só de hoje ou de dias que já passaram'
        : full
          ? `Limite de ${MEALS_PER_DAY} por dia`
          : count > 0
            ? formatMealCount(count)
            : null;

  const openCamera = () => mealOverlays.openCapture({ date });
  const empty = count === 0;

  return (
    <Card aria-labelledby={titleId} data-meals-row className="px-3! py-2!">
      <div className="flex h-4 items-center justify-between gap-2 px-0.5">
        <h3 id={titleId} className="text-[11px] font-bold uppercase leading-none tracking-widest text-zinc-400">
          Refeições
        </h3>
        {hint && (
          <p data-meals-hint className="min-w-0 truncate text-[11px] font-semibold leading-none text-zinc-400">
            {hint}
          </p>
        )}
      </div>

      <div className="mt-1.5 flex h-12 items-center gap-1.5">
        <button
          type="button"
          data-meal-camera
          onClick={openCamera}
          disabled={blocked || !meals.ready}
          aria-label={empty ? undefined : 'Fotografar refeição'}
          className={cx(
            'flex h-12 shrink-0 items-center rounded-xl text-gold-300 transition active:scale-[0.98] disabled:opacity-45 motion-reduce:transition-none',
            empty
              ? 'w-full gap-3 border border-dashed border-gold-400/30 bg-white/3 px-3 text-left hover:border-gold-300/60 hover:bg-white/5'
              : 'w-12 justify-center bg-gold-400/15 ring-1 ring-inset ring-gold-400/25 hover:bg-gold-400/25',
          )}
        >
          <Camera size={20} strokeWidth={2.2} aria-hidden />
          {empty && (
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold leading-tight text-zinc-100">Fotografar refeição</span>
              <span className="block truncate text-xs leading-tight text-zinc-400">Um toque, sem digitar</span>
            </span>
          )}
        </button>

        {!empty && (
          <ul
            ref={scroller}
            aria-label="Refeições do dia"
            className="-mr-3 flex min-w-0 flex-1 gap-1.5 overflow-x-auto overscroll-x-contain pr-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {list.map((meal) => (
              <Thumb key={meal.id} meal={meal} />
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
