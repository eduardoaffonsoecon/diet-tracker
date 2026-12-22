import { useSyncExternalStore } from 'react';
import { UPDATE_API_URL, UPDATE_REPO } from '../config.js';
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

// Só o repositório (e, nos testes, o endereço no lugar do GitHub) chega à consulta: nada do
// usuário, do banco ou do login.
export const appUpdate = createAppUpdateStore({
  native,
  storage: storage(),
  repo: UPDATE_REPO,
  apiUrl: UPDATE_API_URL,
});

export const useAppUpdate = () => useSyncExternalStore(appUpdate.subscribe, appUpdate.getState);
