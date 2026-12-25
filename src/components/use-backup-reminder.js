// A situação do lembrete de backup deste aparelho, para a página Backup e fotos dos Ajustes
// (BackupSection.jsx) e para o aviso no topo do Registrar (BackupReminder.jsx).
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { backupReminder, deviceDataSpan, hasUnsavedDeviceData, shouldRemindBackup } from '../lib/backup-reminder.js';
import { privateLog } from '../lib/private-log.js';
import { privatePrefs } from '../lib/private-prefs.js';
import { useMeals } from './meals/meal-store.js';
import { usePhotos } from './photos/photo-store.js';

// Hora atual (em milissegundos), renovada a cada minuto e quando o app volta para a tela: o aviso
// aparece sozinho quando o intervalo passa com o app aberto.
function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, intervalMs);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [intervalMs]);
  return now;
}

// Devolve:
//   lastBackupAt, interval, snoozedUntil   o que está guardado (lib/backup-reminder.js)
//   now                                    a hora usada na conta
//   hasDeviceData                          há fotos (de progresso ou de refeições) ou registro
//                                          privado neste aparelho
//   unsaved                                há fotos ou registro privado mais novos que o último backup
//   remind                                 o aviso deve aparecer agora (shouldRemindBackup)
// cloudCovered: true quando uma sincronização na nuvem diz que tudo já está salvo lá.
export function useBackupReminder({ cloudCovered = false } = {}) {
  const state = useSyncExternalStore(backupReminder.subscribe, backupReminder.get);
  const photos = usePhotos();
  const meals = useMeals();
  const records = useSyncExternalStore(privateLog.subscribe, privateLog.records);
  const prefs = useSyncExternalStore(privatePrefs.subscribe, privatePrefs.get);
  const now = useNow();
  const deviceData = useMemo(
    () =>
      deviceDataSpan({
        photoDays: photos.days,
        privateRecords: records,
        privatePrefs: prefs,
        mealStamps: meals.days.flatMap((day) => day.meals.map((meal) => meal.updatedAt ?? meal.savedAt)),
      }),
    [photos.days, meals.days, records, prefs],
  );
  // Só depois de ler os índices das fotos: antes disso a conta estaria incompleta.
  const ready = photos.ready && meals.ready;
  return {
    ...state,
    now,
    hasDeviceData: deviceData !== null,
    unsaved: ready && hasUnsavedDeviceData(state.lastBackupAt, deviceData),
    remind: ready && shouldRemindBackup({ ...state, now, deviceData, cloudCovered }),
  };
}
