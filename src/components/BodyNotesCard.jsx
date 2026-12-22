import { NotebookPen, Plus } from 'lucide-react';
import { useId } from 'react';
import { cx } from '../lib/cx.js';
import { NOTE_MAX_LENGTH, formatWeight, parseWeightInput, weightError } from '../lib/weight.js';
import { fieldClass, labelClass } from './field-styles.js';
import NextWeighIn from './NextWeighIn.jsx';
import { BODY } from './theme.js';
import { HabitCard } from './ui.jsx';
import WeightField from './WeightField.jsx';

// Fora do dia de pesagem, o peso fica atrás deste link: a linha diz quando é a próxima pesagem
// e deixa registrar um peso extra. O ::before do botão completa a área de toque de 44px.
function WeighInRow({ next, today, onReveal }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1" data-weigh-in-row>
      <p className="text-xs text-zinc-400">
        Próxima pesagem:{' '}
        <span className="font-semibold text-zinc-200">
          <NextWeighIn next={next} />
        </span>
      </p>
      <button
        type="button"
        onClick={onReveal}
        className={cx(
          BODY.light,
          "relative -mr-1 inline-flex items-center gap-1 rounded-lg px-1 py-1 text-[13px] font-semibold underline decoration-slate-300/30 underline-offset-4 before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-[''] hover:decoration-slate-200",
        )}
      >
        <Plus size={14} strokeWidth={2.6} aria-hidden />
        {today ? 'Registrar peso hoje' : 'Registrar peso neste dia'}
      </button>
    </div>
  );
}

// Cartão "Corpo e notas" do formulário: peso (kg) e anotação do dia, ambos opcionais.
// Recebe os textos dos campos e devolve as alterações por onChange({ weight }) ou onChange({ note }).
//
// O peso é semanal (`weighIn`, de useWeighIn): na pesagem da semana o campo fica no cartão de
// destaque do topo (WeighInCard) e este cartão cuida só da anotação; nos outros dias o campo só
// aparece aqui se o dia já tem peso ou depois do toque em "Registrar peso hoje".
// weightTag: etiqueta ao lado do rótulo do peso (o peso veio do Samsung Health).
// goal: o resumo da meta de peso, logo abaixo do campo de peso; measures: as medidas corporais
// (os campos, ou o link para abri-los), quando não estão no cartão de destaque.
export default function BodyNotesCard({
  weight,
  note,
  lastWeight,
  date,
  today,
  weighIn,
  onChange,
  weightTag,
  goal,
  measures,
}) {
  const id = useId();
  const { placement } = weighIn;
  const inline = placement === 'inline';
  const notesOnly = placement === 'featured';
  const kg = !inline || weightError(weight) ? null : parseWeightInput(weight);
  const remaining = NOTE_MAX_LENGTH - note.length;
  const summary = [kg !== null && `${formatWeight(kg)} kg`, note.trim() && 'com anotação'].filter(Boolean).join(' · ');

  return (
    <HabitCard
      habit={notesOnly ? { ...BODY, Icon: NotebookPen } : BODY}
      title={notesOnly ? 'Anotação do dia' : BODY.label}
      summary={summary || (notesOnly ? 'Opcional' : inline ? 'Peso e anotação do dia' : 'Anotação do dia')}
      summaryClass={summary ? BODY.text : undefined}
    >
      {inline && (
        <WeightField
          weight={weight}
          lastWeight={lastWeight}
          date={date}
          onChange={onChange}
          focusOnMount={weighIn.focus}
          tag={weightTag}
        />
      )}
      {inline && goal}
      {placement === 'hidden' && <WeighInRow next={weighIn.next} today={date === today} onReveal={weighIn.reveal} />}
      {measures}

      <div>
        <label htmlFor={`${id}-note`} className={notesOnly ? 'sr-only' : labelClass}>
          Anotação do dia
        </label>
        <textarea
          id={`${id}-note`}
          rows={3}
          maxLength={NOTE_MAX_LENGTH}
          value={note}
          onChange={(e) => onChange({ note: e.target.value })}
          placeholder="Como foi o dia? Algo que vale lembrar…"
          aria-describedby={`${id}-note-count`}
          className={cx(fieldClass(false), 'block resize-none leading-relaxed')}
        />
        <p
          id={`${id}-note-count`}
          className={cx(
            'mt-1.5 px-1 text-right text-xs tabular-nums',
            remaining <= 20 ? 'font-semibold text-orange-400' : 'text-zinc-400',
          )}
        >
          <span aria-hidden>
            {note.length}/{NOTE_MAX_LENGTH}
          </span>
          <span className="sr-only">
            {note.length} de {NOTE_MAX_LENGTH} caracteres
          </span>
        </p>
      </div>
    </HabitCard>
  );
}
