import { Archive, CircleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { DEFAULT_HABIT_ICON, HABIT_ICONS, HABIT_NAME_MAX, HABIT_UNIT_MAX, habitDraftError } from '../../lib/habits.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import { fieldClass, labelClass } from '../field-styles.js';
import { GOLD_ICON } from '../settings-ui.jsx';
import { HABITS } from '../theme.js';
import { Segmented } from '../ui.jsx';
import { HABIT_ICON_SET } from './habit-icons.js';

const TYPE_OPTIONS = [
  { value: 'check', label: 'Sim ou não' },
  { value: 'count', label: 'Contagem' },
];

const digits = (text, max) => text.replace(/\D/g, '').slice(0, max);

// Campo numérico pequeno (meta do dia e quanto cada toque soma): só dígitos.
function NumberField({ id, label, value, onChange, maxLength, invalid }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(digits(event.target.value, maxLength))}
        aria-invalid={invalid ? true : undefined}
        className={cx(fieldClass(invalid), 'h-12 px-3 py-0 text-center text-lg font-extrabold tabular-nums')}
      />
    </div>
  );
}

// Folha para criar ou editar um hábito personalizado: nome, ícone, tipo e, numa contagem, a meta do
// dia, a unidade e quanto cada toque soma. Monte só enquanto estiver aberta (os campos nascem do
// hábito em edição).
//
// `habit`: o hábito em edição ({ id, … }), ou null para criar; `habits`: todas as definições, para
// conferir o nome repetido e o limite de ativos; onSave(campos) recebe o que está no formulário;
// onArchive pede para arquivar o hábito em edição (quem confirma é a tela que abriu a folha).
export default function HabitSheet({ habit, habits, onSave, onArchive, onClose }) {
  const id = useId();
  const editing = Boolean(habit);
  const [name, setName] = useState(habit?.name ?? '');
  const [icon, setIcon] = useState(habit?.icon ?? DEFAULT_HABIT_ICON);
  const [type, setType] = useState(habit?.type ?? 'check');
  const [goal, setGoal] = useState(String(habit?.goal ?? 8));
  const [unit, setUnit] = useState(habit?.unit ?? '');
  const [step, setStep] = useState(String(habit?.step ?? 1));

  const draft = { name, icon, type, ...(type === 'count' && { goal, unit, step }) };
  const error = habitDraftError(draft, habits, habit?.id ?? null);
  // Com o nome vazio o botão já diz o que falta; a mensagem fica para o que não é óbvio.
  const shownError = name.trim() ? error : null;
  const goalInvalid = Boolean(shownError && /meta do dia/.test(shownError));
  const stepInvalid = Boolean(shownError && /toque soma/.test(shownError));
  const nameInvalid = Boolean(shownError && !goalInvalid && !stepInvalid);
  const { Icon } = HABIT_ICON_SET[icon] ?? HABIT_ICON_SET[DEFAULT_HABIT_ICON];
  const save = () => onSave(draft);

  return (
    <ConfirmDialog
      open
      Icon={Icon}
      iconClass={GOLD_ICON}
      title={editing ? 'Editar hábito' : 'Novo hábito'}
      confirmLabel={editing ? 'Salvar' : 'Criar hábito'}
      confirmDisabled={Boolean(error)}
      onConfirm={save}
      onCancel={onClose}
    >
      <div className="space-y-4" data-habit-sheet>
        <div>
          <label htmlFor={`${id}-name`} className={labelClass}>
            Nome
          </label>
          <input
            id={`${id}-name`}
            type="text"
            value={name}
            maxLength={HABIT_NAME_MAX}
            autoComplete="off"
            autoCapitalize="sentences"
            enterKeyHint="done"
            data-autofocus={editing ? undefined : true}
            onChange={(event) => setName(event.target.value)}
            // Enter no campo salva, como o botão (quando há o que salvar).
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || error) return;
              event.preventDefault();
              save();
            }}
            placeholder="Ex.: Água, Leitura, Alongar"
            aria-invalid={nameInvalid ? true : undefined}
            aria-describedby={shownError ? `${id}-error` : undefined}
            className={cx(fieldClass(nameInvalid), 'h-12 py-0 font-semibold')}
          />
        </div>

        <div>
          <p id={`${id}-icon`} className={labelClass}>
            Ícone
          </p>
          <div role="group" aria-labelledby={`${id}-icon`} className="flex flex-wrap gap-2">
            {HABIT_ICONS.map((key) => {
              const option = HABIT_ICON_SET[key];
              const selected = key === icon;
              return (
                <button
                  key={key}
                  type="button"
                  aria-label={option.name}
                  aria-pressed={selected}
                  onClick={() => setIcon(key)}
                  className={cx(
                    'grid h-11 w-11 place-items-center rounded-2xl transition-colors motion-reduce:transition-none',
                    selected
                      ? cx(HABITS.diet.solid, 'shadow-lg shadow-black/30')
                      : 'bg-white/5 text-zinc-300 hover:bg-white/9',
                  )}
                >
                  <option.Icon size={20} strokeWidth={2.2} aria-hidden />
                </button>
              );
            })}
          </div>
        </div>

        {/* O tipo vale desde a criação: os dias já marcados são de um ou de outro. */}
        {!editing && (
          <div>
            <p className={labelClass}>Como marcar</p>
            <Segmented label="Como marcar" options={TYPE_OPTIONS} value={type} onChange={setType} />
          </div>
        )}

        {type === 'count' && (
          <div className="grid grid-cols-[1fr_1.3fr_1fr] gap-2 motion-safe:animate-fade-up">
            <NumberField
              id={`${id}-goal`}
              label="Meta"
              value={goal}
              onChange={setGoal}
              maxLength={5}
              invalid={goalInvalid}
            />
            <div className="min-w-0">
              <label htmlFor={`${id}-unit`} className={labelClass}>
                Unidade
              </label>
              <input
                id={`${id}-unit`}
                type="text"
                value={unit}
                maxLength={HABIT_UNIT_MAX}
                autoComplete="off"
                autoCapitalize="none"
                onChange={(event) => setUnit(event.target.value)}
                placeholder="copos"
                className={cx(fieldClass(false), 'h-12 px-3 py-0')}
              />
            </div>
            <NumberField
              id={`${id}-step`}
              label="Por toque"
              value={step}
              onChange={setStep}
              maxLength={4}
              invalid={stepInvalid}
            />
          </div>
        )}

        <p id={`${id}-error`} role="status" className="min-h-4 text-xs leading-snug">
          {shownError ? (
            <span className="flex items-start gap-1.5 font-semibold text-rose-300">
              <CircleAlert size={14} className="mt-px shrink-0" aria-hidden />
              {shownError}
            </span>
          ) : (
            <span className="text-zinc-400">
              {type === 'count'
                ? `No Registrar, cada toque soma ${Number(step).toLocaleString('pt-BR')}${unit.trim() ? ` ${unit.trim()}` : ''}.`
                : 'No Registrar, um toque marca o dia.'}
            </span>
          )}
        </p>

        {editing && (
          <button
            type="button"
            onClick={onArchive}
            className="flex h-11 items-center gap-2 rounded-xl px-1 text-sm font-semibold text-zinc-300 underline decoration-white/20 underline-offset-4 transition-colors hover:text-zinc-100"
          >
            <Archive size={16} strokeWidth={2.2} aria-hidden />
            Arquivar hábito
          </button>
        )}
      </div>
    </ConfirmDialog>
  );
}
