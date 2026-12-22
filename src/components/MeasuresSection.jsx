import { CircleAlert, CircleHelp, Plus, Ruler } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { cx } from '../lib/cx.js';
import { formatDayMonth } from '../lib/dates.js';
import {
  MEASURES,
  MEASURE_TIPS,
  formatMeasure,
  formatMeasureChange,
  measureError,
  parseMeasureInput,
  sanitizeMeasureInput,
} from '../lib/measures.js';
import { fieldClass } from './field-styles.js';
import { BODY } from './theme.js';

const eyebrow = 'text-[11px] font-bold uppercase tracking-widest text-zinc-400';

// Data do último registro de alguma medida ({ waist: { date, value }, … }), ou null.
const latestDate = (last) =>
  Object.values(last).reduce((latest, record) => (latest && latest > record.date ? latest : record.date), null);

// Texto abaixo de um campo: a variação desde o último registro da medida, ou esse registro.
function MeasureHint({ id, text, last }) {
  const error = measureError(text);
  const cm = error ? null : parseMeasureInput(text);
  return (
    <p id={id} className="mt-1 min-h-4 px-1 text-[11px] leading-tight tabular-nums text-zinc-400">
      {error ? (
        <span className="flex items-center gap-1 font-semibold text-rose-300">
          <CircleAlert size={12} className="shrink-0" aria-hidden />
          {error}
        </span>
      ) : cm !== null && last ? (
        <>
          <span className="font-semibold text-zinc-200">{formatMeasureChange(cm - last.value)} cm</span> desde{' '}
          {formatDayMonth(last.date)}
        </>
      ) : last ? (
        `última: ${formatMeasure(last.value)} · ${formatDayMonth(last.date)}`
      ) : (
        cm === null && 'opcional'
      )}
    </p>
  );
}

// Onde passar a fita em cada medida, e o que vale para todas.
function TapeGuide({ id }) {
  return (
    <div id={id} className="rounded-2xl bg-white/4 px-3.5 py-3 motion-safe:animate-fade-up" data-tape-guide>
      <dl className="space-y-2 text-xs leading-snug">
        {MEASURES.map((measure) => (
          <div key={measure.key}>
            <dt className="inline font-bold text-zinc-100">{measure.label}: </dt>
            <dd className="inline text-zinc-300">{measure.where}</dd>
          </div>
        ))}
      </dl>
      <ul className="mt-3 space-y-1 border-t border-white/6 pt-3 text-xs leading-snug text-zinc-400">
        {MEASURE_TIPS.map((tip) => (
          <li key={tip} className="flex gap-2">
            <span aria-hidden className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-gold-400/70" />
            {tip}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Medidas corporais do dia no formulário: cintura, quadril, peito, braço e coxa, em centímetros.
// Todas opcionais. Fechada, é só um convite (no cartão de pesagem) ou um link; aberta, mostra os
// campos, cada um com o último registro daquela medida, e o guia de onde passar a fita.
//
// `inputs`: os textos dos campos ({ waist: '84,5', … }); onChange devolve o objeto inteiro.
// `last`: o último registro de cada medida antes deste dia (lastMeasuresBefore).
// `open`: os campos estão à mostra (o dia tem medidas, ou a pessoa pediu); onOpen abre.
// `focus`: acabou de ser aberta por um toque, e o primeiro campo recebe o foco.
// `invite`: 'card' (convite com ícone, no dia de pesagem) ou 'link' (só o link).
export default function MeasuresSection({ inputs, last, open, onOpen, onChange, focus = false, invite = 'card' }) {
  const id = useId();
  const firstRef = useRef(null);
  const [guide, setGuide] = useState(false);

  useEffect(() => {
    if (open && focus) firstRef.current?.focus();
    // Só ao abrir: depois disso o foco é de quem usa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) {
    const lastDate = latestDate(last);
    if (invite === 'link') {
      return (
        <div className="flex justify-end" data-measures-invite>
          <button
            type="button"
            onClick={onOpen}
            className={cx(
              BODY.light,
              "relative -mr-1 inline-flex items-center gap-1 rounded-lg px-1 py-1 text-[13px] font-semibold underline decoration-slate-300/30 underline-offset-4 before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-[''] hover:decoration-slate-200",
            )}
          >
            <Plus size={14} strokeWidth={2.6} aria-hidden />
            Registrar medidas
          </button>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-3 rounded-2xl bg-white/4 px-3.5 py-3" data-measures-invite>
        <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', BODY.badge)}>
          <Ruler size={18} strokeWidth={2.2} aria-hidden />
        </span>
        <p className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-zinc-100">Medidas</span>
          <span className="block text-xs leading-snug text-zinc-400">
            {lastDate ? `Opcional · últimas em ${formatDayMonth(lastDate)}` : 'Opcional · cintura, quadril e mais'}
          </span>
        </p>
        <button
          type="button"
          onClick={onOpen}
          aria-label="Adicionar medidas"
          className="btn-secondary relative inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3.5 text-sm font-bold transition-colors before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']"
        >
          <Plus size={15} strokeWidth={2.6} aria-hidden />
          Adicionar
        </button>
      </div>
    );
  }

  return (
    <div role="group" aria-labelledby={`${id}-title`} data-measures className="motion-safe:animate-fade-up">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p id={`${id}-title`} className={eyebrow}>
          Medidas (cm) · opcionais
        </p>
        <button
          type="button"
          onClick={() => setGuide((shown) => !shown)}
          aria-expanded={guide}
          aria-controls={guide ? `${id}-guide` : undefined}
          className="relative inline-flex items-center gap-1 rounded-lg py-1 text-[13px] font-semibold text-gold-300 underline decoration-gold-400/40 underline-offset-4 before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-[''] hover:text-gold-200 hover:decoration-gold-300"
        >
          <CircleHelp size={14} strokeWidth={2.4} aria-hidden />
          Onde medir
        </button>
      </div>
      {guide && (
        <div className="mb-3">
          <TapeGuide id={`${id}-guide`} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-x-2.5 gap-y-2">
        {MEASURES.map((measure, index) => {
          const text = inputs[measure.key];
          const error = measureError(text);
          return (
            <div key={measure.key} className="min-w-0">
              <label htmlFor={`${id}-${measure.key}`} className="mb-1 block px-1 text-xs font-semibold text-zinc-300">
                {measure.label}
              </label>
              <div className="relative">
                <input
                  ref={index === 0 ? firstRef : undefined}
                  id={`${id}-${measure.key}`}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={text}
                  onChange={(event) => onChange({ ...inputs, [measure.key]: sanitizeMeasureInput(event.target.value) })}
                  placeholder="—"
                  aria-invalid={error ? true : undefined}
                  aria-describedby={`${id}-${measure.key}-hint`}
                  className={cx(fieldClass(error), 'h-12 px-3.5 py-0 pr-10 text-lg font-semibold tabular-nums')}
                />
                <span
                  className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-xs font-semibold text-zinc-400"
                  aria-hidden
                >
                  cm
                </span>
              </div>
              <MeasureHint id={`${id}-${measure.key}-hint`} text={text} last={last[measure.key]} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
