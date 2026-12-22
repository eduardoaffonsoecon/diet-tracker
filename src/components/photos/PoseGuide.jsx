import { X } from 'lucide-react';
import { useId } from 'react';
import { cx } from '../../lib/cx.js';
import { POSES, POSE_LABELS } from '../../lib/photos.js';
import { BUTTON } from '../theme.js';
import FullScreen from './FullScreen.jsx';
import { PHOTO_TIPS, POSE_HINTS } from './pose-copy.js';
import PoseFigure from './PoseFigure.jsx';

// As duas poses lado a lado: silhueta sobre um "palco" com chão, nome e instrução.
// `active` destaca uma delas (a que vai ser fotografada agora); `hints` mostra a instrução.
export function PoseGuide({ active = null, compact = false, hints = true, className }) {
  return (
    <ul className={cx('grid grid-cols-2 gap-3', className)}>
      {POSES.map((pose) => {
        const dimmed = active && active !== pose;
        return (
          <li
            key={pose}
            className={cx(
              'flex flex-col rounded-3xl border p-3 text-center transition-colors',
              active === pose ? 'card-gold bg-surface-raised' : 'border-white/6 bg-white/3',
            )}
          >
            <div className={cx('relative grid place-items-center', compact ? 'h-36' : 'h-48', dimmed && 'opacity-60')}>
              {/* Chão: uma elipse de luz dourada sob os pés. */}
              <span
                aria-hidden
                className="absolute bottom-0 left-1/2 h-4 w-24 -translate-x-1/2 rounded-[50%] bg-gold-400/20 blur-md"
              />
              <PoseFigure pose={pose} className="relative" />
            </div>
            <p className="mt-3 text-sm font-bold text-zinc-100">{POSE_LABELS[pose]}</p>
            {hints && <p className="mt-1 text-xs leading-snug text-zinc-400">{POSE_HINTS[pose]}</p>}
          </li>
        );
      })}
    </ul>
  );
}

export function PhotoTips({ className }) {
  return (
    <ul className={cx('space-y-2.5', className)}>
      {PHOTO_TIPS.map(({ Icon, title, text }) => (
        <li key={title} className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/6 text-gold-300 ring-1 ring-inset ring-gold-400/15">
            <Icon size={17} strokeWidth={2.2} aria-hidden />
          </span>
          <p className="min-w-0 flex-1 pt-0.5 text-sm leading-snug">
            <span className="block font-semibold text-zinc-100">{title}</span>{' '}
            <span className="block text-zinc-400">{text}</span>
          </p>
        </li>
      ))}
    </ul>
  );
}

// Guia completo em tela cheia: as poses e as dicas. Aberto pelo "Como tirar" do cartão de fotos
// e pelo botão de dicas da câmera.
export default function PoseGuideSheet({ pose = null, opener, onClose }) {
  const titleId = useId();
  return (
    <FullScreen labelledBy={titleId} onClose={onClose} opener={opener}>
      <div className="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 px-4 pb-2 pt-[calc(0.75rem+env(safe-area-inset-top))]">
          <div className="min-w-0">
            <h2 id={titleId} className="text-xl font-extrabold tracking-tight text-zinc-50">
              Como tirar as fotos
            </h2>
            <p className="text-sm text-zinc-400">Duas poses, sempre do mesmo jeito</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/8 bg-white/4 text-zinc-300 transition-colors hover:bg-white/8 hover:text-zinc-100"
          >
            <X size={20} strokeWidth={2.4} aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pb-4 pt-2">
          <PoseGuide active={pose} />
          <PhotoTips />
        </div>
        <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2">
          <button
            type="button"
            data-autofocus
            onClick={onClose}
            className={cx(
              BUTTON.primary,
              'h-12 w-full rounded-2xl font-bold transition active:scale-[0.98] motion-reduce:transition-none',
            )}
          >
            Entendi
          </button>
        </div>
      </div>
    </FullScreen>
  );
}
