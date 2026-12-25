// O backup no Google Drive ligado ao React: o estado do motor de sincronização (src/drive.js).
// Usam este módulo a seção de Ajustes e quem decide o lembrete de backup (App.jsx e os Ajustes,
// com useDriveCovered); as telas das fotos e do registro privado leem apenas se o backup está
// ligado (DrivePlace.jsx).
import { useEffect, useState, useSyncExternalStore } from 'react';
import { driveBackup } from '../drive.js';
import { driveCovers } from '../lib/drive-status.js';

// { available, connected, state, step, progress, error, busy, lastSyncAt, remote }
export const useDriveBackup = () => useSyncExternalStore(driveBackup.subscribe, driveBackup.getStatus);

// true quando o backup no Drive está ligado e em dia: o que fica só neste aparelho já está salvo
// lá, e o lembrete de backup não precisa aparecer (cloudCovered, em lib/backup-reminder.js).
export const useDriveCovered = () => driveCovers(useDriveBackup());

// O que o painel "Seus dados" e a troca de celular (components/safety) pedem ao backup. Eles não
// importam este módulo: recebem estas funções dos Ajustes, por props.
export const driveActions = {
  status: () => driveBackup.getStatus(),
  connect: () => driveBackup.connect(),
  syncNow: () => driveBackup.syncNow(),
};

// A hora atual, renovada de tempos em tempos enquanto `active` ("há 2 min" não fica parado).
export function useNow(active, everyMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(timer);
  }, [active, everyMs]);
  return now;
}
