import { Scale, X } from 'lucide-react';
import { useId } from 'react';
import { cx } from '../lib/cx.js';
import { formatWeight, parseWeightInput, weightError } from '../lib/weight.js';
import { BODY } from './theme.js';
import { Card, IconBadge } from './ui.jsx';
import WeightField from './WeightField.jsx';

// Lembrete de pesagem atrasada: uma linha discreta, com o convite e o botão de dispensar.
// Cabe em uma linha a partir de 360px de largura; com texto ampliado, quebra em duas.
// Os ::before completam a área de toque de 44px do link e do botão.
function CatchUpHint({ weekday, onAccept, onDismiss }) {
  const textId = useId();
  const dismiss = () => {
    onDismiss();
    // O lembrete some: o foco volta ao título do dia, em vez de se perder no início da página.
    document.querySelector('form [data-page-title]')?.focus({ preventScroll: true });
  };
  return (
    <div
      data-weigh-in-hint
      className="flex items-center gap-1 rounded-2xl border border-white/6 bg-surface py-1.5 pl-3.5 pr-1 motion-safe:animate-fade-up"
    >
      <p className="min-w-0 flex-1 text-xs leading-snug text-zinc-300 min-[380px]:text-[13px]">
        <span id={textId}>Você não se pesou {weekday.on}.</span>{' '}
        <button
          type="button"
          onClick={onAccept}
          aria-describedby={textId}
          className="relative rounded-sm font-bold text-gold-300 underline decoration-gold-400/40 underline-offset-4 before:absolute before:-inset-x-1 before:-inset-y-3.5 before:content-[''] hover:text-gold-200 hover:decoration-gold-300"
        >
          Registrar hoje?
        </button>
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dispensar o lembrete de pesagem desta semana"
        title="Dispensar"
        className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-zinc-400 transition-colors before:absolute before:-inset-1.5 before:content-[''] hover:bg-white/6 hover:text-zinc-200 motion-reduce:transition-none"
      >
        <X size={16} strokeWidth={2.4} aria-hidden />
      </button>
    </div>
  );
}

// Topo do formulário: o cartão de pesagem (no dia da pesagem, ou até 2 dias depois quando o peso
// do dia vale pela pesagem que faltou), o lembrete de pesagem atrasada, ou nada. O estado vem de
// useWeighIn (EntryForm). `children`: o que acompanha a pesagem, abaixo do campo (o resumo da meta
// de peso e as medidas corporais).
export default function WeighInCard({ weighIn, weight, lastWeight, date, onChange, weightTag, children }) {
  const titleId = useId();
  if (weighIn.catchUp) {
    return <CatchUpHint weekday={weighIn.catchUp.weekday} onAccept={weighIn.reveal} onDismiss={weighIn.dismiss} />;
  }
  if (weighIn.placement !== 'featured') return null;

  const kg = weightError(weight) ? null : parseWeightInput(weight);
  const { featuredDay, weekday } = weighIn;

  return (
    <Card highlight aria-labelledby={titleId} data-weigh-in-card className="motion-safe:animate-fade-up">
      {/* A etiqueta fica na linha do título; o resumo, embaixo, usa a largura toda do cartão. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3">
        <span className="row-span-2">
          <IconBadge habit={BODY} />
        </span>
        <h3 id={titleId} className="self-end font-bold leading-tight text-zinc-100">
          Peso
        </h3>
        <p className="inline-flex items-center gap-1.5 self-end rounded-full bg-gold-400/12 px-2.5 py-1 text-xs font-bold text-gold-200 ring-1 ring-inset ring-gold-400/25">
          <Scale size={13} strokeWidth={2.4} aria-hidden />
          {featuredDay ? 'Dia de pesagem' : 'Pesagem da semana'}
        </p>
        <p
          className={cx(
            'col-span-2 col-start-2 self-start truncate text-sm',
            kg !== null ? BODY.text : 'text-zinc-400',
          )}
        >
          {kg !== null ? `${formatWeight(kg)} kg` : featuredDay ? 'Pesagem da semana' : `No lugar de ${weekday.name}`}
        </p>
      </div>
      <div className="mt-4">
        <WeightField
          featured
          weight={weight}
          lastWeight={lastWeight}
          date={date}
          onChange={onChange}
          focusOnMount={weighIn.focus}
          tag={weightTag}
        />
      </div>
      {children && <div className="mt-4 space-y-3">{children}</div>}
    </Card>
  );
}
