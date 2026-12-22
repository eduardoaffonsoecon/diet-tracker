import { useSyncExternalStore } from 'react';
import { drivePrefs } from '../lib/drive-prefs.js';

// Onde ficam as fotos de progresso e o registro privado, para os textos das telas deles: só neste
// aparelho ou, com o backup no Google Drive ligado aqui, também no Drive da pessoa.
//
// Este módulo só lê as preferências do backup (lib/drive-prefs.js, uma chave do localStorage):
// não conhece o cliente do Drive, a autorização nem a sincronização, e não fala com a rede. Por
// isso as telas das fotos e do registro privado podem usá-lo.
const connected = () => drivePrefs.get().connected;

const useDriveConnected = () => useSyncExternalStore(drivePrefs.subscribe, connected);

// Um texto para cada caso: `off` com o backup desligado (o texto de sempre), `on` com ele ligado.
export default function DrivePlace({ on, off }) {
  return useDriveConnected() ? on : off;
}
