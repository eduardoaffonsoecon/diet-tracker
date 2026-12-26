// App Android simulado no navegador, para os testes de ponta a ponta.
//
// O Capacitor decide que está no Android quando existe window.androidBridge, e chama os plugins
// nativos por window.Capacitor.nativePromise/nativeCallback, para os métodos listados em
// PluginHeaders. Aqui esses dois pontos respondem como o plugin DietNative (contrato em
// src/native/index.js) e o plugin App (evento "resume"), com o estado em window.__native:
//   health, notifications: status atuais; grantHealth/grantNotifications: o que o pedido devolve;
//   days: passos por dia no Health Connect; conditional: leitura em segundo plano;
//   heartDays: batimentos por dia no Health Connect ({ 'AAAA-MM-DD': { avg, min, max } });
//   heartPeaks: a hora do pico de cada dia ({ 'AAAA-MM-DD': 'HH:MM' }); heartDetails: o resto do detalhe
//   ({ 'AAAA-MM-DD': { hours, workouts } });
//   nights: as noites medidas ({ 'AAAA-MM-DD': { minutes, from, to, deep, rem, light, awake } });
//   permissions: { sleep, exercise, weight, heart } permitidos (os passos seguem `health`);
//   grantTypes: os tipos que o pedido de permissões concede (os outros continuam negados);
//   summaries: { 'AAAA-MM-DD': { sleepMinutes, exercises, weightKg } } no Health Connect;
//   samsungHealth: o Samsung Health está no celular; arrivals: { tipo: milissegundos } do último dado de cada
//   tipo (getHealthLink); linkFails: a conferência dá erro; samsungOpened: quantas vezes o Samsung Health foi
//   aberto; openedSettings: de quem eram as permissões abertas ('aureo' ou 'samsung');
//   calls: chamadas recebidas ("método" + argumentos); plans: planos enviados aos lembretes;
//   logPlans: lembretes de registro agendados; loggedDays: última lista de dias registrados; widget: últimos dados do widget;
//   syncTarget: onde conferir os registros na nuvem.
//   cloudAuth: o que setCloudAuth recebeu a cada chamada (a sessão do login, ou null).
//   info: { version, build } do app instalado; signingDigest: SHA-256 do certificado dele (ou null);
//   openedUrls: endereços abertos no navegador do sistema; openUrlFails: o navegador não abre.
// Bloqueio do app:
//   deviceLock: o que getDeviceLockStatus devolve ({ available, reason });
//   auth: respostas das próximas confirmações, em ordem: 'success', 'cancelled', 'hold' (fica
//   aberta até window.__native.answerAuth(resposta)) ou { result, reason }; sem fila, dá certo;
//   authPrompts: os textos de cada aviso pedido; secureScreen: o último valor de setSecureScreen.
// Backup no Google Drive (authorizeDrive e clearDriveToken):
//   driveAuth: { silent, interactive }: o status que o Google Play services devolve sem tela e com
//   a tela dele ('granted', 'needs_consent', 'cancelled', 'unavailable'…). Com 'granted', o token
//   vem do servidor falso (driveTokenUrl, com o ID de cliente e o escopo) e é entregue pelo canal
//   de uso único, como no app; driveCalls: os pedidos recebidos ('silent', 'interactive', 'clear').
// window.__native.pause() e resume() simulam o app saindo da tela e voltando, e
// window.__native.openRegister(data) simula o toque no lembrete de registro (como no Capacitor, o
// evento espera o primeiro ouvinte).
// Atalhos do ícone: window.__native.shortcut(destino) simula o toque em um atalho ('register',
// 'photo' ou 'report'), com a mesma espera pelo primeiro ouvinte; a opção launchShortcut abre o app
// já por um atalho (o app estava fechado).
// Retorno tátil: haptics guarda o tipo de cada pedido ('tap', 'toggleOn'…), fora de `calls`.
// Barras do sistema: systemBars guarda o estilo de cada SystemBars.setStyle ('DARK' = ícones claros,
// 'LIGHT' = ícones escuros), também fora de `calls`.

function install(options) {
  const state = {
    health: 'needs_permission',
    notifications: 'prompt',
    grantHealth: 'granted',
    grantNotifications: 'granted',
    days: {},
    heartDays: {},
    heartPeaks: {},
    heartDetails: {},
    nights: {},
    conditional: true,
    permissions: { sleep: false, exercise: false, weight: false, heart: false },
    grantTypes: ['sleep', 'exercise', 'weight', 'heart'],
    summaries: {},
    samsungHealth: true,
    arrivals: {},
    linkFails: false,
    deviceLock: { available: true, reason: null },
    auth: [],
    info: { version: '1.0.0', build: '1' },
    signingDigest: null,
    openUrlFails: false,
    driveAuth: { silent: 'granted', interactive: 'granted' },
    driveTokenUrl: null,
    ...options,
    openedSettings: [],
    samsungOpened: 0,
    driveCalls: [],
    authPrompts: [],
    heldAuth: [],
    secureScreen: null,
    pauseListeners: [],
    calls: [],
    plans: [],
    logPlans: [],
    loggedDays: null,
    widget: null,
    syncTarget: null,
    cloudAuth: [],
    openedUrls: [],
    listeners: [],
    openListeners: [],
    openQueue: [],
    shortcutListeners: [],
    shortcutQueue: options?.launchShortcut ? [{ target: options.launchShortcut }] : [],
    haptics: [],
    systemBars: [],
  };
  state.resume = () => state.listeners.forEach((listener) => listener({}));
  state.pause = () => state.pauseListeners.forEach((listener) => listener({}));
  const authOutcome = (answer) => (typeof answer === 'string' ? { result: answer } : answer);
  state.answerAuth = (answer = 'success') => state.heldAuth.shift()?.(authOutcome(answer));
  state.openRegister = (date) => {
    if (state.openListeners.length) state.openListeners.forEach((listener) => listener({ date }));
    else state.openQueue.push({ date });
  };
  state.shortcut = (target) => {
    if (state.shortcutListeners.length) state.shortcutListeners.forEach((listener) => listener({ target }));
    else state.shortcutQueue.push({ target });
  };
  const ready = () => !['unavailable', 'not_installed', 'needs_update'].includes(state.health);
  const permissions = () => ({
    steps: state.health === 'granted',
    ...Object.fromEntries(Object.entries(state.permissions).map(([type, on]) => [type, ready() && on])),
  });
  window.__native = state;
  window.androidBridge = { postMessage() {} };

  const handlers = {
    getHealthStatus: () => ({ status: state.health }),
    requestHealthPermission: () => {
      if (state.health === 'needs_permission') state.health = state.grantHealth;
      return { status: state.health };
    },
    openHealthSettings: ({ app } = {}) => {
      state.openedSettings.push(app ?? 'aureo');
      return {};
    },
    getHealthLink: () => {
      if (state.linkFails) throw new Error('Health Connect indisponível');
      const allowed = permissions();
      return {
        samsungHealth: state.samsungHealth,
        types: Object.fromEntries(
          Object.entries(allowed).map(([type, granted]) => [
            type,
            { granted, ...(granted && state.arrivals[type] ? { at: state.arrivals[type], samsung: true } : {}) },
          ]),
        ),
      };
    },
    openSamsungHealth: () => {
      state.samsungOpened += 1;
      return {};
    },
    readDailySteps: ({ start, end }) => ({
      days:
        state.health === 'granted'
          ? Object.fromEntries(Object.entries(state.days).filter(([date]) => date >= start && date <= end))
          : {},
    }),
    readDailyHeartRate: ({ start, end }) => ({
      days: permissions().heart
        ? Object.fromEntries(Object.entries(state.heartDays).filter(([date]) => date >= start && date <= end))
        : {},
    }),
    readSleepNights: ({ start, end }) => ({
      nights: permissions().sleep
        ? Object.fromEntries(Object.entries(state.nights).filter(([date]) => date >= start && date <= end))
        : {},
    }),
    readHeartDetails: ({ dates }) => ({
      days: Object.fromEntries(
        dates.map((date) => [date, { maxAt: state.heartPeaks[date], ...state.heartDetails[date] }]),
      ),
    }),
    // logChannelBlocked: só o canal do lembrete de registro bloqueado nos ajustes do Android.
    getNotificationStatus: ({ channel } = {}) => ({
      status: channel === 'log' && state.logChannelBlocked ? 'denied' : state.notifications,
    }),
    requestNotificationPermission: ({ channel } = {}) => {
      if (state.notifications === 'prompt') state.notifications = state.grantNotifications;
      return { status: channel === 'log' && state.logChannelBlocked ? 'denied' : state.notifications };
    },
    scheduleWalkReminders: (plan) => {
      state.plans.push(plan);
      return { scheduled: plan.enabled ? plan.days.length : 0, conditional: state.conditional };
    },
    getHealthPermissions: () => permissions(),
    requestHealthPermissions: ({ types }) => {
      if (ready()) {
        for (const type of types)
          if (type in state.permissions && state.grantTypes.includes(type)) state.permissions[type] = true;
      }
      return permissions();
    },
    readDaySummary: ({ date }) => {
      const day = state.summaries[date] ?? {};
      const allowed = permissions();
      return {
        sleepMinutes: allowed.sleep ? (day.sleepMinutes ?? null) : null,
        exercises: allowed.exercise ? (day.exercises ?? []) : [],
        weightKg: allowed.weight ? (day.weightKg ?? null) : null,
      };
    },
    scheduleLogReminder: (plan) => {
      state.logPlans.push(plan);
      return { scheduled: plan.enabled };
    },
    setLoggedDays: ({ dates }) => {
      state.loggedDays = dates;
      return {};
    },
    setWidgetData: (data) => {
      state.widget = data;
      return {};
    },
    setSyncTarget: (target) => {
      state.syncTarget = target;
      return {};
    },
    setCloudAuth: ({ session }) => {
      state.cloudAuth.push(session ?? null);
      return {};
    },
    getDeviceLockStatus: () => state.deviceLock,
    authenticateWithDevice: (prompt) => {
      state.authPrompts.push(prompt);
      const answer = state.auth.length ? state.auth.shift() : 'success';
      return answer === 'hold' ? new Promise((resolve) => state.heldAuth.push(resolve)) : authOutcome(answer);
    },
    setSecureScreen: ({ enabled }) => {
      state.secureScreen = enabled;
      return {};
    },
    getSigningDigest: () => (state.signingDigest ? { sha256: state.signingDigest } : {}),
    openUrl: ({ url }) => {
      if (state.openUrlFails) throw new Error('Não foi possível abrir o navegador.');
      state.openedUrls.push(url);
      return {};
    },
    authorizeDrive: async ({ interactive, channel }) => {
      state.driveCalls.push(interactive ? 'interactive' : 'silent');
      const status = interactive ? state.driveAuth.interactive : state.driveAuth.silent;
      if (status !== 'granted') return { status };
      const answer = await (await fetch(state.driveTokenUrl, { method: 'POST' })).json();
      // O token não volta no resultado: vai pelo canal que a interface abriu.
      window[channel]?.(answer.access_token);
      return { status };
    },
    clearDriveToken: () => {
      state.driveCalls.push('clear');
      return {};
    },
    getInfo: () => state.info,
    removeListener: () => ({}),
  };
  // Pedidos que acontecem a cada toque ou troca de tema: guardados à parte, fora de `calls`.
  const quiet = {
    haptic: ({ kind }) => {
      state.haptics.push(kind);
      return { performed: true };
    },
    setStyle: ({ style }) => {
      state.systemBars.push(style);
      return {};
    },
  };
  const promise = (name) => ({ name, rtype: 'promise' });

  window.Capacitor = {
    PluginHeaders: [
      {
        name: 'DietNative',
        methods: [
          'getHealthStatus',
          'requestHealthPermission',
          'openHealthSettings',
          'readDailySteps',
          'readDailyHeartRate',
          'readHeartDetails',
          'readSleepNights',
          'getHealthLink',
          'openSamsungHealth',
          'getNotificationStatus',
          'requestNotificationPermission',
          'scheduleWalkReminders',
          'getHealthPermissions',
          'requestHealthPermissions',
          'readDaySummary',
          'scheduleLogReminder',
          'setLoggedDays',
          'setWidgetData',
          'setSyncTarget',
          'setCloudAuth',
          'getDeviceLockStatus',
          'authenticateWithDevice',
          'setSecureScreen',
          'getSigningDigest',
          'openUrl',
          'authorizeDrive',
          'clearDriveToken',
          'haptic',
          'removeListener',
        ]
          .map(promise)
          .concat({ name: 'addListener', rtype: 'callback' }),
      },
      {
        name: 'App',
        methods: [{ name: 'addListener', rtype: 'callback' }, promise('removeListener'), promise('getInfo')],
      },
      { name: 'SystemBars', methods: [promise('setStyle')] },
    ],
    async nativePromise(plugin, method, args = {}) {
      if (quiet[method]) return quiet[method](args);
      const detail = {
        readDailySteps: () => ` ${args.start} ${args.end}`,
        readDailyHeartRate: () => ` ${args.start} ${args.end}`,
        readSleepNights: () => ` ${args.start} ${args.end}`,
        readHeartDetails: () => ` ${args.dates.join(',')}`,
        readDaySummary: () => ` ${args.date}`,
        requestHealthPermissions: () => ` ${args.types.join(',')}`,
        setSecureScreen: () => ` ${args.enabled}`,
      }[method];
      state.calls.push(method + (detail ? detail() : ''));
      const handler = handlers[method];
      if (!handler) throw new Error(`${plugin}.${method} não existe no app simulado`);
      return handler(args);
    },
    nativeCallback(plugin, method, args, callback) {
      if (plugin === 'App' && method === 'addListener' && args.eventName === 'resume') state.listeners.push(callback);
      if (plugin === 'App' && method === 'addListener' && args.eventName === 'pause')
        state.pauseListeners.push(callback);
      if (plugin === 'DietNative' && method === 'addListener' && args.eventName === 'openRegister') {
        state.openListeners.push(callback);
        setTimeout(() => state.openQueue.splice(0).forEach((event) => callback(event)));
      }
      if (plugin === 'DietNative' && method === 'addListener' && args.eventName === 'appShortcut') {
        state.shortcutListeners.push(callback);
        setTimeout(() => state.shortcutQueue.splice(0).forEach((event) => callback(event)));
      }
      return `callback-${state.listeners.length + state.openListeners.length}`;
    },
  };
}

// Simula o app Android em todas as páginas abertas depois desta chamada.
export const fakeAndroid = (page, options = {}) => page.addInitScript(install, options);

// Estado do app simulado (sem as funções).
export const nativeState = (page) =>
  page.evaluate(() => {
    const { calls, plans, health, notifications, permissions, logPlans, loggedDays, syncTarget, cloudAuth } =
      window.__native;
    const { authPrompts, secureScreen, driveCalls, widget, haptics, systemBars } = window.__native;
    return {
      ...{ calls, plans, health, notifications, permissions, logPlans, loggedDays, syncTarget, cloudAuth },
      ...{ authPrompts, secureScreen, driveCalls, widget, haptics, systemBars },
    };
  });
