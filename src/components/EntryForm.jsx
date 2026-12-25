import { Check, CircleAlert, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cx } from '../lib/cx.js';
import {
  EXERCISE_DURATIONS,
  EXERCISE_TYPES,
  GENERIC_EXERCISE,
  SLEEP_OK,
  SLEEP_OPTIONS,
  STUDY_OPTIONS,
} from '../lib/constants.js';
import { formatDayMonthLong, formatWeekdayName, relativeDayLabel, todayISO } from '../lib/dates.js';
import { hasExercise } from '../lib/entries.js';
import {
  hasMeasureInput,
  inputsToMeasures,
  lastMeasuresBefore,
  measuresError,
  measuresToInputs,
} from '../lib/measures.js';
import { NOTE_MAX_LENGTH, lastWeightBefore, parseWeightInput, weightError, weightToInput } from '../lib/weight.js';
import BodyNotesCard from './BodyNotesCard.jsx';
import DayRing from './DayRing.jsx';
import GoalSummary from './GoalSummary.jsx';
import HabitsCard from './habits/HabitsCard.jsx';
import { useHabitDay } from './habits/use-habit-day.js';
import { HealthNote, HealthTag } from './HealthAutofill.jsx';
import { useHealthAutofill } from './health-autofill.js';
import MealsRow from './meals/MealsRow.jsx';
import MeasuresSection from './MeasuresSection.jsx';
import PhotosCard from './photos/PhotosCard.jsx';
import PrivateDayCard from './PrivateDayCard.jsx';
import StepsCard from './StepsCard.jsx';
import { BUTTON, EXERCISE_ICONS, HABITS, MISSED, SLEEP_TONES } from './theme.js';
import { Card, ChoiceGroup, HabitCard, HabitRow, IconBadge, Spinner, Switch } from './ui.jsx';
import { useWeighIn } from './use-weigh-in.js';
import WeighInCard from './WeighInCard.jsx';

// Campos de texto do formulário: o registro já chega normalizado (lib/entries.js), mas um valor
// que não é texto nunca pode chegar ao .trim() abaixo.
const text = (value) => (typeof value === 'string' ? value : '');

// Registro com minutos de exercício mas sem tipo (vale como exercício: lib/entries.js). No
// formulário ele aparece com o tipo "Outro" (GENERIC_EXERCISE), e salvar mantém os minutos.
const exerciseLabel = (type) => (type === GENERIC_EXERCISE ? 'Exercício' : type);

const fieldsFrom = (entry) => ({
  diet: entry?.diet ?? true,
  exercise: hasExercise(entry) ? (text(entry.exercise).trim() ? entry.exercise : GENERIC_EXERCISE) : '',
  exerciseMinutes: hasExercise(entry) ? entry.exerciseMinutes : 0,
  sleepCategory: text(entry?.sleepCategory),
  studied: entry?.studied ?? false,
  studyHours: text(entry?.studyHours),
  cheatMeal: entry?.cheatMeal ?? false,
  cheatMealDesc: text(entry?.cheatMealDesc),
  weight: weightToInput(entry?.weight),
  note: text(entry?.note),
  measures: measuresToInputs(entry?.measures),
});

// Converte o estado do formulário no formato gravado no Firebase.
const toEntryFields = (f) => ({
  diet: f.diet,
  exercise: f.exercise && f.exercise !== GENERIC_EXERCISE && f.exerciseMinutes > 0 ? f.exercise : null,
  exerciseMinutes: f.exercise ? f.exerciseMinutes : 0,
  sleepCategory: f.sleepCategory,
  sleepOk: SLEEP_OK.includes(f.sleepCategory),
  cheatMeal: f.cheatMeal,
  cheatMealDesc: f.cheatMeal ? f.cheatMealDesc.trim() || null : null,
  studied: f.studied,
  studyHours: f.studied ? f.studyHours : null,
  // Opcionais: undefined apaga o valor anterior ao mesclar com o registro e some do JSON gravado.
  weight: parseWeightInput(f.weight) ?? undefined,
  note: f.note.trim() || undefined,
  measures: inputsToMeasures(f.measures),
});

const sameFields = (a, b) => JSON.stringify(toEntryFields(a)) === JSON.stringify(toEntryFields(b));

// Opções do formulário mais os tipos ou as durações gravados (ou preenchidos pelo Samsung Health) que
// não estão entre elas (registro sem tipo, ou de outra versão do app), para que apareçam marcados
// e não se percam ao salvar.
function exerciseTypeOptions(...extraTypes) {
  const options = EXERCISE_TYPES.map((t) => ({ ...t, Icon: EXERCISE_ICONS[t.value] }));
  for (const type of extraTypes) {
    if (type && !options.some((o) => o.value === type)) {
      const label = type === GENERIC_EXERCISE ? 'Outro' : type;
      options.push({ value: type, label, Icon: HABITS.exercise.Icon });
    }
  }
  return options;
}

function durationOptions(...extraMinutes) {
  const extra = extraMinutes.filter((m) => m && !EXERCISE_DURATIONS.some((d) => d.value === m));
  if (!extra.length) return EXERCISE_DURATIONS;
  return [...EXERCISE_DURATIONS, ...[...new Set(extra)].map((m) => ({ value: m, label: `${m} min` }))].sort(
    (a, b) => a.value - b.value,
  );
}

function validate(f) {
  if (f.exercise && !f.exerciseMinutes) return 'Escolha a duração do exercício.';
  if (f.studied && !f.studyHours) return 'Escolha quanto tempo você estudou.';
  if (weightError(f.weight)) return weightError(f.weight);
  if (measuresError(f.measures)) return measuresError(f.measures);
  if (f.note.length > NOTE_MAX_LENGTH) return `A anotação pode ter até ${NOTE_MAX_LENGTH} caracteres.`;
  return null;
}

// Mensagem do rodapé. O detalhe do peso (e de cada medida) já aparece ao lado do campo; aqui basta
// dizer o que fazer.
const footerMessage = (error, fields) => {
  if (error && error === weightError(fields.weight)) return 'Corrija o peso para salvar.';
  if (error && error === measuresError(fields.measures)) return 'Corrija as medidas para salvar.';
  return error;
};

const eyebrow = 'text-[11px] font-bold uppercase tracking-widest';
const invalidGroup = '-m-2 rounded-2xl p-2 ring-1 ring-rose-400/50 ring-inset';

// Mesmo visual de disabled:bg-none disabled:bg-zinc-800…, mas o botão continua focável (aria-disabled).
const blockedButton = 'bg-zinc-800 text-zinc-500 shadow-none';

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// A faixa da semana fica fora do formulário (App.jsx): o formulário é montado de novo a cada dia,
// e a faixa, não, para o foco do teclado continuar nela ao trocar de data.
export default function EntryForm({
  date,
  today = todayISO(),
  existing,
  entriesByDate,
  onSave,
  onSaveHabits,
  onUnsavedChange,
  onSettingsChange,
  onOpenSettings,
  saving,
  justSaved = false,
}) {
  const [fields, setFields] = useState(() => fieldsFrom(existing));
  // Hábitos personalizados: gravam na hora num dia já salvo; num dia novo, sobem com o registro.
  const habitDay = useHabitDay({ date, existing, onSaveHabits });
  const saved = fieldsFrom(existing);
  // No app Android, sono, exercício e peso do Samsung Health entram sozinhos nos campos vazios.
  const health = useHealthAutofill({ date, today, fields, setFields, saved });
  const set = (patch) => {
    health.touch(patch);
    setFields((f) => ({ ...f, ...patch }));
  };
  const healthTag = (key) => health.auto[key] && <HealthTag field={key} />;
  const id = useId();
  const formRef = useRef(null);

  const error = validate(fields);
  // Algo diferente do que está gravado (ou do formulário em branco, num dia sem registro)? O que
  // o Samsung Health preencheu é salvo junto, mas sozinho não conta como alteração da pessoa.
  const unsaved = !sameFields(fields, saved);
  const unsavedByUser = !sameFields(health.userFields, saved);
  const dirty = !existing || unsaved;
  const dayLabel = relativeDayLabel(date, today);

  // O App precisa saber disso na virada do dia (não troca a data de um formulário em edição).
  useEffect(() => {
    onUnsavedChange?.(unsavedByUser);
  }, [unsavedByUser, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange?.(false), [onUnsavedChange]);
  const sleepOption = SLEEP_OPTIONS.find((o) => o.value === fields.sleepCategory);
  const studyOption = STUDY_OPTIONS.find((o) => o.value === fields.studyHours);
  const lastWeight = lastWeightBefore(entriesByDate.values(), date);
  // Pesagem semanal: onde o campo de peso aparece neste dia (destaque, "Corpo e notas" ou só o link).
  const weighIn = useWeighIn({ date, today, weight: fields.weight, savedWeight: saved.weight, entriesByDate });
  // Medidas corporais: abertas quando o dia já tem alguma, ou depois do toque no convite.
  const [measuresOpen, setMeasuresOpen] = useState(() => hasMeasureInput(saved.measures));
  const [measuresRevealed, setMeasuresRevealed] = useState(false);
  const lastMeasures = useMemo(() => lastMeasuresBefore(entriesByDate.values(), date), [entriesByDate, date]);
  const featured = weighIn.placement === 'featured';
  // Acompanham a pesagem: o resumo da meta de peso e as medidas (convite no dia de pesagem; link
  // junto do campo de peso nos outros dias; sempre os campos quando o dia tem medidas).
  const goalSummary = (
    <GoalSummary
      entries={entriesByDate}
      today={today}
      draft={{ date, weight: fields.weight }}
      onSettingsChange={onSettingsChange}
    />
  );
  const measuresSection = (featured || measuresOpen || weighIn.placement === 'inline') && (
    <MeasuresSection
      inputs={fields.measures}
      last={lastMeasures}
      open={measuresOpen}
      focus={measuresRevealed}
      invite={featured ? 'card' : 'link'}
      onOpen={() => {
        setMeasuresOpen(true);
        setMeasuresRevealed(true);
      }}
      onChange={(measures) => set({ measures })}
    />
  );

  const durationMissing = Boolean(fields.exercise) && !fields.exerciseMinutes;
  const studyMissing = Boolean(fields.studied) && !fields.studyHours;
  const blocked = Boolean(error) || !dirty || saving;
  const status = !existing ? 'new' : unsavedByUser ? 'dirty' : unsaved ? 'filled' : 'saved';

  const ringArcs = [
    { key: 'diet', hex: HABITS.diet.hex, done: typeof fields.diet === 'boolean' },
    { key: 'sleep', hex: HABITS.sleep.hex, done: Boolean(fields.sleepCategory) },
    { key: 'exercise', hex: HABITS.exercise.hex, done: Boolean(fields.exercise && fields.exerciseMinutes) },
    { key: 'study', hex: HABITS.study.hex, done: Boolean(fields.studied && fields.studyHours) },
  ];

  // Leva o foco (e a rolagem) ao primeiro grupo ou campo que impede o salvamento.
  const focusFirstInvalid = () => {
    const target = formRef.current?.querySelector('[data-invalid] button, [aria-invalid="true"]');
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };

  const submit = (event) => {
    event.preventDefault();
    if (saving) return;
    if (error) focusFirstInvalid();
    else if (dirty) onSave({ ...toEntryFields(fields), ...habitDay.forSave() });
  };

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="space-y-3 motion-safe:animate-fade-up">
      <div className="flex items-center justify-between gap-3 px-1 pt-2">
        <div className="min-w-0">
          <h2
            tabIndex={-1}
            data-page-title
            className="text-2xl font-extrabold tracking-tight text-zinc-50 outline-hidden"
          >
            {dayLabel ?? formatWeekdayName(date)}
          </h2>
          <p className="text-sm text-zinc-400">
            {dayLabel ? `${formatWeekdayName(date)}, ${formatDayMonthLong(date)}` : formatDayMonthLong(date)}
          </p>
        </div>
        <DayRing arcs={ringArcs} status={status} celebrate={justSaved && status === 'saved'} />
      </div>

      {/* Dia de pesagem (ou lembrete de pesagem atrasada): o peso em destaque, antes dos hábitos. */}
      <WeighInCard
        weighIn={weighIn}
        weight={fields.weight}
        lastWeight={lastWeight}
        date={date}
        onChange={set}
        weightTag={healthTag('weight')}
      >
        {goalSummary}
        {measuresSection}
      </WeighInCard>

      {/* Passos do dia (Samsung Health): só leitura, fora dos campos do registro. */}
      <StepsCard date={date} today={today} />

      {/* O que o Samsung Health preencheu (e os números do relógio). */}
      <HealthNote suggestion={health.suggestion} filled={Object.keys(health.auto)} />

      {/* Dieta */}
      <Card>
        <div className="flex items-center gap-3">
          <IconBadge habit={HABITS.diet} />
          <div className="flex-1">
            <h3 className="font-bold leading-tight text-zinc-100">Dieta</h3>
            <p className="text-sm text-zinc-400">Seguiu o plano alimentar?</p>
          </div>
        </div>
        <div className="mt-4">
          <ChoiceGroup
            label="Dieta"
            size="lg"
            value={fields.diet}
            emptyValue={fields.diet}
            onChange={(diet) => set({ diet })}
            options={[
              { value: true, label: 'Segui', Icon: Check, activeClass: HABITS.diet.solid },
              { value: false, label: 'Escapei', Icon: X, activeClass: MISSED.solid },
            ]}
          />
        </div>
      </Card>

      {/* Diário de refeições: a foto é gravada na hora e só neste aparelho, fora do registro do dia. */}
      <MealsRow date={date} today={today} />

      {/* Exercício */}
      <HabitCard
        habit={HABITS.exercise}
        title="Atividade física"
        summary={
          fields.exercise
            ? `${exerciseLabel(fields.exercise)}${fields.exerciseMinutes ? ` · ${fields.exerciseMinutes} min` : ''}`
            : 'Nenhuma atividade'
        }
        summaryClass={fields.exercise ? HABITS.exercise.text : undefined}
        right={healthTag('exercise')}
      >
        <ChoiceGroup
          label="Tipo de exercício"
          size="lg"
          value={fields.exercise}
          activeClass={HABITS.exercise.solid}
          onChange={(exercise) => set({ exercise, exerciseMinutes: exercise ? fields.exerciseMinutes : 0 })}
          options={exerciseTypeOptions(saved.exercise, ...health.offered.exercise)}
        />
        {fields.exercise && (
          <div className={cx('motion-safe:animate-fade-up', durationMissing && invalidGroup)}>
            <p
              id={`${id}-duration`}
              className={cx(eyebrow, 'mb-2', durationMissing ? 'text-rose-300' : 'text-zinc-400')}
            >
              Duração{durationMissing && ' · obrigatória'}
            </p>
            <ChoiceGroup
              label="Duração do exercício"
              value={fields.exerciseMinutes}
              emptyValue={0}
              activeClass={HABITS.exercise.solid}
              onChange={(exerciseMinutes) => set({ exerciseMinutes })}
              options={durationOptions(saved.exerciseMinutes, ...health.offered.exerciseMinutes)}
              invalid={durationMissing}
              describedBy={durationMissing ? `${id}-duration` : undefined}
            />
          </div>
        )}
      </HabitCard>

      {/* Sono */}
      <HabitCard
        habit={HABITS.sleep}
        title="Sono"
        summary={sleepOption ? sleepOption.hint : 'Quantas horas você dormiu?'}
        summaryClass={sleepOption ? SLEEP_TONES[sleepOption.value].text : undefined}
        right={healthTag('sleep')}
      >
        <ChoiceGroup
          label="Horas de sono"
          value={fields.sleepCategory}
          onChange={(sleepCategory) => set({ sleepCategory })}
          options={SLEEP_OPTIONS.map((o) => ({ ...o, activeClass: SLEEP_TONES[o.value].solid }))}
        />
      </HabitCard>

      {/* Estudo e refeição livre: um interruptor cada; ligado, o resumo e o detalhe aparecem. */}
      <Card className="divide-y divide-white/6 py-1!">
        <div className={cx('pt-2.5', fields.studied ? 'pb-4' : 'pb-2.5')}>
          <HabitRow
            habit={HABITS.study}
            title="Estudo"
            summary={fields.studied && (studyOption ? `Estudou ${studyOption.label}` : 'Quanto tempo?')}
            summaryClass={HABITS.study.text}
            right={
              <Switch
                label="Estudou hoje"
                checked={fields.studied}
                onChange={(studied) => set({ studied, studyHours: studied ? fields.studyHours : '' })}
                activeClass={HABITS.study.solid}
              />
            }
          >
            {fields.studied && (
              <div className={cx('motion-safe:animate-fade-up', studyMissing && invalidGroup)}>
                <p id={`${id}-study`} className={cx(eyebrow, 'mb-2', studyMissing ? 'text-rose-300' : 'text-zinc-400')}>
                  Tempo de estudo{studyMissing && ' · obrigatório'}
                </p>
                <ChoiceGroup
                  label="Horas de estudo"
                  value={fields.studyHours}
                  activeClass={HABITS.study.solid}
                  onChange={(studyHours) => set({ studyHours })}
                  options={STUDY_OPTIONS}
                  invalid={studyMissing}
                  describedBy={studyMissing ? `${id}-study` : undefined}
                />
              </div>
            )}
          </HabitRow>
        </div>

        {/* Refeição livre: cores sempre dos tokens de HABITS.cheat */}
        <div className="py-2.5">
          <HabitRow
            habit={HABITS.cheat}
            summary={fields.cheatMeal && (fields.cheatMealDesc || 'O que você comeu?')}
            summaryClass={HABITS.cheat.text}
            right={
              <Switch
                label="Teve refeição livre"
                checked={fields.cheatMeal}
                onChange={(cheatMeal) => set({ cheatMeal })}
                activeClass={HABITS.cheat.solid}
              />
            }
          >
            {fields.cheatMeal && (
              <input
                type="text"
                value={fields.cheatMealDesc}
                onChange={(e) => set({ cheatMealDesc: e.target.value })}
                placeholder="Ex.: pizza, hambúrguer, sobremesa…"
                aria-label="O que você comeu"
                maxLength={120}
                style={{ '--accent': HABITS.cheat.hex }}
                className="w-full rounded-2xl border border-white/6 bg-white/5 px-4 py-3 text-base text-zinc-100 placeholder:text-zinc-400 focus:border-(--accent) focus:outline-hidden motion-safe:animate-fade-up"
              />
            )}
          </HabitRow>
        </div>
      </Card>

      {/* Hábitos personalizados: um chip por hábito (ou o convite para criar o primeiro). */}
      <HabitsCard day={habitDay} onOpenSettings={onOpenSettings} />

      {/* Peso e anotação (opcionais) */}
      <BodyNotesCard
        weight={fields.weight}
        note={fields.note}
        lastWeight={lastWeight}
        date={date}
        today={today}
        weighIn={weighIn}
        onChange={set}
        weightTag={healthTag('weight')}
        goal={goalSummary}
        measures={!featured && measuresSection}
      />

      {/* Fotos de progresso: gravadas na hora e só neste aparelho, fora do registro do dia. */}
      <PhotosCard date={date} today={today} />

      {/* Registro privado: só neste aparelho, fora do registro do dia (não passa pelo Salvar) */}
      <PrivateDayCard date={date} today={today} />

      {/* Botão fixo logo acima da navegação, com fundo para não sobrepor o conteúdo.
          Em telas baixas fica mais compacto; muito baixas (zoom), deixa de ser fixo. */}
      <div
        data-save-bar
        className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-4 bg-linear-to-t from-ink via-ink/95 via-70% to-transparent px-4 pb-4 pt-6 [@media(max-height:32rem)]:static [@media(max-height:700px)]:pb-2 [@media(max-height:700px)]:pt-3"
      >
        {error && (
          <p
            id="entry-form-error"
            role="alert"
            className="mb-2 flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/30 bg-surface-raised px-3 py-2 text-center text-sm font-medium text-rose-200 shadow-lg shadow-black/60"
          >
            <CircleAlert size={16} className="shrink-0 text-rose-300" aria-hidden /> {footerMessage(error, fields)}
          </p>
        )}
        <button
          type="submit"
          data-save-button
          aria-disabled={blocked}
          aria-describedby={error ? 'entry-form-error' : undefined}
          className={cx(
            'flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-bold transition-all duration-150 motion-reduce:transition-none [@media(max-height:700px)]:h-12',
            !blocked && 'active:scale-[0.98]',
            error && !saving
              ? blockedButton
              : dirty || saving
                ? BUTTON.primary
                : 'bg-surface-raised/95 text-gold-300 ring-1 ring-inset ring-gold-400/20 backdrop-blur-sm',
            justSaved && status === 'saved' && 'motion-safe:animate-bump',
          )}
        >
          {saving ? (
            <>
              <Spinner /> Salvando…
            </>
          ) : !dirty ? (
            <>
              <Check
                size={20}
                strokeWidth={2.6}
                aria-hidden
                className={cx(justSaved && 'motion-safe:animate-pop motion-safe:[animation-delay:120ms]')}
              />{' '}
              Tudo salvo
            </>
          ) : existing ? (
            'Atualizar registro'
          ) : (
            'Salvar registro'
          )}
        </button>
      </div>
    </form>
  );
}
