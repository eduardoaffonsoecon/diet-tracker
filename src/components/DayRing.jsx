import { Check } from 'lucide-react';
import { cx } from '../lib/cx.js';
import { BRAND, MISSED, tone } from './theme.js';

const SIZE = 56;
const CENTER = SIZE / 2;
const STROKE = 5;
const RADIUS = (SIZE - STROKE) / 2 - 0.5;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
// Folga entre os arcos, em comprimento de traço: as pontas arredondadas avançam meio traço cada.
const GAP = STROKE + 3;
// Com muitos hábitos, os arcos ficam curtos: pontas retas e folga menor.
const MANY = 8;

// Anel do dia, no cabeçalho da aba Registrar: um arco por hábito, que se preenche na cor dele quando
// o hábito é cumprido (e fica rosa, mais apagado, quando foi respondido mas não cumprido). No centro,
// quantos já foram; com o registro salvo, um check dourado. Com tudo cumprido, o anel ganha um brilho.
// Logo depois de salvar (`celebrate`), um fio dourado dá a volta e fecha o anel, e o check estala.
// Alterações não salvas: um ponto laranja no canto; só dados que o Samsung Health preencheu (ainda
// não salvos), um ponto dourado. É decorativo: a contagem e o estado estão em texto no DayHeader.
export default function DayRing({ arcs, status, celebrate = false }) {
  const many = arcs.length > MANY;
  const gap = arcs.length === 1 ? 0 : many ? 3 : GAP;
  const slot = CIRCUMFERENCE / arcs.length;
  const length = slot - gap;
  const done = arcs.filter((arc) => arc.done).length;
  const complete = arcs.length > 0 && done === arcs.length;

  return (
    <div className="relative grid h-14 w-14 shrink-0 place-items-center" aria-hidden data-day-ring>
      {/* Brilho do dia completo: só a opacidade muda. */}
      <span
        className={cx(
          'absolute inset-1 rounded-full bg-gold-400/30 blur-md transition-opacity duration-300 motion-reduce:transition-none',
          complete ? 'opacity-100' : 'opacity-0',
        )}
      />
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0 -rotate-90">
        {arcs.map((arc, i) => {
          const shown = arc.done || arc.missed;
          const shared = {
            cx: CENTER,
            cy: CENTER,
            r: RADIUS,
            fill: 'none',
            strokeWidth: STROKE,
            strokeLinecap: many ? 'butt' : 'round',
            strokeDasharray: `${length} ${CIRCUMFERENCE}`,
            transform: `rotate(${((i * slot + gap / 2) / CIRCUMFERENCE) * 360} ${CENTER} ${CENTER})`,
          };
          return (
            <g key={arc.key} data-arc={arc.key} data-state={arc.done ? 'done' : arc.missed ? 'missed' : 'empty'}>
              <circle {...shared} stroke={tone(arc.hex)} strokeOpacity={0.18} />
              {/* O arco cresce do começo ao fim quando o hábito é marcado, e recolhe ao desmarcar. */}
              <circle
                {...shared}
                stroke={arc.missed && !arc.done ? MISSED.hex : tone(arc.hex)}
                strokeDashoffset={shown ? 0 : length}
                opacity={shown ? (arc.done ? 1 : 0.55) : 0}
                className="transition-[stroke-dashoffset,opacity] duration-300 ease-out motion-reduce:transition-none"
              />
            </g>
          );
        })}
        {celebrate && (
          <circle
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            fill="none"
            stroke={tone(BRAND.goldLight)}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            style={{ '--dash': CIRCUMFERENCE }}
            className="motion-safe:animate-ring-close motion-reduce:hidden"
          />
        )}
      </svg>

      {status === 'saved' ? (
        <Check
          size={22}
          strokeWidth={3}
          className={cx(
            'relative text-gold-300',
            celebrate && 'motion-safe:animate-pop motion-safe:[animation-delay:160ms]',
          )}
        />
      ) : (
        <span className="relative text-lg font-extrabold leading-none tabular-nums text-zinc-100">{done}</span>
      )}
      {status === 'dirty' && (
        <span className="absolute right-0 top-0 h-2 w-2 rounded-full bg-orange-400 ring-2 ring-ink" />
      )}
      {status === 'filled' && (
        <span className="absolute right-0 top-0 h-2 w-2 rounded-full bg-gold-300 ring-2 ring-ink" />
      )}
    </div>
  );
}
