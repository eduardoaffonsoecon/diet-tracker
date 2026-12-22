import { Check } from 'lucide-react';
import { cx } from '../lib/cx.js';

const SIZE = 44;
const CENTER = SIZE / 2;
const RADIUS = 18;
const STROKE = 4;
const GAP_DEG = 4; // folga entre os arcos
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const STATUS_TEXT = {
  new: 'Novo registro',
  dirty: 'Alterações não salvas',
  filled: 'Dados do Samsung Health ainda não salvos',
  saved: 'Registro salvo',
};

// Anel do dia, ao lado do título da aba Registrar: um arco por hábito, que acende na cor dele
// quando o campo foi respondido. Registro salvo mostra um check dourado no centro (com "pop" logo
// depois de salvar); alterações não salvas, um ponto laranja no canto; só dados que o Samsung
// Health preencheu (ainda não salvos), um ponto dourado. O estado também fica em texto
// para leitores de tela (e para os testes).
export default function DayRing({ arcs, status, celebrate = false }) {
  const arcLength = (CIRCUMFERENCE * (360 / arcs.length - GAP_DEG)) / 360;
  const done = arcs.filter((arc) => arc.done).length;

  return (
    <div className="relative grid h-11 w-11 shrink-0 place-items-center">
      <svg
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="absolute inset-0 -rotate-90"
        aria-hidden
      >
        {arcs.map((arc, i) => {
          const rotate = `rotate(${(i * 360) / arcs.length + GAP_DEG / 2} ${CENTER} ${CENTER})`;
          const shared = {
            cx: CENTER,
            cy: CENTER,
            r: RADIUS,
            fill: 'none',
            stroke: arc.hex,
            strokeWidth: STROKE,
            strokeDasharray: `${arcLength} ${CIRCUMFERENCE}`,
            transform: rotate,
          };
          return (
            <g key={arc.key}>
              <circle {...shared} strokeOpacity={0.16} />
              <circle
                {...shared}
                strokeOpacity={arc.done ? 1 : 0}
                className="transition-[stroke-opacity] duration-300 motion-reduce:transition-none"
              />
            </g>
          );
        })}
      </svg>

      {status === 'saved' && (
        <Check
          size={18}
          strokeWidth={3}
          aria-hidden
          className={cx('relative text-gold-300', celebrate && 'motion-safe:animate-pop')}
        />
      )}
      {status === 'dirty' && (
        <span aria-hidden className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-orange-400" />
      )}
      {status === 'filled' && (
        <span aria-hidden className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-gold-300" />
      )}

      <span className="sr-only">
        {done} de {arcs.length} hábitos preenchidos.{' '}
      </span>
      <span className="sr-only">{STATUS_TEXT[status]}</span>
    </div>
  );
}
