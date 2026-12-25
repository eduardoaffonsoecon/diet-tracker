import { Trash2, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import { cx } from '../../lib/cx.js';
import { tap } from '../../lib/haptics.js';
import { MEAL_UNDO_MS, mealOverlays } from './meal-overlays.js';

// Aviso de uma refeição excluída, com "Desfazer". O tempo (e a barra) param enquanto o ponteiro ou
// o foco estiverem nele. `onRestored(id)` recebe a refeição que voltou.
export default function MealUndo({ undo, onRestored, className }) {
  const [paused, setPaused] = useState(false);
  const pause = (on) => {
    setPaused(on);
    if (on) mealOverlays.pauseUndo();
    else mealOverlays.resumeUndo();
  };

  const restore = async () => {
    tap();
    const id = await mealOverlays.undoRemove();
    if (id) onRestored?.(id);
  };

  return (
    <div
      key={undo.id}
      data-meal-undo
      onPointerEnter={() => pause(true)}
      onPointerLeave={() => pause(false)}
      onFocus={() => pause(true)}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && pause(false)}
      className={cx(
        'relative flex w-full max-w-sm items-center gap-2.5 overflow-hidden rounded-2xl border border-white/10 bg-surface-raised/95 py-1.5 pl-3.5 pr-1 text-sm font-semibold text-zinc-100 shadow-2xl shadow-black/70 backdrop-blur-xl motion-safe:animate-toast-in',
        className,
      )}
    >
      <Trash2 size={18} strokeWidth={2.2} className="hidden shrink-0 text-zinc-400 min-[360px]:block" aria-hidden />
      <p className="min-w-0 flex-1 truncate leading-snug">{undo.text}</p>
      <span className="flex shrink-0 items-center">
        <button
          type="button"
          onClick={restore}
          className="flex h-11 items-center gap-1.5 rounded-xl px-2.5 font-bold text-zinc-50 transition-colors hover:bg-white/8 active:bg-white/12"
        >
          <Undo2 size={16} strokeWidth={2.4} aria-hidden />
          Desfazer
        </button>
        <button
          type="button"
          onClick={mealOverlays.dismissUndo}
          aria-label="Fechar aviso"
          className="grid h-11 w-11 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/8 hover:text-zinc-100"
        >
          <X size={18} strokeWidth={2.4} aria-hidden />
        </button>
      </span>
      {/* Tempo restante; sem animação para quem prefere menos movimento. */}
      <span aria-hidden className="absolute inset-x-3 bottom-1 h-0.5 rounded-full bg-white/15 motion-reduce:hidden">
        <span
          className="block h-full origin-left rounded-full bg-gold-300/80 motion-safe:animate-shrink"
          style={{ animationDuration: `${MEAL_UNDO_MS}ms`, animationPlayState: paused ? 'paused' : 'running' }}
        />
      </span>
    </div>
  );
}
