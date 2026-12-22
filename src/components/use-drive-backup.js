// O backup no Google Drive ligado ao React: o estado do motor de sincronização (src/drive.js).
// Só a seção de Ajustes usa este módulo; as telas das fotos e do registro privado leem apenas
// se o backup está ligado (DrivePlace.jsx).
import { useEffect, useState, useSyncExternalStore } from 'react';
import { driveBackup } from '../drive.js';

// { available, connected, state, step, progress, error, busy, lastSyncAt, remote }
export const useDriveBackup = () => useSyncExternalStore(driveBackup.subscribe, driveBackup.getStatus);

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
