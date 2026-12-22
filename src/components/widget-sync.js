import { useEffect, useMemo } from 'react';
import { dietStreak } from '../lib/stats.js';

// Widget da tela inicial do app Android (contrato em src/native/index.js). App.jsx chama este hook.
// Depois da primeira carga, e sempre que mudarem, manda a sequência na dieta e a meta de passos; os
// dias com registro já vão por log-reminder-sync.js, e os passos o app nativo lê sozinho. No site, nada
// disso acontece.
export function useWidgetSync({ native, entries, today, loaded, stepGoal }) {
  const isNative = useMemo(() => native.isNativeApp(), [native]);
  const streak = useMemo(() => dietStreak(entries, today), [entries, today]);
  useEffect(() => {
    if (isNative && loaded) native.setWidgetData({ date: today, streak, stepGoal }).catch(() => {});
  }, [isNative, loaded, native, stepGoal, streak, today]);
}
