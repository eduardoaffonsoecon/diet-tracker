import { ChevronRight, Target } from 'lucide-react';
import { useId, useState } from 'react';
import { cx } from '../lib/cx.js';
import { formatFull, todayISO } from '../lib/dates.js';
import { formatWeight } from '../lib/weight.js';
import { remainingLabel } from '../lib/weight-goal.js';
import { WEIGH_IN_WEEKDAYS, normalizeWeighInDay } from '../lib/weighin.js';
import GoalSheet from './GoalSheet.jsx';
import { GOLD_ICON, RowIcon, RowText, Section, pressableRow } from './settings-ui.jsx';
import { BODY } from './theme.js';
import { Card } from './ui.jsx';
import { useWeightGoal } from './use-weight-goal.js';

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// Linha "Meta de peso": a meta atual (ou o convite para definir uma) e a folha para editar.
// `entries`: os registros, para o ponto de partida e o ritmo que uma data pede.
function GoalRow({ entries, onSettingsChange }) {
  const today = todayISO();
  const [editing, setEditing] = useState(false);
  const { goal, hasGoal, points, projection } = useWeightGoal({ entries, today });
  const hint = hasGoal
    ? [`${formatWeight(goal.target)} kg${goal.date ? ` até ${formatFull(goal.date)}` : ''}`, remainingLabel(projection)]
        .filter(Boolean)
        .join(' · ')
    : 'Peso desejado e, se quiser, até quando';
  return (
    <>
      <button
        type="button"
        onClick={() => setEditing(true)}
        className={cx(pressableRow, 'border-t border-white/6')}
        data-goal-row
      >
        <RowIcon Icon={Target} className={GOLD_ICON} />
        <RowText title="Meta de peso" hint={hint} />
        <span className="shrink-0 text-sm font-bold text-gold-300">{hasGoal ? 'Editar' : 'Definir'}</span>
        <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
      </button>
      {editing && (
        <GoalSheet
          goal={goal}
          points={points}
          today={today}
          onSave={(next) => {
            setEditing(false);
            onSettingsChange({ weightGoal: next });
          }}
          onClose={() => setEditing(false)}
        />
      )}
    </>
  );
}

// Seção "Peso" dos Ajustes: o dia da semana da pesagem (ajuste weighInDay, 0 = domingo) e a meta
// de peso (ajuste weightGoal). Os dias são botões de rádio nativos (um só marcado, setas do teclado
// trocam o dia) com a cara dos botões de dia do plano de caminhada; a letra é só visual, e o leitor
// de tela ouve o nome do dia por extenso.
export default function WeighInSettings({ settings, entries = [], onSettingsChange }) {
  const labelId = useId();
  const hintId = useId();
  const name = useId();
  const selected = normalizeWeighInDay(settings.weighInDay);
  const today = new Date().getDay();

  return (
    <Section title="Peso">
      <Card className="overflow-hidden p-0!" data-weigh-in-settings>
        <div className="px-3.5 py-3.5">
          <div className="mb-3 flex items-center gap-2.5">
            <RowIcon Icon={BODY.Icon} className={BODY.badge} />
            <p className="min-w-0 flex-1">
              <span id={labelId} className="block font-semibold leading-tight text-zinc-100">
                Dia da pesagem
              </span>
              <span className="mt-0.5 block text-xs leading-snug text-zinc-400">Uma vez por semana</span>
            </p>
            <span className={cx('shrink-0 text-sm font-bold', BODY.light)} aria-hidden>
              {capitalize(WEIGH_IN_WEEKDAYS[selected].every)}
            </span>
          </div>
          <div
            role="radiogroup"
            aria-labelledby={labelId}
            aria-describedby={hintId}
            className="grid grid-cols-7 gap-1.5"
          >
            {WEIGH_IN_WEEKDAYS.map((weekday) => {
              const checked = weekday.day === selected;
              return (
                <label
                  key={weekday.day}
                  className={cx(
                    'relative grid h-11 cursor-pointer place-items-center rounded-2xl text-sm font-extrabold transition-all duration-150 active:scale-95 motion-reduce:transition-none',
                    'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-gold-300/85',
                    'forced-colors:border forced-colors:border-[ButtonText]',
                    checked
                      ? cx(
                          BODY.solid,
                          'shadow-lg shadow-slate-300/15 forced-colors:outline-3 forced-colors:-outline-offset-3 forced-colors:outline-[Highlight]',
                        )
                      : 'bg-white/5 text-zinc-300 ring-1 ring-inset ring-white/8 hover:bg-white/9',
                  )}
                >
                  <input
                    type="radio"
                    name={name}
                    value={weekday.day}
                    checked={checked}
                    onChange={() => onSettingsChange({ weighInDay: weekday.day })}
                    className="sr-only"
                  />
                  <span aria-hidden>{weekday.initial}</span>
                  <span className="sr-only">{weekday.name}</span>
                  {weekday.day === today && (
                    <span
                      aria-hidden
                      className={cx(
                        'absolute bottom-1 h-1 w-1 rounded-full',
                        checked ? 'bg-zinc-950/60' : 'bg-slate-300',
                      )}
                    />
                  )}
                </label>
              );
            })}
          </div>
          <p id={hintId} className="mt-3 text-xs leading-snug text-zinc-400">
            Nesse dia, o peso aparece em destaque em Registrar. Nos outros, ele continua opcional: basta tocar em
            “Registrar peso hoje”.
          </p>
        </div>
        <GoalRow entries={entries} onSettingsChange={onSettingsChange} />
      </Card>
    </Section>
  );
}
