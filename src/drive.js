// Backup no Google Drive: a instância única do app, ligando o motor de sincronização
// (lib/drive-sync.js) aos acervos deste aparelho, ao cliente do Drive e à autorização do Google.
//
// Só as fotos de progresso, as do diário de refeições e o registro privado passam por aqui, e só
// para o Drive da própria pessoa. Nada daqui toca no Firebase: este módulo não importa o banco nem
// o login do app.
//
// Sem ID de cliente (config.js), o backup não existe: DRIVE_CONFIGURED é false, startDriveBackup
// não faz nada, nenhum script do Google é carregado e nenhuma requisição sai. É o estado do app
// enquanto o projeto no Google Cloud não estiver configurado (veja o README).
import { mealStore } from './components/meals/meal-store.js';
import { photoStore } from './components/photos/photo-store.js';
import { DRIVE_API_URL, GOOGLE_CLIENT_ID, GOOGLE_GSI_URL } from './config.js';
import { createDriveApi } from './lib/drive-api.js';
import { DriveAuthError, createGisLoader, createNativeDriveAuth, createWebDriveAuth } from './lib/drive-auth.js';
import { drivePrefs } from './lib/drive-prefs.js';
import { createDriveSync } from './lib/drive-sync.js';
import { mealFromBytes } from './lib/meals-image.js';
import { photoFromBytes } from './lib/photo-image.js';
import { privateLog } from './lib/private-log.js';
import { privatePrefs } from './lib/private-prefs.js';
import { authorizeDrive, clearDriveToken, isNativeApp, onAppResume } from './native/index.js';

export const DRIVE_CONFIGURED = Boolean(GOOGLE_CLIENT_ID);

// Sem configuração: nenhuma autorização é possível (e nada é carregado do Google).
const noAuth = {
  available: false,
  prepare() {},
  getAccessToken: async () => {
    throw new DriveAuthError('unavailable');
  },
  disconnect: async () => {},
};

function createAuth() {
  if (!DRIVE_CONFIGURED) return noAuth;
  // No app Android quem autoriza é o Google Play services, pelo cliente OAuth do Android (pacote
  // e assinatura do app); no navegador, o Google Identity Services, pelo ID de cliente da Web.
  if (isNativeApp()) return createNativeDriveAuth({ authorize: authorizeDrive, clearToken: clearDriveToken });
  return createWebDriveAuth({ clientId: GOOGLE_CLIENT_ID, loadGis: createGisLoader({ scriptUrl: GOOGLE_GSI_URL }) });
}

const auth = createAuth();

export const driveBackup = createDriveSync({
  photos: photoStore,
  meals: mealStore,
  prepareMeal: mealFromBytes,
  privateLog,
  privatePrefs,
  prefs: drivePrefs,
  auth,
  makeApi: (getToken) => createDriveApi({ baseUrl: DRIVE_API_URL, getToken }),
  prepare: photoFromBytes,
});

// Deixa pronto o que o toque em "Conectar" vai usar (no navegador, o script do Google).
export const prepareDriveAuth = () => auth.prepare?.();

let started = false;

// Chamada uma vez, ao abrir o app (main.jsx): sincroniza se o backup estiver ligado neste
// aparelho e passa a acompanhar as mudanças, a volta ao app e a volta da conexão.
export function startDriveBackup() {
  if (started) return;
  started = true;
  if (!DRIVE_CONFIGURED) {
    // Um build sem o backup, num aparelho que o tinha ligado: sem como sincronizar, a marca de
    // "ligado" sai, para as telas não dizerem que os dados estão no Drive.
    if (drivePrefs.get().connected) drivePrefs.set({ connected: false });
    return;
  }
  driveBackup.start();
  onAppResume(() => driveBackup.wake('resume'));
  globalThis.addEventListener?.('online', () => driveBackup.wake('online'));
}
