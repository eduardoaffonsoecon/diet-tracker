import { Check, CircleAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cx } from '../lib/cx.js';
import { EXERCISE_DURATIONS, EXERCISE_TYPES, SLEEP_OK, SLEEP_OPTIONS, STUDY_OPTIONS } from '../lib/constants.js';
import { formatDayMonthLong, formatWeekdayName, relativeDayLabel, todayISO } from '../lib/dates.js';
import { hasExercise } from '../lib/entries.js';
import { NOTE_MAX_LENGTH, lastWeightBefore, parseWeightInput, weightError, weightToInput } from '../lib/weight.js';
import BodyNotesCard from './BodyNotesCard.jsx';
import { EXERCISE_ICONS, HABITS, SLEEP_TONES } from './theme.js';
import { Card, ChoiceGroup, HabitCard, IconBadge, Spinner, Switch } from './ui.jsx';
import WeekStrip from './WeekStrip.jsx';

// Campos de texto do formulário: o registro já chega normalizado (lib/entries.js), mas um valor
// que não é texto nunca pode chegar ao .trim() abaixo.
const text = (value) => (typeof value === 'string' ? value : '');

// Registro com minutos de exercício mas sem tipo (vale como exercício: lib/entries.js). No
// formulário ele aparece com o tipo "Outro", e salvar mantém os minutos.
const GENERIC_EXERCISE = '(outro)';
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
});

const sameFields = (a, b) => JSON.stringify(toEntryFields(a)) === JSON.stringify(toEntryFields(b));

// Opções do formulário mais o tipo ou a duração gravados que não estão entre elas (registro sem
// tipo, ou de outra versão do app), para que apareçam marcados e não se percam ao salvar.
function exerciseTypeOptions(savedType) {
  const options = EXERCISE_TYPES.map((t) => ({ ...t, Icon: EXERCISE_ICONS[t.value] }));
  if (savedType && !options.some((o) => o.value === savedType)) {
    const label = savedType === GENERIC_EXERCISE ? 'Outro' : savedType;
    options.push({ value: savedType, label, Icon: HABITS.exercise.Icon });
  }
  return options;
}

function durationOptions(savedMinutes) {
  if (!savedMinutes || EXERCISE_DURATIONS.some((d) => d.value === savedMinutes)) return EXERCISE_DURATIONS;
  return [...EXERCISE_DURATIONS, { value: savedMinutes, label: `${savedMinutes} min` }].sort(
    (a, b) => a.value - b.value,
  );
}

function validate(f) {
  if (f.exercise && !f.exerciseMinutes) return 'Escolha a duração do exercício.';
  if (f.studied && !f.studyHours) return 'Escolha quanto tempo você estudou.';
  if (weightError(f.weight)) return weightError(f.weight);
  if (f.note.length > NOTE_MAX_LENGTH) return `A anotação pode ter até ${NOTE_MAX_LENGTH} caracteres.`;
  return null;
}

export default function EntryForm({
  date,
  today = todayISO(),
  existing,
  entriesByDate,
  onDateChange,
  onSave,
  onUnsavedChange,
  saving,
}) {
  const [fields, setFields] = useState(() => fieldsFrom(existing));
  const set = (patch) => setFields((f) => ({ ...f, ...patch }));

  const error = validate(fields);
  // Algo diferente do que está gravado (ou do formulário em branco, num dia sem registro)?
  const saved = fieldsFrom(existing);
  const unsaved = !sameFields(fields, saved);
  const dirty = !existing || unsaved;
  const dayLabel = relativeDayLabel(date, today);

  // O App precisa saber disso na virada do dia (não troca a data de um formulário em edição).
  useEffect(() => {
    onUnsavedChange?.(unsaved);
  }, [unsaved, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange?.(false), [onUnsavedChange]);
  const sleepOption = SLEEP_OPTIONS.find((o) => o.value === fields.sleepCategory);
  const studyOption = STUDY_OPTIONS.find((o) => o.value === fields.studyHours);
  const lastWeight = lastWeightBefore(entriesByDate.values(), date);

  const submit = (event) => {
    event.preventDefault();
    if (!error && dirty && !saving) onSave(toEntryFields(fields));
  };

  return (
    <form onSubmit={submit} className="space-y-3 motion-safe:animate-fade-up">
      <Card>
        <WeekStrip date={date} today={today} onChange={onDateChange} entriesByDate={entriesByDate} />
      </Card>

      <div className="flex items-center justify-between px-1 pt-2">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-zinc-50">{dayLabel ?? formatWeekdayName(date)}</h2>
          <p className="text-sm text-zinc-400">
            {dayLabel ? `${formatWeekdayName(date)}, ${formatDayMonthLong(date)}` : formatDayMonthLong(date)}
          </p>
        </div>
        <span
          className={cx(
            'rounded-full px-3 py-1 text-xs font-semibold',
            !existing && 'bg-white/6 text-zinc-300',
            existing && dirty && 'bg-amber-400/15 text-amber-300',
            existing && !dirty && 'bg-emerald-400/15 text-emerald-300',
          )}
        >
          {!existing ? 'Novo registro' : dirty ? 'Alterações não salvas' : 'Registro salvo'}
        </span>
      </div>

      {/* Dieta */}
      <Card>
        <div className="flex items-center gap-3">
          <IconBadge habit={HABITS.diet} />
          <div className="flex-1">
            <h3 className="font-semibold leading-tight text-zinc-100">Dieta</h3>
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
              { value: false, label: 'Escapei', Icon: X, activeClass: 'bg-rose-400 text-zinc-950' },
            ]}
          />
        </div>
      </Card>

      {/* Exercício */}
      <HabitCard
        habit={HABITS.exercise}
        title="Atividade física"
        summary={
          fields.exercise
            ? `${exerciseLabel(fields.exercise)}${fields.exerciseMinutes ? ` · ${fields.exerciseMinutes} min` : ''}`
            : 'Nenhuma atividade'
        }
        summaryClass={fields.exercise ? 'text-sky-300' : undefined}
      >
        <ChoiceGroup
          label="Tipo de exercício"
          size="lg"
          value={fields.exercise}
          activeClass={HABITS.exercise.solid}
          onChange={(exercise) => set({ exercise, exerciseMinutes: exercise ? fields.exerciseMinutes : 0 })}
          options={exerciseTypeOptions(saved.exercise)}
        />
        {fields.exercise && (
          <div className="motion-safe:animate-fade-up">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">Duração</p>
            <ChoiceGroup
              label="Duração do exercício"
              value={fields.exerciseMinutes}
              emptyValue={0}
              activeClass={HABITS.exercise.solid}
              onChange={(exerciseMinutes) => set({ exerciseMinutes })}
              options={durationOptions(saved.exerciseMinutes)}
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
      >
        <ChoiceGroup
          label="Horas de sono"
          value={fields.sleepCategory}
          onChange={(sleepCategory) => set({ sleepCategory })}
          options={SLEEP_OPTIONS.map((o) => ({ ...o, activeClass: SLEEP_TONES[o.value].solid }))}
        />
      </HabitCard>

      {/* Estudo */}
      <HabitCard
        habit={HABITS.study}
        title="Estudo"
        summary={fields.studied ? (studyOption ? `Estudou ${studyOption.label}` : 'Quanto tempo?') : 'Não estudou'}
        summaryClass={fields.studied ? 'text-amber-300' : undefined}
        right={
          <Switch
            label="Estudou hoje"
            checked={fields.studied}
            onChange={(studied) => set({ studied, studyHours: studied ? fields.studyHours : '' })}
            activeClass="bg-amber-400"
          />
        }
      >
        {fields.studied && (
          <div className="motion-safe:animate-fade-up">
            <ChoiceGroup
              label="Horas de estudo"
              value={fields.studyHours}
              activeClass={HABITS.study.solid}
              onChange={(studyHours) => set({ studyHours })}
              options={STUDY_OPTIONS}
            />
          </div>
        )}
      </HabitCard>

      {/* Refeição livre */}
      <HabitCard
        habit={HABITS.cheat}
        summary={fields.cheatMeal ? fields.cheatMealDesc || 'O que você comeu?' : 'Nenhuma hoje'}
        summaryClass={fields.cheatMeal ? 'text-rose-300' : undefined}
        right={
          <Switch
            label="Teve refeição livre"
            checked={fields.cheatMeal}
            onChange={(cheatMeal) => set({ cheatMeal })}
            activeClass="bg-rose-400"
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
            className="w-full rounded-2xl border border-white/6 bg-white/5 px-4 py-3 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-rose-400/60 focus:outline-hidden motion-safe:animate-fade-up"
          />
        )}
      </HabitCard>

      {/* Peso e anotação (opcionais) */}
      <BodyNotesCard weight={fields.weight} note={fields.note} lastWeight={lastWeight} onChange={set} />

      {/* Botão fixo logo acima da navegação, com fundo para não sobrepor o conteúdo */}
      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-4 bg-linear-to-t from-[#09090b] via-[#09090b]/95 to-transparent px-4 pb-4 pt-6">
        {error && (
          <p className="mb-2 flex items-center justify-center gap-1.5 rounded-xl bg-amber-400/10 py-2 text-sm font-medium text-amber-300 backdrop-blur-sm">
            <CircleAlert size={16} aria-hidden /> {error}
          </p>
        )}
        <button
          type="submit"
          disabled={Boolean(error) || !dirty || saving}
          className={cx(
            'flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-bold transition-all duration-150 active:scale-[0.98]',
            dirty
              ? 'bg-linear-to-r from-emerald-400 to-teal-400 text-zinc-950 shadow-xl shadow-emerald-500/25 disabled:opacity-50'
              : 'bg-zinc-800/90 text-emerald-300 backdrop-blur-sm',
          )}
        >
          {saving ? (
            <>
              <Spinner /> Salvando…
            </>
          ) : !dirty ? (
            <>
              <Check size={20} strokeWidth={2.6} /> Tudo salvo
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
