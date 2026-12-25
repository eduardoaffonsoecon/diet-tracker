// Acervo do diário de refeições do app (um só, sobre o IndexedDB) e os hooks que o ligam ao React.
// As fotos das refeições ficam neste aparelho e não vão para o Firebase: ver lib/meals.js.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createMealStore } from '../../lib/meals.js';

export const mealStore = createMealStore();

// Índice das refeições: { ready, available, days, byDate, count, bytes }. Carrega na primeira vez.
export function useMeals() {
  useEffect(() => {
    mealStore.load();
  }, []);
  return useSyncExternalStore(mealStore.subscribe, mealStore.getSnapshot);
}

// Object URL da foto ('full') ou da miniatura ('thumb') de uma refeição; null enquanto carrega ou
// se `enabled` for false (miniaturas fora da tela). O URL é revogado quando o componente sai da
// tela. A imagem de uma refeição não muda, então o id basta para saber qual é.
export function useMealURL(meal, kind = 'thumb', enabled = true) {
  const mealId = meal && enabled ? meal.id : null;
  const key = mealId ? `${mealId}|${kind}` : null;
  const [loaded, setLoaded] = useState(null); // { key, url }

  useEffect(() => {
    if (!mealId) return undefined;
    let cancelled = false;
    let url = null;
    mealStore.getURL(mealId, kind).then(
      (result) => {
        if (cancelled) {
          if (result) URL.revokeObjectURL(result);
          return;
        }
        url = result;
        setLoaded({ key: `${mealId}|${kind}`, url: result });
      },
      () => {
        if (!cancelled) setLoaded({ key: `${mealId}|${kind}`, url: null });
      },
    );
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [mealId, kind]);

  return loaded?.key === key ? loaded.url : null;
}
