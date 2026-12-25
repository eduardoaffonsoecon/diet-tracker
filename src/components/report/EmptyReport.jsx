import { BarChart3, Plus } from 'lucide-react';
import { cx } from '../../lib/cx.js';
import { BUTTON, HABITS } from '../theme.js';
import { ActivityRings, Card } from '../ui.jsx';

// Relatório vazio: prévia "fantasma" dos anéis atrás do convite para registrar o primeiro dia.
export default function EmptyReport({ onRegister }) {
  return (
    <Card className="relative flex flex-col items-center overflow-hidden px-6 pb-8 pt-6 text-center">
      <div className="relative grid place-items-center [mask-image:linear-gradient(to_bottom,black_55%,transparent)]">
        <ActivityRings
          className="opacity-20 grayscale"
          size={184}
          stroke={12}
          gap={4}
          rings={[HABITS.diet, HABITS.sleep, HABITS.exercise, HABITS.study].map((habit, i) => ({
            key: habit.label,
            value: [0.8, 0.6, 0.5, 0.4][i],
            color: habit.hex,
            gradient: habit.gradient,
          }))}
        />
        <span className="absolute grid h-14 w-14 place-items-center rounded-2xl bg-gold-400/10 text-gold-300 ring-1 ring-inset ring-gold-300/20">
          <BarChart3 size={26} strokeWidth={1.9} aria-hidden />
        </span>
      </div>
      <h3 className="-mt-3 max-w-[18rem] text-balance text-xl font-bold leading-snug text-zinc-100">
        Seu relatório começa no primeiro registro
      </h3>
      <p className="mt-2 max-w-[19rem] text-balance text-sm text-zinc-400">
        Registre seus hábitos de hoje e acompanhe aqui a dieta, o sono, o exercício e o estudo.
      </p>
      {onRegister && (
        <button
          type="button"
          onClick={onRegister}
          className={cx(
            'mt-6 flex h-12 items-center justify-center gap-2 rounded-2xl px-6 transition active:scale-[0.98]',
            BUTTON.primary,
            'font-bold',
          )}
        >
          <Plus size={18} strokeWidth={2.6} aria-hidden /> Registrar hoje
        </button>
      )}
    </Card>
  );
}
