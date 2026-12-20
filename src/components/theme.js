import { BookOpen, Dumbbell, Footprints, Moon, Pizza, Salad, Weight } from 'lucide-react';

// Cada hábito tem uma cor própria, usada em todas as telas. `gradient` é o degradê dos anéis do relatório.
// As classes precisam aparecer por extenso para o Tailwind gerá-las.
export const HABITS = {
  diet: {
    label: 'Dieta',
    Icon: Salad,
    hex: '#34d399',
    text: 'text-emerald-400',
    badge: 'bg-emerald-400/15 text-emerald-300',
    solid: 'bg-emerald-400 text-zinc-950',
    gradient: ['#6ee7b7', '#10b981'],
  },
  exercise: {
    label: 'Exercício',
    Icon: Dumbbell,
    hex: '#38bdf8',
    text: 'text-sky-400',
    badge: 'bg-sky-400/15 text-sky-300',
    solid: 'bg-sky-400 text-zinc-950',
    gradient: ['#7dd3fc', '#0ea5e9'],
  },
  sleep: {
    label: 'Sono',
    Icon: Moon,
    hex: '#a78bfa',
    text: 'text-violet-400',
    badge: 'bg-violet-400/15 text-violet-300',
    solid: 'bg-violet-400 text-zinc-950',
    gradient: ['#c4b5fd', '#8b5cf6'],
  },
  study: {
    label: 'Estudo',
    Icon: BookOpen,
    hex: '#fbbf24',
    text: 'text-amber-400',
    badge: 'bg-amber-400/15 text-amber-300',
    solid: 'bg-amber-400 text-zinc-950',
    gradient: ['#fde68a', '#f59e0b'],
  },
  cheat: {
    label: 'Refeição livre',
    Icon: Pizza,
    hex: '#fb923c',
    text: 'text-orange-400',
    badge: 'bg-orange-400/15 text-orange-300',
    solid: 'bg-orange-400 text-zinc-950',
  },
};

// Dieta não cumprida (e outros alertas, como sono < 6 h). O rosa fica só para alerta:
// refeição livre é laranja e âmbar é só do Estudo.
export const MISSED = {
  hex: '#fb7185',
  text: 'text-rose-400',
  badge: 'bg-rose-400/15 text-rose-300',
  solid: 'bg-rose-400 text-zinc-950',
};

// Peso e anotação do dia: não são metas, por isso ficam fora de HABITS, mas seguem o mesmo padrão.
export const BODY = {
  label: 'Corpo e notas',
  Icon: Weight,
  hex: '#e879f9',
  text: 'text-fuchsia-400',
  badge: 'bg-fuchsia-400/15 text-fuchsia-300',
};

export const EXERCISE_ICONS = { Caminhada: Footprints, Musculação: Dumbbell };

// Tipos de exercício nos gráficos: azul bem claro x azul médio e, como a cor sozinha não basta (WCAG 1.4.1),
// a Caminhada leva listras diagonais (DailyBarChart / ReportView).
export const EXERCISE_TONES = { Caminhada: '#bae6fd', Musculação: '#38bdf8' };

// Cores por faixa de sono: pouco sono em alerta, o resto em tons de roxo bem distintos
// (violeta médio e lilás claro), para que 6–8 h e > 8 h não se confundam.
export const SLEEP_TONES = {
  '<6h': { hex: '#fb7185', text: 'text-rose-400', solid: 'bg-rose-400 text-zinc-950' },
  '6-8h': { hex: '#a78bfa', text: 'text-violet-400', solid: 'bg-violet-400 text-zinc-950' },
  '>8h': { hex: '#ddd6fe', text: 'text-violet-200', solid: 'bg-violet-200 text-zinc-950' },
};

export const STUDY_TONES = {
  '<2h': { hex: '#fde68a', text: 'text-amber-200' },
  '2-4h': { hex: '#fbbf24', text: 'text-amber-400' },
  '>4h': { hex: '#f59e0b', text: 'text-amber-500' },
};
