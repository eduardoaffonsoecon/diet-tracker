import { useEffect } from 'react';
import { appLock } from './app-lock.js';
import { auth, bankCheck } from './cloud.js';
import { createFirstStepsStore } from './lib/first-steps.js';
import { onAppResume } from './native/index.js';

// O cartão dos primeiros passos já foi dispensado ou terminado neste aparelho? Regras em
// lib/first-steps.js; o cartão é components/FirstStepsCard.jsx.
export const firstStepsStore = createFirstStepsStore();

// Descobre o que o cartão precisa saber, ao abrir o app (antes de a tela aparecer) e ao voltar para
// ele: se o celular confirma pela digital e se o banco está aberto. O banco só é consultado quando a
// última resposta não basta (lib/bank-check.js). Com o cartão encerrado, nada disso roda.
export function useFirstStepsCheck() {
  useEffect(() => {
    const run = () => {
      if (firstStepsStore.get()) return;
      const { supported, enabled } = appLock.getState();
      if (supported && !enabled) appLock.refreshDevice();
      if (auth.enabled && auth.user()) bankCheck.checkIfDue(navigator.onLine !== false);
    };
    run();
    return onAppResume(run);
  }, []);
}
