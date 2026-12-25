import { NotebookPen } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { cx } from '../lib/cx.js';
import { NOTE_MAX_LENGTH, formatWeight, parseWeightInput, weightError } from '../lib/weight.js';
import { fieldClass, labelClass } from './field-styles.js';
import { BODY } from './theme.js';
import { HabitCard } from './ui.jsx';
import WeightField from './WeightField.jsx';

const NOTE_LABEL = 'Anotação do dia';

// Ação discreta que abre um campo opcional ("Peso", "Anotação"). Sozinhas na tela, as duas parecem
// cartões pequenos; dentro do cartão (`inside`), botões como os das escolhas.
// `name`: o nome completo para leitores de tela; `hint` é lido como descrição.
function RevealAction({ Icon, label, name, hint, inside, onClick }) {
  const hintId = useId();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={name}
      aria-describedby={hintId}
      className={cx(
        'flex min-h-14 min-w-0 flex-1 items-center gap-2.5 px-3.5 py-2 text-left transition duration-150 active:scale-[0.98] motion-reduce:transition-none',
        inside
          ? 'rounded-2xl bg-white/5 hover:bg-white/9'
          : 'rounded-3xl border border-white/6 bg-surface hover:bg-white/5',
      )}
    >
      <Icon size={18} strokeWidth={2.2} className={cx('shrink-0', BODY.text)} aria-hidden />
      <span className="min-w-0">
        <span className="block text-sm font-semibold leading-tight text-zinc-100">{label}</span>
        <span id={hintId} className="mt-0.5 block text-xs leading-tight text-zinc-400">
          {hint}
        </span>
      </span>
    </button>
  );
}

// Quando é a próxima pesagem, curto na tela ("Próxima: domingo") e por extenso para o leitor de tela
// ("Próxima pesagem: amanhã, domingo").
function NextHint({ next }) {
  const short = next.label.split(',')[0].replace('-feira', '');
  return (
    <>
      <span aria-hidden>Próxima: {short}</span>
      <span className="sr-only">Próxima pesagem: {next.spoken}</span>
    </>
  );
}

function NoteField({ note, onChange, hideLabel, focusOnMount }) {
  const id = useId();
  const ref = useRef(null);
  const remaining = NOTE_MAX_LENGTH - note.length;

  useEffect(() => {
    if (focusOnMount) ref.current?.focus();
    // Só ao aparecer: depois disso o foco é de quem usa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <label htmlFor={`${id}-note`} className={hideLabel ? 'sr-only' : labelClass}>
        {NOTE_LABEL}
      </label>
      <textarea
        ref={ref}
        id={`${id}-note`}
        rows={3}
        maxLength={NOTE_MAX_LENGTH}
        value={note}
        onChange={(e) => onChange({ note: e.target.value })}
        placeholder="Como foi o dia? Algo que vale lembrar…"
        aria-invalid={remaining < 0 ? true : undefined}
        aria-describedby={`${id}-note-count`}
        className={cx(fieldClass(remaining < 0), 'block resize-none leading-relaxed')}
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
  );
}

// "Corpo e notas" do formulário: peso (kg) e anotação do dia, ambos opcionais.
// Recebe os textos dos campos e devolve as alterações por onChange({ weight }) ou onChange({ note }).
//
// Sem nada preenchido são só duas ações lado a lado, "Peso" e "Anotação": cada uma abre o seu campo,
// já com o foco. Com conteúdo, o campo aparece aberto, e um campo aberto não se fecha no meio da
// edição.
//
// O peso é semanal (`weighIn`, de useWeighIn): na pesagem da semana o campo fica no cartão de
// destaque do topo (WeighInCard), e aqui sobra só a anotação.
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
  const [noteRevealed, setNoteRevealed] = useState(false);
  // Um campo que já apareceu com texto não some ao ser apagado.
  const [noteShown, setNoteShown] = useState(false);
  if (note && !noteShown) setNoteShown(true);
  const noteOpen = Boolean(note) || noteShown || noteRevealed;

  const { placement } = weighIn;
  const inline = placement === 'inline';
  const notesOnly = placement === 'featured';
  const title = notesOnly ? NOTE_LABEL : BODY.label;
  const open = noteOpen || inline || Boolean(measures);

  const weightAction = placement === 'hidden' && (
    <RevealAction
      Icon={BODY.Icon}
      label="Peso"
      name={date === today ? 'Registrar peso hoje' : 'Registrar peso neste dia'}
      hint={<NextHint next={weighIn.next} />}
      inside={open}
      onClick={weighIn.reveal}
    />
  );
  const noteAction = !noteOpen && (
    <RevealAction
      Icon={NotebookPen}
      label="Anotação"
      name="Escrever anotação do dia"
      hint="Como foi o dia?"
      inside={open}
      onClick={() => setNoteRevealed(true)}
    />
  );

  if (!open) {
    return (
      <section aria-label={title} data-body-actions className="flex gap-2">
        {weightAction}
        {noteAction}
      </section>
    );
  }

  const kg = !inline || weightError(weight) ? null : parseWeightInput(weight);
  const summary = [kg !== null && `${formatWeight(kg)} kg`, note.trim() && 'com anotação'].filter(Boolean).join(' · ');

  return (
    <HabitCard
      habit={notesOnly ? { ...BODY, Icon: NotebookPen } : BODY}
      title={title}
      summary={summary || (notesOnly ? 'Opcional' : 'Opcionais')}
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
      {weightAction && <div className="flex">{weightAction}</div>}
      {measures}
      {noteOpen ? (
        <NoteField note={note} onChange={onChange} hideLabel={notesOnly} focusOnMount={noteRevealed} />
      ) : (
        <div className="flex">{noteAction}</div>
      )}
    </HabitCard>
  );
}
