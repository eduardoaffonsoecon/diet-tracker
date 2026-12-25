import { useEffect, useMemo, useRef } from 'react';
import { loggedDays } from '../lib/log-reminder.js';
import { normalizeLogPlan } from '../native/plan.js';

// Lembrete de registro no app Android (contrato em src/native/index.js). App.jsx chama este hook.
// - Ao abrir, diz ao app onde conferir na nuvem se o registro de hoje já existe (setSyncTarget).
// - Agenda o lembrete ao abrir e sempre que ele ou o dia da pesagem mudam (o app nativo guarda só
//   a última versão; depois de reinstalar, ela volta daqui). No dia da pesagem (weighInDay,
//   0 = domingo), o texto do lembrete fala do peso; a partir de `photosFrom`, das fotos de progresso.
// - Depois de cada carga e de cada gravação, manda os dias recentes com registro (setLoggedDays):
//   na hora do lembrete, o app não avisa se hoje já está registrado.
// - Tocar na notificação chama onOpen(dia do lembrete), que abre o Registrar nesse dia.
// No site, nada disso acontece (isNativeApp() é false).
export function useLogReminderSync({
  native,
  reminder,
  weighInDay,
  photosFrom,
  entries,
  today,
  loaded,
  databaseUrl,
  userId,
  onOpen,
}) {
  const isNative = useMemo(() => native.isNativeApp(), [native]);

  useEffect(() => {
    if (isNative) native.setSyncTarget({ databaseUrl, userId }).catch(() => {});
  }, [databaseUrl, isNative, native, userId]);

  // A string evita reagendar sem mudança.
  const planKey = useMemo(() => {
    try {
      return JSON.stringify(normalizeLogPlan({ ...reminder, weighInDay, photosFrom }));
    } catch {
      return null; // horário inválido: os ajustes já normalizam, então não deve acontecer
    }
  }, [reminder, weighInDay, photosFrom]);

  // `photosFrom` é undefined enquanto o acervo de fotos não foi lido: espera por ele para agendar uma vez só.
  useEffect(() => {
    if (isNative && planKey && photosFrom !== undefined)
      native.scheduleLogReminder(JSON.parse(planKey)).catch(() => {});
  }, [isNative, native, photosFrom, planKey]);

  // Só depois da primeira carga: antes dela a lista está vazia e apagaria a que o app já tem.
  const days = useMemo(() => loggedDays(entries, today).join(','), [entries, today]);
  useEffect(() => {
    if (isNative && loaded) native.setLoggedDays(days ? days.split(',') : []).catch(() => {});
  }, [days, isNative, loaded, native]);

  const open = useRef(onOpen);
  useEffect(() => {
    open.current = onOpen;
  });
  useEffect(() => native.onOpenRegister((date) => open.current?.(date)), [native]);
}
