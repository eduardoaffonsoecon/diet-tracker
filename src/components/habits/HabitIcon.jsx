import { DEFAULT_HABIT_ICON } from '../../lib/habits.js';
import { HABIT_ICON_SET } from './habit-icons.js';

// O desenho do ícone de um hábito personalizado (o alvo, se a chave não existir nesta versão).
export default function HabitIcon({ icon, ...props }) {
  const { Icon } = HABIT_ICON_SET[icon] ?? HABIT_ICON_SET[DEFAULT_HABIT_ICON];
  return <Icon strokeWidth={2.2} aria-hidden {...props} />;
}
