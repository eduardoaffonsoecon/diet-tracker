import { ChevronLeft, ChevronRight, Share2, Trash2, X } from 'lucide-react';
import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore } from 'react';
import { cx } from '../../lib/cx.js';
import { formatDayMonthLong, formatWeekdayName, relativeDayLabel, todayISO } from '../../lib/dates.js';
import { tap } from '../../lib/haptics.js';
import {
  MEAL_CAPTION_MAX,
  MEAL_KINDS,
  MEAL_KIND_LABELS,
  cleanCaption,
  flattenMeals,
  mealLabel,
  mealTime,
  neighborMeal,
} from '../../lib/meals.js';
import FullScreen from '../photos/FullScreen.jsx';
import { BUTTON } from '../theme.js';
import { Segmented, Spinner } from '../ui.jsx';
import { mealOverlays } from './meal-overlays.js';
import { mealStore, useMealURL, useMeals } from './meal-store.js';
import MealUndo from './MealUndo.jsx';

const KIND_OPTIONS = MEAL_KINDS.map((kind) => ({ value: kind, label: MEAL_KIND_LABELS[kind] }));
const SWIPE_MIN = 56; // px na horizontal para o deslize valer
// Depois de uma exclusão, o botão ignora toques por este tempo (toque duplo sem querer).
const REMOVE_GUARD_MS = 600;
const CAPTION_SAVE_MS = 600;

const navButton =
  'absolute top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full border border-white/10 bg-black/55 text-zinc-100 backdrop-blur-sm transition-colors hover:bg-black/75 disabled:opacity-0 motion-reduce:transition-none';

// Legenda da refeição: opcional, curta, salva sozinha (um instante depois de parar de digitar, ao
// sair do campo e ao trocar de foto). Sem botão de salvar.
function CaptionField({ meal }) {
  const [draft, setDraft] = useState(meal.caption ?? '');
  const pending = useRef(null); // { timer, value }

  const flush = () => {
    const waiting = pending.current;
    if (!waiting) return;
    clearTimeout(waiting.timer);
    pending.current = null;
    mealStore.update(meal.id, { caption: cleanCaption(waiting.value) }).catch(() => {});
  };
  const flushOnLeave = useEffectEvent(flush);
  // Ao trocar de foto ou fechar a tela, o que foi digitado não se perde.
  useEffect(() => () => flushOnLeave(), []);

  const change = (event) => {
    const value = event.target.value;
    setDraft(value);
    clearTimeout(pending.current?.timer);
    pending.current = { value, timer: setTimeout(flush, CAPTION_SAVE_MS) };
  };

  return (
    <input
      type="text"
      value={draft}
      onChange={change}
      onBlur={flush}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
      maxLength={MEAL_CAPTION_MAX}
      enterKeyHint="done"
      autoComplete="off"
      aria-label="Legenda (opcional)"
      placeholder="Legenda (opcional)"
      data-meal-caption
      className="h-12 w-full rounded-2xl border border-white/8 bg-white/5 px-4 text-base text-zinc-100 placeholder:text-zinc-400 focus:border-gold-300/70 focus:outline-hidden"
    />
  );
}

// Refeição em tela cheia: a foto, a hora, o tipo (um toque troca), a legenda, excluir (com
// desfazer) e compartilhar o dia. As setas do teclado, os botões e o deslize passam pelas outras
// refeições, na ordem em que foram fotografadas.
export default function MealViewer({ request, onClose }) {
  const titleId = useId();
  const [today] = useState(todayISO);
  const meals = useMeals();
  const { undo } = useSyncExternalStore(mealOverlays.subscribe, mealOverlays.getSnapshot);
  const [mealId, setMealId] = useState(request.mealId);
  const [sharing, setSharing] = useState(false);
  const [notice, setNotice] = useState(null); // { tone: 'info' | 'error', text }
  const swipe = useRef(null);
  const removing = useRef(false);

  const all = flattenMeals(meals.days);
  const position = all.findIndex((item) => item.id === mealId);
  const meal = position >= 0 ? all[position] : null;
  const older = meal ? neighborMeal(meals.days, mealId, -1) : null;
  const newer = meal ? neighborMeal(meals.days, mealId, 1) : null;
  const url = useMealURL(meal, 'full');
  const date = meal?.date ?? request.mealId.slice(0, 10);
  const dayLabel = relativeDayLabel(date, today);
  const dateText = formatDayMonthLong(date, today);
  const time = meal && mealTime(meal.id);
  const alt = meal ? `${mealLabel(meal)}, ${dateText}` : '';
  const dayCount = meals.byDate.get(date)?.length ?? 0;

  const go = (target) => {
    if (!target) return;
    tap();
    setNotice(null);
    setMealId(target.id);
  };

  // A refeição saiu (excluída aqui, ou por outro aparelho pelo backup no Drive) e não há para onde
  // ir: a tela fecha. O "Desfazer" continua disponível, fora dela.
  const gone = meals.ready && !meal;
  const closeWhenGone = useEffectEvent(() => {
    if (gone) onClose();
  });
  useEffect(() => {
    closeWhenGone();
  }, [gone]);

  // Setas do teclado: refeição anterior e seguinte. Dentro da legenda, as setas movem o cursor.
  const onArrow = useEffectEvent((event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof HTMLElement && event.target.matches('input, textarea')) return;
    if (event.key === 'ArrowLeft' && older) {
      event.preventDefault();
      go(older);
    } else if (event.key === 'ArrowRight' && newer) {
      event.preventDefault();
      go(newer);
    }
  });
  useEffect(() => {
    const handle = (event) => onArrow(event);
    document.addEventListener('keydown', handle);
    return () => document.removeEventListener('keydown', handle);
  }, []);

  const setKind = (kind) => {
    if (!meal || kind === meal.kind) return;
    tap();
    mealStore
      .update(meal.id, { kind })
      .catch(() => setNotice({ tone: 'error', text: 'Não foi possível trocar o tipo.' }));
  };

  // Exclui na hora, sem perguntar: o "Desfazer" fica alguns segundos na tela. Se o dia tem outra
  // refeição, ela entra antes de a excluída sair; se não tem, a tela fecha (o efeito acima), em vez
  // de pular para a foto de outro dia. Um segundo toque em seguida é ignorado: o "Desfazer" só
  // devolve a última foto, e um toque repetido não pode levar a vizinha junto.
  const remove = async () => {
    if (!meal || removing.current) return;
    removing.current = true;
    const target = meal.id;
    const sameDay = (candidate) => (candidate?.date === meal.date ? candidate : null);
    const next = sameDay(newer) ?? sameDay(older);
    setNotice(null);
    if (next) setMealId(next.id);
    try {
      if (await mealOverlays.remove(target)) tap();
    } catch {
      setMealId(target);
      setNotice({ tone: 'error', text: 'Não foi possível excluir a foto. Tente de novo.' });
    } finally {
      setTimeout(() => {
        removing.current = false;
      }, REMOVE_GUARD_MS);
    }
  };

  const share = async () => {
    if (!meal || sharing) return;
    setSharing(true);
    setNotice(null);
    try {
      // O código que monta a imagem só é baixado quando a pessoa pede.
      const { shareMealDay } = await import('./meal-share.js');
      const outcome = await shareMealDay(date);
      if (outcome === 'downloaded') setNotice({ tone: 'info', text: 'Imagem do dia baixada.' });
    } catch {
      setNotice({ tone: 'error', text: 'Não foi possível montar a imagem do dia. Tente de novo.' });
    } finally {
      setSharing(false);
    }
  };

  const onPointerDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    // Arrastar para a esquerda traz a refeição seguinte (mais nova), como em uma galeria.
    go(dx < 0 ? newer : older);
  };

  return (
    <FullScreen
      labelledBy={titleId}
      onClose={onClose}
      opener={request.opener}
      returnFocus={() =>
        document.querySelector(`[data-meal-thumb="${request.mealId}"]`) ??
        document.querySelector('[data-meal-camera]:not([disabled])') ??
        document.querySelector('main [data-page-title]')
      }
    >
      <div className="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col" data-meal-viewer>
        <header className="flex items-center gap-2 px-3 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            data-autofocus
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/10 bg-white/8 text-zinc-100 transition-colors hover:bg-white/14"
          >
            <X size={20} strokeWidth={2.4} aria-hidden />
          </button>
          <div className="min-w-0 flex-1 text-center">
            <h2 id={titleId} className="truncate text-base font-extrabold leading-tight tracking-tight text-zinc-50">
              <span className="sr-only">Refeição de </span>
              {dayLabel ?? dateText}
            </h2>
            <p className="truncate text-xs text-zinc-400" data-meal-when>
              {[dayLabel ? dateText : formatWeekdayName(date), time && `às ${time}`].filter(Boolean).join(' · ')}
            </p>
          </div>
          <span aria-hidden className="w-11 shrink-0 text-right text-xs font-semibold tabular-nums text-zinc-400">
            {position >= 0 && all.length > 1 ? `${position + 1}/${all.length}` : ''}
          </span>
        </header>

        <div
          className="relative min-h-0 flex-1 touch-none select-none"
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            swipe.current = null;
          }}
          data-meal-stage
        >
          {meal &&
            (url ? (
              <img
                key={meal.id}
                src={url}
                alt={alt}
                draggable={false}
                data-meal-full
                className="absolute inset-0 h-full w-full object-contain motion-safe:animate-fade-up"
              />
            ) : (
              <p role="status" className="absolute inset-0 grid place-items-center text-sm text-zinc-400">
                <span className="flex items-center gap-2">
                  <Spinner size={16} /> Abrindo a foto…
                </span>
              </p>
            ))}
          <button
            type="button"
            onClick={() => go(older)}
            disabled={!older}
            aria-label="Refeição anterior"
            className={cx(navButton, 'left-2')}
          >
            <ChevronLeft size={24} strokeWidth={2.4} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => go(newer)}
            disabled={!newer}
            aria-label="Refeição seguinte"
            className={cx(navButton, 'right-2')}
          >
            <ChevronRight size={24} strokeWidth={2.4} aria-hidden />
          </button>
        </div>

        {/* Leitores de tela: avisa a refeição que entrou ao passar para outra. */}
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {meal ? `${alt}, ${position + 1} de ${all.length}` : ''}
        </p>

        <div className="space-y-2 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
          {undo && <MealUndo undo={undo} onRestored={setMealId} className="mx-auto" />}
          {notice && (
            <p
              role={notice.tone === 'error' ? 'alert' : 'status'}
              className={cx('text-center text-sm', notice.tone === 'error' ? 'text-rose-300' : 'text-zinc-300')}
            >
              {notice.text}
            </p>
          )}
          {meal && (
            <>
              <Segmented label="Tipo da refeição" options={KIND_OPTIONS} value={meal.kind} onChange={setKind} />
              <CaptionField key={meal.id} meal={meal} />
            </>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={remove}
              disabled={!meal}
              data-meal-delete
              className={cx(
                BUTTON.secondary,
                'flex h-12 shrink-0 items-center justify-center gap-2 rounded-2xl px-4 font-semibold text-rose-300 transition-colors disabled:opacity-40',
              )}
            >
              <Trash2 size={17} strokeWidth={2.2} aria-hidden />
              Excluir
            </button>
            <button
              type="button"
              onClick={share}
              disabled={!meal}
              aria-disabled={sharing}
              data-meal-share
              className={cx(
                BUTTON.secondary,
                'flex h-12 min-w-0 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-2 text-sm font-semibold transition-colors disabled:opacity-40 min-[360px]:text-base',
              )}
            >
              {sharing ? <Spinner size={17} /> : <Share2 size={17} strokeWidth={2.2} aria-hidden />}
              {sharing ? (
                'Montando…'
              ) : (
                <span>
                  Compartilhar o dia
                  {dayCount > 1 && <span className="hidden min-[360px]:inline"> ({dayCount})</span>}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </FullScreen>
  );
}
