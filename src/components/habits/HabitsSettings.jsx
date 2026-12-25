import { Archive, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { todayISO } from '../../lib/dates.js';
import {
  MAX_ACTIVE_HABITS,
  activeHabits,
  archivedHabits,
  canAddHabit,
  createHabit,
  describeHabit,
  pendingSuggestions,
  updateHabit,
} from '../../lib/habits.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import { GOLD_ICON, RowAction, RowIcon, RowText, Section, pressableRow, rowClass } from '../settings-ui.jsx';
import { Card } from '../ui.jsx';
import HabitIcon from './HabitIcon.jsx';
import HabitSheet from './HabitSheet.jsx';
import { HABIT_TONE } from './habit-icons.js';

// O selo com o ícone do hábito, do tamanho dos ícones das outras linhas de Ajustes.
function HabitBadge({ icon, muted = false }) {
  return (
    <span
      className={cx(
        'grid h-10 w-10 shrink-0 place-items-center rounded-xl',
        muted ? 'bg-white/5 text-zinc-400' : HABIT_TONE.badge,
      )}
    >
      <HabitIcon icon={icon} size={19} />
    </span>
  );
}

// Seção "Meus hábitos" da página Metas e peso dos Ajustes: os hábitos personalizados (lib/habits.js).
// Criar custa um toque numa sugestão, ou a folha "Novo hábito"; tocar num hábito abre a mesma folha
// para editar ou arquivar. Arquivar pede confirmação e não apaga nada: o hábito sai do Registrar, os
// dias marcados continuam no Histórico e ele volta com "Reativar".
export default function HabitsSettings({ settings, onSettingsChange, notify }) {
  const listId = useId();
  const [sheet, setSheet] = useState(null); // null, 'new' ou o id do hábito em edição
  const [archiving, setArchiving] = useState(null); // id do hábito à espera da confirmação
  const [showArchived, setShowArchived] = useState(false);
  const { habits } = settings;
  const active = activeHabits(habits);
  const archived = archivedHabits(habits);
  const suggestions = pendingSuggestions(habits);
  const room = canAddHabit(habits);
  const edited = active.find((habit) => habit.id === sheet) ?? null;
  const toArchive = active.find((habit) => habit.id === archiving) ?? null;

  const save = (id, habit) => onSettingsChange({ habits: { [id]: habit } });

  // Criar por sugestão, reativar e arquivar tiram da tela o botão tocado: o foco vai para a linha
  // do hábito (ou para a dos arquivados), em vez de cair no <body>.
  const focusSoon = (selector) =>
    requestAnimationFrame(() =>
      document.querySelector(`[data-habits-settings] ${selector}`)?.focus({ preventScroll: true }),
    );

  // Devolve o id do hábito criado, ou null (com o motivo no aviso).
  const create = (draft) => {
    const created = createHabit(habits, draft, { today: todayISO() });
    if (created.error) {
      notify?.(created.error, 'warning');
      return null;
    }
    save(created.id, created.habit);
    return created.id;
  };

  const restore = (habit) => {
    if (!room) {
      notify?.(`Você já tem ${MAX_ACTIVE_HABITS} hábitos ativos. Arquive um para reativar este.`, 'warning');
      return;
    }
    save(habit.id, { ...habits[habit.id], archived: false });
    if (archived.length === 1) setShowArchived(false);
    focusSoon(`[data-habit-row="${habit.id}"]`);
  };

  return (
    <Section title="Meus hábitos">
      <div className="space-y-2" data-habits-settings>
        <Card className="divide-y divide-white/6 overflow-hidden p-0!">
          {active.length === 0 && (
            <p className="px-3.5 py-3 text-sm leading-snug text-zinc-300">
              Acompanhe o que quiser além dos hábitos fixos. No Registrar, cada um vira um toque.
            </p>
          )}
          {active.map((habit) => (
            <button
              key={habit.id}
              type="button"
              onClick={() => setSheet(habit.id)}
              data-habit-row={habit.id}
              className={pressableRow}
            >
              <HabitBadge icon={habit.icon} />
              <RowText title={habit.name} hint={describeHabit(habit)} />
              <span className="shrink-0 text-sm font-bold text-gold-300">Editar</span>
              <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
            </button>
          ))}
          {suggestions.length > 0 && room && (
            <div className="px-3.5 py-3">
              <p id={`${listId}-suggestions`} className="mb-2 text-xs font-medium text-zinc-400">
                Sugestões, com um toque
              </p>
              <ul aria-labelledby={`${listId}-suggestions`} className="flex flex-wrap gap-2">
                {suggestions.map((suggestion) => (
                  <li key={suggestion.name}>
                    <button
                      type="button"
                      onClick={() => {
                        const id = create(suggestion);
                        if (id) focusSoon(`[data-habit-row="${id}"]`);
                      }}
                      aria-label={`Criar o hábito ${suggestion.name}`}
                      className="flex h-11 items-center gap-1.5 rounded-2xl bg-white/5 pr-3.5 pl-3 text-sm font-semibold text-zinc-200 ring-1 ring-inset ring-white/6 transition duration-150 hover:bg-white/9 active:scale-[0.97] motion-reduce:transition-none"
                    >
                      <HabitIcon icon={suggestion.icon} size={16} className="shrink-0 text-gold-300" />
                      {suggestion.name}
                      {suggestion.type === 'count' && (
                        <span className="text-xs font-medium text-zinc-400">
                          {suggestion.goal} {suggestion.unit}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <button
            type="button"
            onClick={room ? () => setSheet('new') : undefined}
            aria-disabled={!room}
            data-habit-new
            className={cx(pressableRow, !room && 'opacity-60 hover:bg-transparent active:bg-transparent')}
          >
            <RowIcon Icon={Plus} className={GOLD_ICON} />
            <RowText
              title="Novo hábito"
              hint={
                room
                  ? active.length > 0
                    ? `${active.length} de ${MAX_ACTIVE_HABITS} ativos`
                    : 'Sim ou não, ou uma contagem com meta'
                  : `Limite de ${MAX_ACTIVE_HABITS} ativos: arquive um para criar outro`
              }
            />
            {room && <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />}
          </button>
        </Card>

        {archived.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setShowArchived(!showArchived)}
              aria-expanded={showArchived}
              aria-controls={`${listId}-archived`}
              data-habits-archived-toggle
              className="flex min-h-11 w-full items-center gap-2 rounded-xl px-1 text-left text-xs font-semibold text-zinc-400 transition-colors hover:text-zinc-200 motion-reduce:transition-none"
            >
              <Archive size={14} strokeWidth={2.2} className="shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                {archived.length === 1 ? '1 hábito arquivado' : `${archived.length} hábitos arquivados`}
              </span>
              <ChevronDown
                size={14}
                strokeWidth={2.4}
                aria-hidden
                className={cx('transition-transform motion-reduce:transition-none', showArchived && 'rotate-180')}
              />
            </button>
            <div id={`${listId}-archived`} hidden={!showArchived}>
              <Card className="divide-y divide-white/6 overflow-hidden p-0!">
                {archived.map((habit) => (
                  <div key={habit.id} className={rowClass} data-habit-archived={habit.id}>
                    <HabitBadge icon={habit.icon} muted />
                    <RowText title={habit.name} hint="O histórico continua guardado" />
                    <RowAction onClick={() => restore(habit)} label={`Reativar ${habit.name}`}>
                      Reativar
                    </RowAction>
                  </div>
                ))}
              </Card>
            </div>
          </div>
        )}
      </div>

      {sheet && (sheet === 'new' || edited) && (
        <HabitSheet
          habit={edited}
          habits={habits}
          onSave={(draft) => {
            setSheet(null);
            if (edited) save(edited.id, updateHabit(habits[edited.id], draft));
            else create(draft);
          }}
          onArchive={() => {
            setSheet(null);
            setArchiving(edited.id);
          }}
          onClose={() => setSheet(null)}
        />
      )}

      <ConfirmDialog
        open={Boolean(toArchive)}
        Icon={Archive}
        iconClass={GOLD_ICON}
        title={toArchive ? `Arquivar "${toArchive.name}"?` : ''}
        description="Ele sai do Registrar. Os dias já marcados continuam no Histórico, e dá para reativar depois."
        confirmLabel="Arquivar"
        onConfirm={() => {
          save(toArchive.id, { ...habits[toArchive.id], archived: true });
          setArchiving(null);
          focusSoon('[data-habits-archived-toggle]');
        }}
        onCancel={() => setArchiving(null)}
      />
    </Section>
  );
}
