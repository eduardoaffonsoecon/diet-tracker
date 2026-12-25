import { Camera, Check, CircleHelp, Lock } from 'lucide-react';
import { useId, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { formatDayMonth, todayISO } from '../../lib/dates.js';
import { photoPlan } from '../../lib/photo-schedule.js';
import { POSES, POSE_LABELS, POSE_PHRASES, photoAlt } from '../../lib/photos.js';
import { Card } from '../ui.jsx';
import DrivePlace from '../DrivePlace.jsx';
import { useSettings } from '../settings-context.js';
import { photoOverlays } from './overlays.js';
import { usePhotoURL, usePhotos } from './photo-store.js';
import PoseFigure from './PoseFigure.jsx';

const timeOf = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
};

// O convite de uma pose num dia sem nenhuma foto: a silhueta pequena, a pose e "Tirar foto", em uma
// linha baixa. Em telas estreitas o desenho da câmera sai, para o texto caber.
function CompactInvite({ pose }) {
  return (
    <span aria-hidden className="flex h-full items-center gap-3 px-3.5">
      <span className="h-11 shrink-0">
        <PoseFigure pose={pose} fill={0.28} rim={5} />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold leading-tight text-zinc-100">{POSE_LABELS[pose]}</span>
        <span className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap text-[13px] font-bold leading-tight text-gold-300">
          <Camera size={14} strokeWidth={2.4} className="max-[359px]:hidden" />
          Tirar foto
        </span>
      </span>
    </span>
  );
}

// Um quadro por pose. Sem nenhuma foto no dia (`compact`), uma linha baixa com o convite; com foto, a
// miniatura 3:4, que abre o visualizador (refazer e excluir ficam lá), e a silhueta grande na pose
// que falta. O botão é o mesmo em todos os estados, então o foco volta para ele depois da câmera.
function Slot({ pose, meta, date, today, compact, disabled, loading }) {
  const shape = compact ? 'h-16' : 'aspect-[3/4]';
  const url = usePhotoURL(meta, 'thumb');
  // Texto e hora só existem para um quadro com foto.
  const alt = meta ? photoAlt(pose, date, today) : '';
  const time = meta && timeOf(meta.takenAt);

  // Enquanto o acervo é lido (um instante ao abrir o app), o quadro fica neutro: sem oferecer
  // "Tirar foto" para um dia que talvez já tenha a foto.
  if (loading) {
    return <div aria-hidden className={cx('w-full rounded-2xl bg-white/4 motion-safe:animate-pulse', shape)} />;
  }

  const open = () => {
    if (meta) photoOverlays.openViewer({ date, pose });
    else photoOverlays.openCapture({ date, pose });
  };

  return (
    <button
      type="button"
      data-photo-slot={pose}
      data-filled={meta ? '' : undefined}
      disabled={disabled}
      onClick={open}
      aria-label={meta ? undefined : `Tirar foto ${POSE_PHRASES[pose]}`}
      className={cx(
        'group relative flex w-full flex-col overflow-hidden rounded-2xl text-left transition duration-150 motion-reduce:transition-none',
        shape,
        meta
          ? 'bg-black ring-1 ring-inset ring-gold-400/25 hover:ring-gold-300/50'
          : 'border border-dashed border-gold-400/30 bg-white/3 hover:border-gold-300/60 hover:bg-white/5',
        !disabled && 'active:scale-[0.98]',
        disabled && 'opacity-50',
      )}
    >
      {meta ? (
        <>
          {url ? (
            <img src={url} alt={alt} decoding="async" className="absolute inset-0 h-full w-full object-contain" />
          ) : (
            <>
              <span className="sr-only">{alt}</span>
              <span aria-hidden className="absolute inset-0 bg-white/4 motion-safe:animate-pulse" />
            </>
          )}
          <span className="sr-only">{time ? `, tirada às ${time}` : ''}. Toque para ampliar</span>
          <span
            aria-hidden
            data-dark
            className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-linear-to-t from-black/80 via-black/30 to-transparent px-3 pb-2.5 pt-8"
          >
            <span className="text-sm font-bold text-zinc-50">{POSE_LABELS[pose]}</span>
            {time && <span className="text-xs font-semibold tabular-nums text-zinc-300">{time}</span>}
          </span>
          <span
            aria-hidden
            className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-gold-400 text-zinc-950 shadow-md shadow-black/50"
          >
            <Check size={14} strokeWidth={3.2} />
          </span>
        </>
      ) : compact ? (
        <CompactInvite pose={pose} />
      ) : (
        <span aria-hidden className="flex min-h-0 flex-1 flex-col items-center p-3">
          <span className="self-start text-[11px] font-bold uppercase tracking-widest text-zinc-400">
            {POSE_LABELS[pose]}
          </span>
          <span className="relative mt-1 grid min-h-0 w-full flex-1 place-items-center">
            <span className="absolute bottom-0 left-1/2 h-3 w-20 -translate-x-1/2 rounded-[50%] bg-gold-400/20 blur-md" />
            <PoseFigure pose={pose} className="relative" />
          </span>
          <span className="mt-2.5 flex h-9 items-center gap-1.5 rounded-full bg-gold-400/15 px-3.5 text-sm font-bold text-gold-300 ring-1 ring-inset ring-gold-400/20 transition-colors group-hover:bg-gold-400/25">
            <Camera size={15} strokeWidth={2.4} />
            Tirar foto
          </span>
        </span>
      )}
    </button>
  );
}

// "Próximas em 10/01", para um dia entre um par de fotos e o seguinte: uma linha baixa, com "Tirar agora"
// para quem quiser uma foto extra.
function WaitingRow({ titleId, next, onOpen }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gold-400/15 text-gold-300">
        <Camera size={20} strokeWidth={2.2} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <h3 id={titleId} className="font-bold leading-tight text-zinc-100">
          Fotos de progresso
        </h3>
        <p className="text-sm leading-snug text-zinc-400">Próximas em {formatDayMonth(next)}</p>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="flex h-11 shrink-0 items-center rounded-full border border-white/8 bg-white/4 px-3.5 text-xs font-bold text-zinc-200 transition-colors hover:bg-white/8"
      >
        Tirar agora
      </button>
    </div>
  );
}

// Cartão "Fotos de progresso" da aba Registrar: frente e lado do dia escolhido, uma vez a cada duas
// semanas (lib/photo-schedule.js). Entre um par e outro, só a linha com a próxima data.
// As fotos são gravadas na hora, no acervo deste aparelho (lib/photos.js): não fazem parte do registro,
// não dependem do botão Salvar e não deixam o formulário "com alterações".
export default function PhotosCard({ date, today = todayISO() }) {
  const titleId = useId();
  const photos = usePhotos();
  const { weighInDay } = useSettings();
  const [asked, setAsked] = useState(null); // o dia em que a pessoa tocou em "Tirar agora"
  const day = photos.byDate.get(date);
  const taken = POSES.filter((pose) => day?.[pose]).length;
  const future = date > today;
  const blocked = future || !photos.available;

  const summary = !photos.ready
    ? null
    : !photos.available
      ? 'Indisponível neste navegador'
      : future
        ? 'Só de hoje ou de dias que já passaram'
        : ['Uma vez a cada duas semanas', '1 de 2 fotos', 'Frente e lado prontas'][taken];

  const plan = photoPlan([...photos.byDate.keys()], date, weighInDay);
  if (photos.ready && !blocked && taken === 0 && !plan.due && asked !== date) {
    return (
      <Card aria-labelledby={titleId} data-photos-card data-photos-waiting>
        <WaitingRow titleId={titleId} next={plan.next} onOpen={() => setAsked(date)} />
      </Card>
    );
  }

  return (
    <Card highlight aria-labelledby={titleId} data-photos-card>
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gold-400/15 text-gold-300">
          <Camera size={20} strokeWidth={2.2} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="font-bold leading-tight text-zinc-100">
            Fotos de progresso
          </h3>
          {summary && (
            <p className={cx('text-sm leading-snug', taken > 0 && !blocked ? 'text-gold-400' : 'text-zinc-400')}>
              {summary}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => photoOverlays.openGuide()}
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-white/8 bg-white/4 px-3 text-xs font-bold text-zinc-200 transition-colors hover:bg-white/8"
        >
          <CircleHelp size={16} strokeWidth={2.2} className="text-gold-300" aria-hidden />
          Como tirar
        </button>
      </div>

      <div className={cx('grid grid-cols-2', taken > 0 ? 'mt-4 gap-3' : 'mt-3 gap-2')}>
        {POSES.map((pose) => (
          <Slot
            key={pose}
            pose={pose}
            meta={day?.[pose] ?? null}
            date={date}
            today={today}
            compact={taken === 0}
            disabled={blocked}
            loading={!photos.ready}
          />
        ))}
      </div>

      {/* Onde as fotos ficam: só para quem nunca tirou uma (depois disso, Ajustes explica). */}
      {photos.ready && (!photos.available || photos.count === 0) && (
        <p className="mt-2.5 flex items-start gap-1.5 text-xs leading-snug text-zinc-400">
          <Lock size={13} strokeWidth={2.4} className="mt-px shrink-0 text-gold-300" aria-hidden />
          {photos.available ? (
            <DrivePlace
              off="Ficam neste aparelho. O backup leva junto."
              on="Ficam neste aparelho e no seu Google Drive."
            />
          ) : (
            'Este navegador não deixa o app guardar fotos (janela anônima?).'
          )}
        </p>
      )}
    </Card>
  );
}
