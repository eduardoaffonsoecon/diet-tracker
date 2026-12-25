import { Apple, Bike, Book, Flower2, GlassWater, Leaf, Music, PenLine, Pill, Smile, Sun, Target } from 'lucide-react';
import { DEFAULT_HABIT_ICON } from '../../lib/habits.js';

// Ícones dos hábitos personalizados: um conjunto pequeno, com o nome que o leitor de tela lê na
// escolha. As chaves são as de HABIT_ICONS (lib/habits.js), que é o que fica gravado.
export const HABIT_ICON_SET = {
  water: { Icon: GlassWater, name: 'Copo de água' },
  book: { Icon: Book, name: 'Livro' },
  lotus: { Icon: Flower2, name: 'Flor' },
  pill: { Icon: Pill, name: 'Cápsula' },
  sun: { Icon: Sun, name: 'Sol' },
  leaf: { Icon: Leaf, name: 'Folha' },
  apple: { Icon: Apple, name: 'Maçã' },
  bike: { Icon: Bike, name: 'Bicicleta' },
  music: { Icon: Music, name: 'Música' },
  pen: { Icon: PenLine, name: 'Caneta' },
  smile: { Icon: Smile, name: 'Sorriso' },
  target: { Icon: Target, name: 'Alvo' },
};

// O desenho de uma chave (o alvo, se a chave não existir nesta versão).
export const habitIcon = (key) => (HABIT_ICON_SET[key] ?? HABIT_ICON_SET[DEFAULT_HABIT_ICON]).Icon;

// Os hábitos personalizados não têm cor própria: usam o dourado da marca, e o que diferencia um do
// outro é o ícone e o nome. `icon`: o ícone nas listas; `badge`: o selo das linhas de Ajustes e do
// Relatório.
export const HABIT_TONE = {
  icon: 'text-gold-300',
  badge: 'bg-white/6 text-gold-300 ring-1 ring-inset ring-gold-400/15',
};
