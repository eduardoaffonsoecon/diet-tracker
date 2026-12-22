import { useSyncExternalStore } from 'react';
import { UPDATE_API_URL } from '../config.js';
import { createAppUpdateStore } from '../lib/app-update.js';
import * as native from '../native/index.js';

// Aviso de atualização do app Android: um estado só para o cartão do Registrar, para os Ajustes e
// para a consulta automática (AppUpdateWatch, em AppUpdateCard.jsx). As regras ficam em
// lib/app-update.js; no site, `supported` é sempre false e nenhuma consulta é feita.
const storage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // armazenamento bloqueado: o estado vale só para esta sessão
  }
};

export const appUpdate = createAppUpdateStore({ native, storage: storage(), apiUrl: UPDATE_API_URL });

export const useAppUpdate = () => useSyncExternalStore(appUpdate.subscribe, appUpdate.getState);
