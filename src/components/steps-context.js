import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { normalizePlan } from '../native/plan.js';
import { syncHeart } from '../lib/heart.js';
import { syncSleep } from '../lib/sleep.js';
import { syncHealthSteps } from '../lib/steps.js';
import { useHealthData } from './health-data.js';
import { useWatchDays } from './watch-days.js';

// Passos e situação do app Android disponíveis para qualquer componente (Registrar, Histórico,
// Relatório e Ajustes). App.jsx fornece o valor com useStepsSync; sem provedor, nada de passos.
const EMPTY = {
  steps: {},
  checkedAt: null,
  isNative: false,
  health: 'unavailable', // 'checking' enquanto o app Android ainda não respondeu
  notifications: 'unavailable', // do lembrete de caminhada
  logNotifications: 'unavailable', // do lembrete de registro: cada um tem o seu canal no Android
  schedule: null, // { scheduled, conditional }: resultado do último agendamento dos lembretes
  hasSteps: false,
  connectHealth: async () => 'unavailable',
  openHealthSettings: async () => false,
  // Ligação com o relógio (WatchLinkDialog.jsx).
  readHealthLink: async () => null,
  openSamsungHealth: async () => false,
  onResume: () => () => {},
  requestNotifications: async () => 'unavailable',
  requestLogNotifications: async () => 'unavailable',
  refresh: async () => {},
  // Sono, exercício e peso do Samsung Health (health-data.js).
  healthPermissions: null,
  daySummaries: {},
  loadDaySummary: () => {},
  connectHealthData: async () => null,
  healthEdited: {},
  markHealthEdited: () => {},
  // Batimentos e sono medidos pelo relógio (watch-days.js).
  heart: {},
  loadHeart: async () => ({}),
  sleep: {},
  loadSleep: async () => ({}),
  loadWatch: async () => ({ heart: {}, sleep: {} }),
};

export const StepsContext = createContext(EMPTY);

export const useSteps = () => useContext(StepsContext);

// Batimentos por dia, para o relatório: num aparelho que ainda não tem nenhum, consulta a nuvem.
export function useHeart() {
  const { heart, loadHeart } = useSteps();
  useEffect(() => {
    loadHeart();
  }, [loadHeart]);
  return heart;
}

// As noites medidas pelo relógio, do mesmo jeito.
export function useSleep() {
  const { sleep, loadSleep } = useSteps();
  useEffect(() => {
    loadSleep();
  }, [loadSleep]);
  return sleep;
}

// Estado dos passos e integração com o app Android.
// - Ao abrir: baixa os passos da nuvem e, no app Android, lê o Health Connect (só grava o que mudou).
// - Quando o app volta para a tela (onAppResume): faz o mesmo. No navegador, quando a aba volta a
//   ficar visível, só baixa da nuvem, para mostrar o que o celular acabou de sincronizar.
// - No app Android, agenda os lembretes de caminhada ao abrir e sempre que o plano ou a meta mudam
//   (o app nativo guarda o plano só no aparelho: depois de reinstalar, ele volta daqui).
// - Sono, exercício e peso do dia (preenchidos sozinhos no Registrar) vêm de useHealthData
//   (health-data.js); os batimentos, de useHeartSync (heart-sync.js).
// `native` são as funções de src/native/index.js (injetadas, como o store).
export function useStepsSync({ store, heartStore, sleepStore, native, settings, today }) {
  const isNative = useMemo(() => native.isNativeApp(), [native]);
  const [steps, setSteps] = useState(() => store.get());
  const [checkedAt, setCheckedAt] = useState(() => store.checkedAt());
  const [health, setHealth] = useState(isNative ? 'checking' : 'unavailable');
  const [notifications, setNotifications] = useState('unavailable');
  const [logNotifications, setLogNotifications] = useState('unavailable');
  const [schedule, setSchedule] = useState(null);
  const healthData = useHealthData({ native, isNative, health });
  const { healthPermissions } = healthData;
  // No app, espera saber se há permissão.
  const watch = { native, today, ready: !isNative || healthPermissions !== null };
  const {
    days: heart,
    refresh: refreshHeart,
    load: loadHeart,
  } = useWatchDays({
    ...watch,
    store: heartStore,
    sync: syncHeart,
    allowed: isNative && Boolean(healthPermissions?.heart),
  });
  const {
    days: sleep,
    refresh: refreshSleep,
    load: loadSleep,
  } = useWatchDays({
    ...watch,
    store: sleepStore,
    sync: syncSleep,
    allowed: isNative && Boolean(healthPermissions?.sleep),
  });
  // Os dois juntos, para os backups: { heart, sleep }.
  const loadWatch = useCallback(async () => {
    const [beats, nights] = await Promise.all([loadHeart(), loadSleep()]);
    return { heart: beats, sleep: nights };
  }, [loadHeart, loadSleep]);
  const todayRef = useRef(today);
  const running = useRef(null);
  const again = useRef(false);

  useEffect(() => {
    todayRef.current = today;
  }, [today]);

  const showStore = useCallback(() => {
    setSteps(store.get());
    setCheckedAt(store.checkedAt());
  }, [store]);

  // Uma atualização por vez: pedidos feitos durante uma delas rodam uma vez só, logo depois.
  const refresh = useCallback(() => {
    if (running.current) {
      again.current = true;
      return running.current;
    }
    running.current = (async () => {
      try {
        do {
          again.current = false;
          await store.load();
          showStore();
          if (isNative) {
            const [result, walkStatus, logStatus] = await Promise.all([
              syncHealthSteps({ store, native, today: todayRef.current }),
              native.getNotificationStatus('walk'),
              native.getNotificationStatus('log'),
            ]);
            setHealth(result.health);
            setNotifications(walkStatus);
            setLogNotifications(logStatus);
            showStore();
          }
        } while (again.current);
      } finally {
        running.current = null;
      }
    })();
    return running.current;
  }, [isNative, native, showStore, store]);

  useEffect(() => {
    refresh();
    return native.onAppResume(() => refresh());
  }, [native, refresh]);

  // Para quem pede uma nova leitura (o botão do cartão, a volta da conexão): passos, batimentos e sono.
  const refreshAll = useCallback(
    () => Promise.all([refresh(), refreshHeart(), refreshSleep()]),
    [refresh, refreshHeart, refreshSleep],
  );

  // Plano normalizado para o app Android (com a meta); a string evita reagendar sem mudança.
  const planKey = useMemo(() => {
    try {
      return JSON.stringify(normalizePlan({ ...settings.walkPlan, stepGoal: settings.stepGoal }));
    } catch {
      return null; // horário inválido: os ajustes já normalizam, então não deve acontecer
    }
  }, [settings.walkPlan, settings.stepGoal]);

  useEffect(() => {
    if (!isNative || !planKey) return undefined;
    let current = true;
    native
      .scheduleWalkReminders(JSON.parse(planKey))
      .then((result) => current && setSchedule(result))
      .catch(() => current && setSchedule(null));
    return () => {
      current = false;
    };
  }, [isNative, native, planKey]);

  // Pede a leitura de passos. Se o Health Connect não estiver pronto (não instalado, desatualizado)
  // ou o Android não mostrar mais o pedido, quem chama oferece openHealthSettings.
  const connectHealth = useCallback(async () => {
    const status = await native.requestHealthPermission();
    setHealth(status);
    if (status === 'granted') await refresh();
    return status;
  }, [native, refresh]);

  // Abre a Play Store (instalar/atualizar) ou as permissões do app no Health Connect. Na volta,
  // onAppResume atualiza o status. Devolve false se nenhuma dessas telas pôde ser aberta.
  // `app`: 'samsung' abre as permissões do Samsung Health, que é quem grava os dados do relógio.
  const openHealthSettings = useCallback(
    async (app) => {
      try {
        await native.openHealthSettings(app);
        return true;
      } catch {
        return false;
      }
    },
    [native],
  );

  const readHealthLink = useCallback(() => native.getHealthLink(), [native]);
  const openSamsungHealth = useCallback(async () => {
    try {
      await native.openSamsungHealth();
      return true;
    } catch {
      return false;
    }
  }, [native]);
  const onResume = useCallback((callback) => native.onAppResume(callback), [native]);

  const requestNotifications = useCallback(async () => {
    const status = await native.requestNotificationPermission('walk');
    setNotifications(status);
    setLogNotifications(await native.getNotificationStatus('log')); // a permissão geral vale para os dois
    return status;
  }, [native]);
  const requestLogNotifications = useCallback(async () => {
    const status = await native.requestNotificationPermission('log');
    setLogNotifications(status);
    setNotifications(await native.getNotificationStatus('walk'));
    return status;
  }, [native]);

  return useMemo(
    () => ({
      steps,
      checkedAt,
      isNative,
      health,
      notifications,
      logNotifications,
      schedule,
      hasSteps: Object.keys(steps).length > 0,
      connectHealth,
      openHealthSettings,
      readHealthLink,
      openSamsungHealth,
      onResume,
      requestNotifications,
      requestLogNotifications,
      refresh: refreshAll,
      ...healthData,
      heart,
      loadHeart,
      sleep,
      loadSleep,
      loadWatch,
    }),
    [
      steps,
      checkedAt,
      isNative,
      health,
      notifications,
      logNotifications,
      schedule,
      connectHealth,
      openHealthSettings,
      readHealthLink,
      openSamsungHealth,
      onResume,
      requestNotifications,
      requestLogNotifications,
      refreshAll,
      healthData,
      heart,
      loadHeart,
      sleep,
      loadSleep,
      loadWatch,
    ],
  );
}
