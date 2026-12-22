import { ChevronsLeftRight, GitCompareArrows } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { formatDayMonthLong, parseISODate } from '../../lib/dates.js';
import { tap } from '../../lib/haptics.js';
import {
  POSES,
  POSE_LABELS,
  POSE_PHRASES,
  datesWithPose,
  daysBetween,
  formatDaySpan,
  formatWeekSpan,
  resolveCompare,
} from '../../lib/photos.js';
import { Card, Segmented } from '../ui.jsx';
import { usePhotoURL } from './photo-store.js';

const POSE_OPTIONS = POSES.map((pose) => ({ value: pose, label: POSE_LABELS[pose] }));
const VIEW_OPTIONS = [
  { value: 'slider', label: 'Deslizar' },
  { value: 'side', label: 'Lado a lado' },
];

const clamp = (value) => Math.max(0, Math.min(100, value));

// "12 nov 26"
const shortDate = (date) =>
  parseISODate(date)
    .toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: '2-digit' })
    .replace(/\./g, '')
    .replace(/ de /g, ' ');

const chip =
  'pointer-events-none absolute bottom-2 flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-bold text-zinc-50 backdrop-blur-sm';

function DateSelect({ label, value, dates, today, onChange }) {
  const id = useId();
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={id} className="mb-1.5 block text-[11px] font-bold uppercase tracking-widest text-zinc-400">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 w-full rounded-2xl border border-white/8 bg-surface-raised px-3 text-sm font-semibold text-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-300/85"
      >
        {dates.map((date) => (
          <option key={date} value={date}>
            {formatDayMonthLong(date, today)}
          </option>
        ))}
      </select>
    </div>
  );
}

function Picture({ meta, alt, className, style }) {
  const url = usePhotoURL(meta, 'full');
  return url ? (
    <img src={url} alt={alt} draggable={false} decoding="async" className={className} style={style} />
  ) : (
    <span role="img" aria-label={alt} className={cx(className, 'bg-white/4 motion-safe:animate-pulse')} style={style} />
  );
}

// Antes e depois de uma pose: duas datas (por padrão, a primeira foto e a mais recente), um
// divisor que desliza sobre as duas fotos sobrepostas (ou as duas lado a lado) e o tempo entre elas.
//
// O divisor é um controle deslizante de verdade: role="slider", setas (2%), Shift + setas e
// Page Up/Down (10%), Home e End. Arrastar funciona em qualquer ponto da foto; a rolagem vertical
// da página continua valendo (touch-action: pan-y).
export default function PhotoCompare({ days, today }) {
  const titleId = useId();
  const [poseChoice, setPoseChoice] = useState(null);
  const [chosen, setChosen] = useState({ front: {}, side: {} });
  const [view, setView] = useState('slider');
  const [split, setSplit] = useState(50);
  const frameRef = useRef(null);
  const dragging = useRef(false);

  // Sem escolha da pessoa, a primeira pose que já tem duas fotos.
  const pose = poseChoice ?? POSES.find((p) => datesWithPose(days, p).length >= 2) ?? 'front';
  const dates = datesWithPose(days, pose);
  const { before, after } = resolveCompare(days, pose, chosen[pose]);
  const ready = before !== null && after !== null;
  const byDate = new Map(days.map((day) => [day.date, day]));
  const beforeMeta = ready ? byDate.get(before)[pose] : null;
  const afterMeta = ready ? byDate.get(after)[pose] : null;
  const span = ready ? daysBetween(before, after) : 0;
  const weeks = formatWeekSpan(span);

  const choose = (patch) => setChosen((current) => ({ ...current, [pose]: { before, after, ...patch } }));

  const moveTo = (clientX) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect?.width) return;
    setSplit(clamp(Math.round(((clientX - rect.left) / rect.width) * 100)));
  };

  const onPointerDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragging.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    moveTo(event.clientX);
  };
  const onPointerMove = (event) => {
    if (dragging.current) moveTo(event.clientX);
  };
  const stopDragging = () => {
    dragging.current = false;
  };

  const onKeyDown = (event) => {
    const step = event.shiftKey ? 10 : 2;
    const next = {
      ArrowLeft: split - step,
      ArrowDown: split - step,
      ArrowRight: split + step,
      ArrowUp: split + step,
      PageDown: split - 10,
      PageUp: split + 10,
      Home: 0,
      End: 100,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setSplit(clamp(next));
  };

  const beforeAlt = ready ? `Antes: foto ${POSE_PHRASES[pose]} de ${formatDayMonthLong(before, today)}` : '';
  const afterAlt = ready ? `Depois: foto ${POSE_PHRASES[pose]} de ${formatDayMonthLong(after, today)}` : '';

  return (
    <Card highlight aria-labelledby={titleId} data-photo-compare>
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gold-400/15 text-gold-300">
          <GitCompareArrows size={20} strokeWidth={2.2} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="font-bold leading-tight text-zinc-100">
            Antes e depois
          </h3>
          <p className="truncate text-sm text-gold-400" data-compare-span>
            {ready ? (
              <>
                {formatDaySpan(span)} entre as fotos
                {weeks && <span className="text-zinc-400"> · {weeks}</span>}
              </>
            ) : (
              <span className="text-zinc-400">Compare a mesma pose em dois dias</span>
            )}
          </p>
        </div>
      </div>

      <div className="mt-4">
        <Segmented
          label="Pose da comparação"
          options={POSE_OPTIONS}
          value={pose}
          onChange={(next) => {
            tap();
            setPoseChoice(next);
          }}
        />
      </div>

      {ready ? (
        <>
          <div className="mt-3 flex gap-2">
            <DateSelect
              label="Antes"
              value={before}
              dates={dates.filter((date) => date < after)}
              today={today}
              onChange={(date) => choose({ before: date })}
            />
            <DateSelect
              label="Depois"
              value={after}
              dates={dates.filter((date) => date > before)}
              today={today}
              onChange={(date) => choose({ after: date })}
            />
          </div>

          {view === 'slider' ? (
            <div
              ref={frameRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={stopDragging}
              onPointerCancel={stopDragging}
              data-compare-frame
              className="relative mt-3 aspect-[3/4] w-full cursor-ew-resize touch-pan-y select-none overflow-hidden rounded-2xl bg-black ring-1 ring-inset ring-gold-400/25"
            >
              <Picture meta={beforeMeta} alt={beforeAlt} className="absolute inset-0 h-full w-full object-contain" />
              {/* A foto de depois cobre a de antes, do divisor para a direita. */}
              <Picture
                meta={afterMeta}
                alt={afterAlt}
                className="absolute inset-0 h-full w-full bg-black object-contain"
                style={{ clipPath: `inset(0 0 0 ${split}%)` }}
              />
              <span data-dark aria-hidden className={cx(chip, 'left-2', split < 22 && 'opacity-0')}>
                Antes · {shortDate(before)}
              </span>
              <span data-dark aria-hidden className={cx(chip, 'right-2', split > 78 && 'opacity-0')}>
                Depois · {shortDate(after)}
              </span>
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-gold-300 shadow-[0_0_8px_rgba(0,0,0,0.8)]"
                style={{ left: `${split}%` }}
              />
              <div
                role="slider"
                tabIndex={0}
                aria-label="Divisor entre o antes e o depois"
                aria-orientation="horizontal"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={split}
                aria-valuetext={`${split}% da foto de antes, ${100 - split}% da foto de depois`}
                onKeyDown={onKeyDown}
                className="absolute top-1/2 grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-gold-300 bg-zinc-950 text-gold-300 shadow-lg shadow-black/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-300/85"
                style={{ left: `${split}%` }}
              >
                <ChevronsLeftRight size={20} strokeWidth={2.6} aria-hidden />
              </div>
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-2 gap-2" data-compare-side>
              {[
                { key: 'before', meta: beforeMeta, alt: beforeAlt, label: 'Antes', date: before },
                { key: 'after', meta: afterMeta, alt: afterAlt, label: 'Depois', date: after },
              ].map((item) => (
                <figure key={item.key} className="min-w-0">
                  <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-black ring-1 ring-inset ring-gold-400/25">
                    <Picture
                      meta={item.meta}
                      alt={item.alt}
                      className="absolute inset-0 h-full w-full object-contain"
                    />
                  </div>
                  <figcaption className="mt-1.5 text-center text-xs text-zinc-400">
                    <span className="font-bold text-zinc-100">{item.label}</span> · {shortDate(item.date)}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}

          <div className="mt-3">
            <Segmented
              label="Modo de comparação"
              options={VIEW_OPTIONS}
              value={view}
              onChange={(next) => {
                tap();
                setView(next);
              }}
            />
          </div>
        </>
      ) : (
        <p className="mt-3 rounded-2xl border border-dashed border-white/10 px-4 py-5 text-center text-sm leading-snug text-zinc-400">
          {dates.length === 0 ? `Ainda não há foto ${POSE_PHRASES[pose]}.` : `Só há uma foto ${POSE_PHRASES[pose]}.`}{' '}
          Com duas, em dias diferentes, o antes e depois aparece aqui.
        </p>
      )}
    </Card>
  );
}
