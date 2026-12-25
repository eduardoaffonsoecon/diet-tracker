import { Camera, CircleHelp, Lock, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { formatDayMonthLong, parseISODate, relativeDayLabel } from '../../lib/dates.js';
import { POSES, POSE_LABELS, POSE_PHRASES, formatBytes, groupByMonth, photoAlt } from '../../lib/photos.js';
import { BUTTON } from '../theme.js';
import DrivePlace from '../DrivePlace.jsx';
import { Card, EmptyState, Spinner } from '../ui.jsx';
import { photoOverlays } from './overlays.js';
import { usePhotoURL, usePhotos } from './photo-store.js';
import PhotoCompare from './PhotoCompare.jsx';
import { PoseGuide } from './PoseGuide.jsx';

// "Ter, 22": dia da semana curto e dia do mês.
const dayHeading = (date) => {
  const text = parseISODate(date).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric' }).replace('.', '');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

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

function Thumb({ meta, pose, date, today, visible }) {
  const url = usePhotoURL(meta, 'thumb', visible);
  const alt = photoAlt(pose, date, today);

  if (!meta) {
    // Pose que faltou naquele dia: dá para completar depois (com uma foto da galeria, por exemplo).
    return (
      <button
        type="button"
        data-photo-key={`${date}|${pose}`}
        onClick={() => photoOverlays.openCapture({ date, pose })}
        aria-label={`Adicionar foto ${POSE_PHRASES[pose]} de ${formatDayMonthLong(date, today)}`}
        className="grid aspect-[3/4] w-full place-items-center rounded-xl border border-dashed border-white/12 text-zinc-400 transition-colors hover:border-gold-300/50 hover:text-gold-300"
      >
        <span aria-hidden className="flex flex-col items-center gap-1 text-[11px] font-semibold">
          <Plus size={18} strokeWidth={2.4} />
          {POSE_LABELS[pose]}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      data-photo-key={`${date}|${pose}`}
      onClick={() => photoOverlays.openViewer({ date, pose, browse: true })}
      className="relative block aspect-[3/4] w-full overflow-hidden rounded-xl bg-black ring-1 ring-inset ring-white/10 transition hover:ring-gold-300/50 active:scale-[0.97] motion-reduce:transition-none"
    >
      {url ? (
        <img
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <>
          <span className="sr-only">{alt}</span>
          <span aria-hidden className="absolute inset-0 bg-white/4 motion-safe:animate-pulse" />
        </>
      )}
      <span
        aria-hidden
        data-dark
        className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/85 to-transparent px-2 pb-1.5 pt-6 text-left text-[11px] font-bold text-zinc-50"
      >
        {POSE_LABELS[pose]}
      </span>
    </button>
  );
}

function DayCard({ day, today }) {
  const ref = useRef(null);
  const visible = useNearViewport(ref);
  const label = relativeDayLabel(day.date, today);
  return (
    <li ref={ref} className="rounded-3xl border border-white/6 bg-surface p-2.5" data-photo-day={day.date}>
      <p className="mb-2 flex items-baseline justify-between gap-2 px-1">
        <span className="text-sm font-bold text-zinc-100">{dayHeading(day.date)}</span>
        {label && <span className="text-[11px] font-bold uppercase tracking-wider text-gold-400">{label}</span>}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {POSES.map((pose) => (
          <Thumb key={pose} meta={day[pose]} pose={pose} date={day.date} today={today} visible={visible} />
        ))}
      </div>
    </li>
  );
}

// Visualização "Fotos" do Histórico: o antes e depois no alto e a linha do tempo por mês, com a
// frente e o lado de cada dia. Tocar em uma foto abre o visualizador, que passa pelos dias.
export default function PhotosTimeline({ today }) {
  const photos = usePhotos();

  if (!photos.ready) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-400">
        <Spinner size={16} /> Carregando as fotos…
      </p>
    );
  }

  if (!photos.available) {
    return (
      <EmptyState
        Icon={Lock}
        title="Fotos indisponíveis"
        text="Este navegador não deixa o app guardar fotos (janela anônima?). Abra o app fora do modo privado."
      />
    );
  }

  if (photos.count === 0) {
    return (
      <Card highlight className="text-center" data-photos-empty>
        <h3 className="text-lg font-bold text-zinc-100">Suas fotos de progresso</h3>
        <p className="mx-auto mt-1 max-w-[19rem] text-sm text-zinc-400">
          Uma de frente e uma de lado a cada duas semanas, sempre nas mesmas poses. Depois é só comparar o antes e o
          depois.
        </p>
        <PoseGuide compact hints={false} className="mt-4" />
        <button
          type="button"
          onClick={() => photoOverlays.openCapture({ date: today, pose: 'front' })}
          className={cx(
            BUTTON.primary,
            'mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-bold transition active:scale-[0.98] motion-reduce:transition-none',
          )}
        >
          <Camera size={18} strokeWidth={2.4} aria-hidden />
          Tirar as fotos de hoje
        </button>
        <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-zinc-400">
          <Lock size={13} strokeWidth={2.4} className="text-gold-300" aria-hidden />
          <DrivePlace off="As fotos ficam neste aparelho." on="As fotos ficam neste aparelho e no seu Google Drive." />
        </p>
      </Card>
    );
  }

  const todayPhotos = photos.byDate.get(today);
  const missingToday = POSES.find((pose) => !todayPhotos?.[pose]);
  const months = groupByMonth(photos.days);

  return (
    <div className="space-y-4" data-photos-timeline>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm text-zinc-400">
          <span className="font-semibold text-zinc-200">{plural(photos.count, 'foto', 'fotos')}</span> em{' '}
          {plural(photos.days.length, 'dia', 'dias')} · {formatBytes(photos.bytes)}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => photoOverlays.openGuide()}
            aria-label="Como tirar as fotos"
            className="grid h-11 w-11 place-items-center rounded-full border border-white/8 bg-white/4 text-gold-300 transition-colors hover:bg-white/8"
          >
            <CircleHelp size={18} strokeWidth={2.2} aria-hidden />
          </button>
          {missingToday && (
            <button
              type="button"
              onClick={() => photoOverlays.openCapture({ date: today, pose: missingToday })}
              className="flex h-11 items-center gap-1.5 rounded-full bg-gold-400/15 px-4 text-sm font-bold text-gold-300 ring-1 ring-inset ring-gold-400/20 transition-colors hover:bg-gold-400/25"
            >
              <Camera size={16} strokeWidth={2.4} aria-hidden />
              Foto de hoje
            </button>
          )}
        </div>
      </div>

      <PhotoCompare days={photos.days} today={today} />

      {months.map((month) => (
        <section key={month.key} aria-label={month.label}>
          <h3 className="mb-2 flex items-baseline justify-between gap-2 px-1">
            <span className="text-[11px] font-bold uppercase tracking-widest text-zinc-400">{month.label}</span>
            <span className="text-xs font-normal text-zinc-400">{plural(month.days.length, 'dia', 'dias')}</span>
          </h3>
          <ul className="grid grid-cols-2 gap-3">
            {month.days.map((day) => (
              <DayCard key={day.date} day={day} today={today} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
