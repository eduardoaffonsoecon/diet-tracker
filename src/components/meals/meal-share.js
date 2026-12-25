// "Compartilhar o dia": monta a imagem com as refeições de um dia (lib/meals-share.js) e abre o
// compartilhamento do sistema (lib/share.js). No navegador sem compartilhamento de arquivos, a
// imagem é baixada. Só acontece por um toque da pessoa, e só leva as fotos das refeições daquele
// dia: este módulo não conhece as fotos de progresso nem o registro privado.
import { formatDayMonthLong, formatFull, formatWeekdayName } from '../../lib/dates.js';
import { MEAL_KIND_LABELS, formatMealCount, mealTime } from '../../lib/meals.js';
import { mealCardFileName, renderMealCard } from '../../lib/meals-share.js';
import { sharePlatform } from '../../lib/share-platform.js';
import { shareImage } from '../../lib/share.js';
import { mealStore } from './meal-store.js';

// "12:30 · Almoço"
export const mealShareLabel = (meal) => [mealTime(meal.id), MEAL_KIND_LABELS[meal.kind]].filter(Boolean).join(' · ');

// "Sexta-feira, 25 de dezembro de 2026"
export const mealDayTitle = (date) => `${formatWeekdayName(date)}, ${formatDayMonthLong(date, '')}`;

// O que a imagem mostra, a partir das refeições do dia (em ordem) e de quem lê cada foto.
export async function buildMealDay(date, meals, getBlob) {
  const blobs = await Promise.all(meals.map((meal) => getBlob(meal.id).catch(() => null)));
  return {
    heading: 'Diário de refeições',
    title: mealDayTitle(date),
    footer: formatMealCount(meals.length),
    meals: meals.map((meal, index) => ({
      blob: blobs[index],
      label: mealShareLabel(meal),
      caption: meal.caption ?? '',
    })),
  };
}

// Compartilha as refeições do dia. Devolve 'shared', 'downloaded', 'cancelled' ou 'empty'.
export async function shareMealDay(
  date,
  { store = mealStore, platform = sharePlatform, render = renderMealCard } = {},
) {
  const meals = store.getSnapshot().byDate.get(date) ?? [];
  if (meals.length === 0) return 'empty';
  const day = await buildMealDay(date, meals, (id) => store.getBlob(id, 'full'));
  const blob = await render(day);
  const title = `Refeições de ${formatFull(date)}`;
  return shareImage({ blob, filename: mealCardFileName(date), title, dialogTitle: 'Compartilhar refeições' }, platform);
}
