import { useEffect, useMemo } from 'react';
import { dietStreak } from '../lib/stats.js';
import { recentDietDays } from '../lib/widget-data.js';

// Widgets da tela inicial do app Android (contrato em src/native/index.js). App.jsx chama este hook.
// Depois da primeira carga, e sempre que mudarem, manda a sequência na dieta, a meta de passos e, para
// o widget Semana, os dias recentes com registro (só se a dieta foi cumprida em cada um); os dias com
// registro do widget Hoje já vão por log-reminder-sync.js, e os passos o app nativo lê sozinho. No
// site, nada disso acontece.
export function useWidgetSync({ native, entries, today, loaded, stepGoal }) {
  const isNative = useMemo(() => native.isNativeApp(), [native]);
  const streak = useMemo(() => dietStreak(entries, today), [entries, today]);
  // A string evita reenviar sem mudança.
  const dietDays = useMemo(() => JSON.stringify(recentDietDays(entries, today)), [entries, today]);
  useEffect(() => {
    if (!isNative || !loaded) return;
    native.setWidgetData({ date: today, streak, stepGoal, dietDays: JSON.parse(dietDays) }).catch(() => {});
  }, [dietDays, isNative, loaded, native, stepGoal, streak, today]);
}
