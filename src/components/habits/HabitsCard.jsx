import { Check, Minus, Plus } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { formatHabitProgress, habitCount, habitDone } from '../../lib/habits.js';
import { Card } from '../ui.jsx';
import HabitIcon from './HabitIcon.jsx';

// Estados de um chip: parado, com a contagem em andamento e cumprido. A cor nunca vai sozinha: o
// cumprido tem a marca ✓, e o botão do "sim ou não", aria-pressed.
const CHIP = {
  idle: 'bg-white/5 text-zinc-300 ring-white/6',
  going: 'bg-white/5 text-zinc-100 ring-gold-400/30',
  done: 'bg-gold-400/15 text-gold-100 ring-gold-400/40',
};
// Todo chip tem 44 px de altura e começa por uma casa de 44 px (o ícone, a marca ✓ ou o "−"): os
// nomes ficam alinhados e não saem do lugar quando o estado muda. Em telas estreitas (menos de
// 360 px), a letra e os respiros diminuem um pouco para os nomes caberem em duas colunas.
const chipShell = 'flex h-11 min-w-0 rounded-2xl text-sm font-semibold ring-1 ring-inset max-[359px]:text-[13px]';
const slot = 'grid w-11 shrink-0 place-items-center';
const label = 'items-center pr-3 text-left max-[359px]:pr-2';
const press = 'duration-150 active:scale-[0.97] motion-reduce:transition-none';

const number = (value) => value.toLocaleString('pt-BR');

// "Sim ou não": um toque marca, outro desmarca.
function CheckChip({ habit, value, fresh, onTap }) {
  const done = habitDone(habit, value);
  return (
    <button
      type="button"
      aria-pressed={done}
      onClick={onTap}
      data-habit={habit.id}
      className={cx(chipShell, press, label, 'w-full transition', done ? CHIP.done : CHIP.idle)}
    >
      <span className={slot} aria-hidden>
        {done ? (
          <span
            className={cx(
              'grid h-5 w-5 place-items-center rounded-full bg-gold-400 text-zinc-950',
              fresh && 'motion-safe:animate-pop',
            )}
          >
            <Check size={13} strokeWidth={3.2} />
          </span>
        ) : (
          <HabitIcon icon={habit.icon} size={17} className="text-zinc-400" />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate">{habit.name}</span>
    </button>
  );
}

// Contagem: o chip inteiro soma; com algum valor, o "−" na casa da esquerda desfaz um toque.
function CountChip({ habit, value, fresh, onTap, onUntap }) {
  const mainRef = useRef(null);
  const count = habitCount(value);
  const done = habitDone(habit, value);
  const unit = habit.unit ? ` ${habit.unit}` : '';
  return (
    // O "−" vem depois no teclado e antes na tela (flex-row-reverse): somar é a ação principal.
    <div
      role="group"
      aria-label={habit.name}
      data-habit={habit.id}
      className={cx(
        chipShell,
        'flex-row-reverse transition-colors duration-150 motion-reduce:transition-none',
        done ? CHIP.done : count > 0 ? CHIP.going : CHIP.idle,
      )}
    >
      <button
        ref={mainRef}
        type="button"
        onClick={onTap}
        aria-label={`${habit.name}: ${number(count)} de ${number(habit.goal)}${unit}. Somar ${number(habit.step)}`}
        className={cx(press, label, 'flex min-w-0 flex-1 rounded-2xl transition-transform')}
      >
        {count === 0 && (
          <span className={slot}>
            <HabitIcon icon={habit.icon} size={17} className="text-zinc-400" />
          </span>
        )}
        {/* Nome e contagem na mesma linha; quando não cabem (números grandes, tela estreita), a
            contagem desce para baixo do nome. */}
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 leading-[1.15]">
          <span className="max-w-full truncate">{habit.name}</span>
          <span
            key={fresh ? count : 'count'}
            className={cx(
              'flex max-w-full min-w-0 items-center gap-0.5 text-[13px] font-bold tabular-nums max-[359px]:text-xs',
              done ? 'text-gold-200' : count > 0 ? 'text-gold-300' : 'text-zinc-400',
              fresh && count > 0 && 'motion-safe:animate-pop',
            )}
          >
            {/* Na tela estreita, o ✓ dá lugar ao número (que já mostra a meta batida). */}
            {done && <Check size={13} strokeWidth={3.2} className="shrink-0 max-[359px]:hidden" aria-hidden />}
            {/* …e os números perdem o ponto de milhar ("1500/2000"), para caberem inteiros. */}
            <span className="truncate max-[359px]:hidden">{formatHabitProgress(habit, count)}</span>
            <span className="hidden truncate max-[359px]:block">
              {count}/{habit.goal}
            </span>
          </span>
        </span>
      </button>
      {count > 0 && (
        <button
          type="button"
          onClick={() => {
            // O "−" some quando a contagem zera: o foco fica no chip, e não no <body>.
            if (count <= habit.step) mainRef.current?.focus({ preventScroll: true });
            onUntap();
          }}
          aria-label={`Diminuir ${habit.name}`}
          className={cx(
            slot,
            press,
            'rounded-2xl transition',
            done ? 'text-gold-200 hover:text-gold-100' : 'text-zinc-400 hover:text-zinc-100',
          )}
        >
          <Minus size={16} strokeWidth={2.6} aria-hidden />
        </button>
      )}
    </div>
  );
}

// "Meus hábitos" no Registrar: um chip por hábito personalizado ativo, em duas colunas. Um toque
// marca o "sim ou não" ou soma na contagem; quando e onde isso é gravado está em use-habit-day.js
// (`day` é o que aquele hook devolve). Sem hábito nenhum, sobra uma linha discreta que leva à
// criação, em Ajustes → Metas e peso.
export default function HabitsCard({ day, onOpenSettings }) {
  const titleId = useId();
  const [last, setLast] = useState(null); // o hábito do último toque: só ele anima e é anunciado
  const { habits, values } = day;

  if (habits.length === 0) {
    if (!onOpenSettings) return null;
    return (
      <button
        type="button"
        onClick={() => onOpenSettings('metas')}
        data-habits-create
        className="mx-auto flex min-h-11 items-center gap-1.5 rounded-2xl px-4 text-xs font-semibold text-zinc-400 transition-colors hover:text-zinc-200 motion-reduce:transition-none"
      >
        <Plus size={14} strokeWidth={2.6} aria-hidden /> Criar um hábito
      </button>
    );
  }

  const changed = habits.find((habit) => habit.id === last && habit.type === 'count');
  return (
    <Card aria-labelledby={titleId} data-habits-card className="p-3! max-[359px]:p-2.5!">
      <h3 id={titleId} className="sr-only">
        Meus hábitos
      </h3>
      <ul className="grid grid-cols-2 gap-2 max-[359px]:gap-1.5">
        {habits.map((habit) => {
          const props = {
            habit,
            value: values[habit.id],
            fresh: last === habit.id,
            onTap: () => {
              setLast(habit.id);
              day.tap(habit);
            },
          };
          return (
            // Com um número ímpar de hábitos, o último ocupa a linha inteira.
            <li key={habit.id} className="min-w-0 last:odd:col-span-2">
              {habit.type === 'count' ? (
                <CountChip
                  {...props}
                  onUntap={() => {
                    setLast(habit.id);
                    day.untap(habit);
                  }}
                />
              ) : (
                <CheckChip {...props} />
              )}
            </li>
          );
        })}
      </ul>
      {/* Dia ainda sem registro: os toques esperam no aparelho pelo salvamento do dia. */}
      {!day.saved && Object.keys(values).length > 0 && (
        <p className="mt-2 px-1 text-[11px] leading-tight text-zinc-400" data-habits-hint>
          Entra no registro ao salvar o dia.
        </p>
      )}
      {/* O "sim ou não" já se anuncia (aria-pressed); a contagem, por aqui. */}
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {changed &&
          `${changed.name}: ${number(habitCount(values[changed.id]))} de ${number(changed.goal)}${changed.unit ? ` ${changed.unit}` : ''}`}
      </span>
    </Card>
  );
}
