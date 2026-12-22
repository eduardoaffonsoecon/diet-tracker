import { createAppLock } from './lib/app-lock.js';
import * as native from './native/index.js';

// O bloqueio do app deste aparelho: as regras de lib/app-lock.js ligadas ao app Android. É um só
// para o app inteiro; a tela de bloqueio (components/AppLock.jsx) e os Ajustes
// (components/SecuritySettings.jsx) leem e mudam o estado por aqui.
export const appLock = createAppLock({ native });

let started = false;

// Chamado uma vez, antes de a interface ser montada (main.jsx): passa a acompanhar a saída e a
// volta do app e, se ele abriu bloqueado, já pede a confirmação. No navegador não faz nada.
export function startAppLock() {
  if (started || !appLock.getState().supported) return;
  started = true;
  native.onAppPause(appLock.pause);
  native.onAppResume(appLock.resume);
  appLock.start();
}
