import { Camera, ChevronLeft, ChevronRight, RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { formatDayMonthLong, formatWeekdayName, relativeDayLabel, todayISO } from '../../lib/dates.js';
import { tap } from '../../lib/haptics.js';
import {
  POSES,
  POSE_LABELS,
  POSE_PHRASES,
  datesWithPose,
  formatBytes,
  neighborDay,
  photoAlt,
} from '../../lib/photos.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import DrivePlace from '../DrivePlace.jsx';
import { BUTTON } from '../theme.js';
import { Segmented, Spinner } from '../ui.jsx';
import FullScreen from './FullScreen.jsx';
import { photoOverlays } from './overlays.js';
import { photoStore, usePhotoURL, usePhotos } from './photo-store.js';
import PoseFigure from './PoseFigure.jsx';

const POSE_OPTIONS = POSES.map((pose) => ({ value: pose, label: POSE_LABELS[pose] }));
const SWIPE_MIN = 56; // px na horizontal para o deslize valer

const navButton =
  'absolute top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full border border-white/10 bg-black/55 text-zinc-100 backdrop-blur-sm transition-colors hover:bg-black/75 disabled:opacity-0 motion-reduce:transition-none';

const timeOf = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
};

// Foto em tela cheia: refazer, excluir (com confirmação) e alternar entre frente e lado.
// Com `browse` (aberta pela linha do tempo), as setas do teclado, os botões e o deslize passam
// pelos outros dias que têm foto daquela pose.
export default function PhotoViewer({ request, onClose }) {
  const titleId = useId();
  const [today] = useState(todayISO);
  const photos = usePhotos();
  const [date, setDate] = useState(request.date);
  const [pose, setPose] = useState(request.pose);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
  const swipe = useRef(null);

  const meta = photos.byDate.get(date)?.[pose] ?? null;
  const url = usePhotoURL(meta, 'full');
  const browse = request.browse === true;
  const older = browse ? neighborDay(photos.days, date, -1, pose) : null;
  const newer = browse ? neighborDay(photos.days, date, 1, pose) : null;
  const dates = datesWithPose(photos.days, pose);
  const position = dates.indexOf(date);
  const time = meta && timeOf(meta.takenAt);
  const dayLabel = relativeDayLabel(date, today);
  const dateText = formatDayMonthLong(date, today);
  const alt = photoAlt(pose, date, today);

  const go = (target) => {
    if (!target) return;
    tap();
    setFailed(false);
    setDate(target);
  };

  // Setas do teclado: dia anterior e seguinte (fora de campos e do seletor de pose não muda nada:
  // os botões não usam as setas).
  const onArrow = useEffectEvent((event) => {
    if (!browse || confirming || event.altKey || event.ctrlKey || event.metaKey) return;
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

  const retake = () => {
    onClose();
    photoOverlays.openCapture({ date, pose });
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await photoStore.remove(date, pose);
      tap();
      setConfirming(false);
      // Na linha do tempo, segue para a foto vizinha; sem vizinha (ou fora dela), fecha.
      const next = browse ? (older ?? newer) : null;
      if (next) setDate(next);
      else onClose();
    } catch {
      setConfirming(false);
      setFailed(true);
    } finally {
      setDeleting(false);
    }
  };

  const onPointerDown = (event) => {
    if (!browse || (event.pointerType === 'mouse' && event.button !== 0)) return;
    swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    // Arrastar para a esquerda traz a foto seguinte (mais nova), como em uma galeria.
    go(dx < 0 ? newer : older);
  };

  return (
    <FullScreen
      labelledBy={titleId}
      onClose={onClose}
      onEscape={confirming ? () => !deleting && setConfirming(false) : undefined}
      suspended={confirming}
      opener={request.opener}
      returnFocus={() =>
        document.querySelector(`[data-photo-key="${request.date}|${request.pose}"]`) ??
        document.querySelector(`[data-photo-slot="${request.pose}"]:not([disabled])`) ??
        document.querySelector('main [data-page-title]')
      }
    >
      <div className="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col" data-photo-viewer>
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
              <span className="sr-only">Foto {POSE_PHRASES[pose]} de </span>
              {dateText}
            </h2>
            <p className="truncate text-xs text-zinc-400">
              {[dayLabel ?? formatWeekdayName(date), time && `às ${time}`, meta && formatBytes(meta.bytes)]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <span aria-hidden className="w-11 shrink-0" />
        </header>

        <div className="px-4 pb-2">
          <Segmented
            label="Pose"
            options={POSE_OPTIONS}
            value={pose}
            onChange={(next) => {
              tap();
              setFailed(false);
              setPose(next);
            }}
          />
        </div>

        <div
          className="relative min-h-0 flex-1 touch-none select-none"
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            swipe.current = null;
          }}
          data-photo-stage
        >
          {meta ? (
            url ? (
              <img
                key={`${date}|${pose}`}
                src={url}
                alt={alt}
                draggable={false}
                data-photo-full
                className="absolute inset-0 h-full w-full object-contain motion-safe:animate-fade-up"
              />
            ) : (
              <p role="status" className="absolute inset-0 grid place-items-center text-sm text-zinc-400">
                <span className="flex items-center gap-2">
                  <Spinner size={16} /> Abrindo a foto…
                </span>
              </p>
            )
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
              <div className="grid h-52 place-items-center opacity-70">
                <PoseFigure pose={pose} />
              </div>
              <p className="mt-4 text-sm text-zinc-300">
                Sem foto {POSE_PHRASES[pose]} em {dateText}.
              </p>
              {date <= today && (
                <button
                  type="button"
                  onClick={retake}
                  className={cx(
                    BUTTON.primary,
                    'mt-4 flex h-12 items-center gap-2 rounded-2xl px-5 font-bold transition active:scale-[0.98] motion-reduce:transition-none',
                  )}
                >
                  <Camera size={18} strokeWidth={2.4} aria-hidden />
                  Tirar foto {POSE_PHRASES[pose]}
                </button>
              )}
            </div>
          )}

          {browse && (
            <>
              <button
                type="button"
                onClick={() => go(older)}
                disabled={!older}
                aria-label="Dia anterior"
                className={cx(navButton, 'left-2')}
              >
                <ChevronLeft size={24} strokeWidth={2.4} aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => go(newer)}
                disabled={!newer}
                aria-label="Dia seguinte"
                className={cx(navButton, 'right-2')}
              >
                <ChevronRight size={24} strokeWidth={2.4} aria-hidden />
              </button>
            </>
          )}
        </div>

        {/* Leitores de tela: avisa a foto que entrou ao passar de dia ou trocar de pose. */}
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {meta ? `${alt}${browse && position >= 0 ? `, ${position + 1} de ${dates.length}` : ''}` : ''}
        </p>

        <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
          {failed && (
            <p role="alert" className="mb-2 text-center text-sm text-rose-300">
              Não foi possível excluir a foto. Tente de novo.
            </p>
          )}
          {browse && position >= 0 && dates.length > 1 && (
            <p aria-hidden className="mb-2 text-center text-xs font-semibold tabular-nums text-zinc-400">
              {position + 1} de {dates.length}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={!meta}
              className={cx(
                BUTTON.secondary,
                'flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl font-semibold text-rose-300 transition-colors disabled:opacity-40',
              )}
            >
              <Trash2 size={17} strokeWidth={2.2} aria-hidden />
              Excluir
            </button>
            <button
              type="button"
              onClick={retake}
              disabled={!meta}
              className={cx(
                BUTTON.secondary,
                'flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl font-semibold transition-colors disabled:opacity-40',
              )}
            >
              <RotateCcw size={17} strokeWidth={2.4} aria-hidden />
              Refazer
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        title="Excluir esta foto?"
        description={
          <DrivePlace
            off={`A foto ${POSE_PHRASES[pose]} de ${dateText} será apagada deste aparelho. Não dá para desfazer.`}
            on={`A foto ${POSE_PHRASES[pose]} de ${dateText} será apagada deste aparelho e da cópia no seu Google Drive. Não dá para desfazer.`}
          />
        }
        Icon={Trash2}
        iconClass="bg-rose-400/15 text-rose-300"
        confirmLabel="Excluir"
        busyLabel="Excluindo…"
        busy={deleting}
        onConfirm={remove}
        onCancel={() => setConfirming(false)}
      />
    </FullScreen>
  );
}
