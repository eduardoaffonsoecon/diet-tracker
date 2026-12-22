import {
  BookOpen,
  Dumbbell,
  Footprints,
  HandHeart,
  HeartPulse,
  Moon,
  PersonStanding,
  Pizza,
  Salad,
  StretchHorizontal,
  Weight,
} from 'lucide-react';

// Tema preto e dourado. Os tokens do Tailwind (gold-*, coral-*, ink, surface, btn-primary…) ficam
// em src/theme.css; aqui estão os mesmos valores em hexadecimal, para gráficos e SVGs.

// Marca: dourado (gold-400), dourado claro (gold-300) e ouro velho (gold-600).
export const BRAND = { gold: '#e1b446', goldLight: '#f0c967', goldDark: '#a27824' };

// Fundo da página (ink), cartões (surface) e superfícies elevadas, como avisos e dicas (surface-raised).
export const SURFACE = { page: '#000000', card: '#0e0e0f', raised: '#141415' };

// Gráficos (Recharts): eixos em zinc-400, grade e trilhas em branco translúcido, dica em grafite.
export const CHART = {
  axis: '#a1a1aa',
  grid: 'rgba(255, 255, 255, 0.06)',
  axisLine: 'rgba(255, 255, 255, 0.08)',
  track: 'rgba(255, 255, 255, 0.04)',
  cursor: 'rgba(255, 255, 255, 0.15)',
  // Sem informação: sono não informado no gráfico e dia sem registro escolhido no calendário (zinc-700).
  empty: '#3f3f46',
  tooltip: 'rounded-xl border border-gold-400/20 bg-surface-raised/95 px-3 py-2 text-xs shadow-xl shadow-black/60',
};

// Botões: principal dourado metálico (texto preto) e secundário grafite (texto claro).
export const BUTTON = { primary: 'btn-primary', secondary: 'btn-secondary' };

// Cada hábito tem uma cor própria, usada em todas as telas: joias sobre o preto, com a dieta no
// dourado da marca. `text` é o texto na cor do hábito; `light`, um tom mais claro para valores
// sobre fundo escuro; `badge`, ícone ou etiqueta; `solid`, botão escolhido; `gradient`, o degradê
// dos anéis do relatório. Contraste sobre o cartão (#0e0e0f): todos acima de 7:1 (ver README).
// As classes precisam aparecer por extenso para o Tailwind gerá-las.
export const HABITS = {
  diet: {
    label: 'Dieta',
    Icon: Salad,
    hex: '#e1b446',
    text: 'text-gold-400',
    light: 'text-gold-300',
    badge: 'bg-gold-400/15 text-gold-300',
    solid: 'bg-linear-to-br from-gold-200 via-gold-400 to-gold-500 text-zinc-950',
    gradient: ['#f6da8e', '#c9992f'],
  },
  exercise: {
    label: 'Exercício',
    Icon: Dumbbell,
    hex: '#38bdf8',
    text: 'text-sky-400',
    light: 'text-sky-300',
    badge: 'bg-sky-400/15 text-sky-300',
    solid: 'bg-sky-400 text-zinc-950',
    gradient: ['#7dd3fc', '#0ea5e9'],
  },
  // Violeta mais fechado que o azul do exercício: os dois continuam distintos com deuteranopia
  // (diferença de luminância), inclusive nos anéis.
  sleep: {
    label: 'Sono',
    Icon: Moon,
    hex: '#8b5cf6',
    text: 'text-violet-400',
    light: 'text-violet-300',
    badge: 'bg-violet-400/15 text-violet-300',
    solid: 'bg-violet-400 text-zinc-950',
    gradient: ['#a78bfa', '#7c3aed'],
  },
  // Turquesa: longe do dourado (que agora é a dieta) e do azul do exercício.
  study: {
    label: 'Estudo',
    Icon: BookOpen,
    hex: '#2dd4bf',
    text: 'text-teal-400',
    light: 'text-teal-300',
    badge: 'bg-teal-400/15 text-teal-300',
    solid: 'bg-teal-400 text-zinc-950',
    gradient: ['#99f6e4', '#14b8a6'],
  },
  // Coral/salmão: mais vermelho que o dourado e mais claro e alaranjado que o rosa de "não cumprida".
  cheat: {
    label: 'Refeição livre',
    Icon: Pizza,
    hex: '#fa9d8a',
    text: 'text-coral-400',
    light: 'text-coral-300',
    badge: 'bg-coral-400/15 text-coral-300',
    solid: 'bg-coral-400 text-zinc-950',
  },
};

// Dieta não cumprida (e outros alertas, como sono < 6 h): rosa discreto, sempre com a marca ✕
// ao lado (a cor sozinha não basta). O rosa fica só para alerta: refeição livre é coral.
export const MISSED = {
  hex: '#fb7185',
  text: 'text-rose-400',
  light: 'text-rose-300',
  badge: 'bg-rose-400/15 text-rose-300',
  solid: 'bg-rose-400 text-zinc-950',
};

// Peso e anotação do dia: não são metas, por isso ficam fora de HABITS, mas seguem o mesmo padrão.
// Platina: o metal que acompanha o dourado, neutro ao lado das cores dos hábitos.
export const BODY = {
  label: 'Corpo e notas',
  Icon: Weight,
  hex: '#cbd5e1',
  text: 'text-slate-300',
  light: 'text-slate-200',
  badge: 'bg-slate-300/12 text-slate-200',
};

export const EXERCISE_ICONS = {
  Caminhada: Footprints,
  Musculação: Dumbbell,
  Pilates: PersonStanding,
  Fisioterapia: HandHeart,
};

// Tipos de exercício nos gráficos: tons de azul e, como a cor sozinha não basta (WCAG 1.4.1), uma
// textura por tipo (ReportView): Caminhada com listras diagonais, Musculação lisa, Pilates com
// pontos e Fisioterapia com linhas horizontais.
export const EXERCISE_TONES = {
  Caminhada: '#bae6fd',
  Musculação: '#38bdf8',
  Pilates: '#7dd3fc',
  Fisioterapia: '#0ea5e9',
};

// Passos por dia no relatório: azul-claro nos dias com a meta batida e azul médio abaixo dela.
// A diferença também está na altura (a linha tracejada da meta) e no texto das dicas.
export const STEP_TONES = { reached: '#7dd3fc', below: '#0284c7' };

// Cores por faixa de sono: pouco sono em alerta, o resto em tons de roxo bem distintos
// (violeta médio e lilás claro), para que 6–8 h e > 8 h não se confundam.
export const SLEEP_TONES = {
  '<6h': { hex: '#fb7185', text: 'text-rose-400', solid: 'bg-rose-400 text-zinc-950' },
  '6-8h': { hex: '#a78bfa', text: 'text-violet-400', solid: 'bg-violet-400 text-zinc-950' },
  '>8h': { hex: '#ddd6fe', text: 'text-violet-200', solid: 'bg-violet-200 text-zinc-950' },
};

// Faixas de estudo: do turquesa claro ao fechado.
export const STUDY_TONES = {
  '<2h': { hex: '#99f6e4', text: 'text-teal-200' },
  '2-4h': { hex: '#2dd4bf', text: 'text-teal-400' },
  '>4h': { hex: '#0d9488', text: 'text-teal-600' },
};
