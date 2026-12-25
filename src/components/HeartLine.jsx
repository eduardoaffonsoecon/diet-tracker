import { useSteps } from './steps-context.js';
import { HEART } from './theme.js';

// "72 bpm em média hoje · pico de 138 às 18:42": os batimentos do dia no cartão de passos do Registrar. Só
// aparece quando o relógio mediu alguma coisa nesse dia.
export default function HeartLine({ date, today }) {
  const day = useSteps().heart[date];
  if (!day) return null;
  return (
    <p data-heart-line className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400">
      <HEART.Icon size={13} strokeWidth={2.4} className={HEART.text} aria-hidden />
      <span>
        <span className="font-semibold tabular-nums text-zinc-200">{day.avg} bpm</span> em média
        {date === today && ' hoje'} · pico de{' '}
        <span className="font-semibold tabular-nums text-zinc-200">{day.max}</span>
        {day.maxAt && ` às ${day.maxAt}`}
      </span>
    </p>
  );
}
