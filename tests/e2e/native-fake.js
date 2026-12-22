// App Android simulado no navegador, para os testes de ponta a ponta.
//
// O Capacitor decide que está no Android quando existe window.androidBridge, e chama os plugins
// nativos por window.Capacitor.nativePromise/nativeCallback, para os métodos listados em
// PluginHeaders. Aqui esses dois pontos respondem como o plugin DietNative (contrato em
// src/native/index.js) e o plugin App (evento "resume"), com o estado em window.__native:
//   health, notifications: status atuais; grantHealth/grantNotifications: o que o pedido devolve;
//   days: passos por dia no Health Connect; conditional: leitura em segundo plano;
//   calls: chamadas recebidas ("método" + argumentos); plans: planos enviados aos lembretes;
//   cloudAuth: o que setCloudAuth recebeu a cada chamada (a sessão do login, ou null).
// window.__native.resume() simula o app voltando para a tela.

function install(options) {
  const state = {
    health: 'needs_permission',
    notifications: 'prompt',
    grantHealth: 'granted',
    grantNotifications: 'granted',
    days: {},
    conditional: true,
    ...options,
    calls: [],
    plans: [],
    cloudAuth: [],
    listeners: [],
  };
  state.resume = () => state.listeners.forEach((listener) => listener({}));
  window.__native = state;
  window.androidBridge = { postMessage() {} };

  const handlers = {
    getHealthStatus: () => ({ status: state.health }),
    requestHealthPermission: () => {
      if (state.health === 'needs_permission') state.health = state.grantHealth;
      return { status: state.health };
    },
    openHealthSettings: () => ({}),
    readDailySteps: ({ start, end }) => ({
      days:
        state.health === 'granted'
          ? Object.fromEntries(Object.entries(state.days).filter(([date]) => date >= start && date <= end))
          : {},
    }),
    getNotificationStatus: () => ({ status: state.notifications }),
    requestNotificationPermission: () => {
      if (state.notifications === 'prompt') state.notifications = state.grantNotifications;
      return { status: state.notifications };
    },
    scheduleWalkReminders: (plan) => {
      state.plans.push(plan);
      return { scheduled: plan.enabled ? plan.days.length : 0, conditional: state.conditional };
    },
    setCloudAuth: ({ session }) => {
      state.cloudAuth.push(session ?? null);
      return {};
    },
    getInfo: () => ({ version: '1.0.0', build: '1' }),
    removeListener: () => ({}),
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
          'getNotificationStatus',
          'requestNotificationPermission',
          'scheduleWalkReminders',
          'setCloudAuth',
        ].map(promise),
      },
      {
        name: 'App',
        methods: [{ name: 'addListener', rtype: 'callback' }, promise('removeListener'), promise('getInfo')],
      },
    ],
    async nativePromise(plugin, method, args = {}) {
      state.calls.push(method === 'readDailySteps' ? `${method} ${args.start} ${args.end}` : method);
      const handler = handlers[method];
      if (!handler) throw new Error(`${plugin}.${method} não existe no app simulado`);
      return handler(args);
    },
    nativeCallback(plugin, method, args, callback) {
      if (plugin === 'App' && method === 'addListener' && args.eventName === 'resume') state.listeners.push(callback);
      return `callback-${state.listeners.length}`;
    },
  };
}

// Simula o app Android em todas as páginas abertas depois desta chamada.
export const fakeAndroid = (page, options = {}) => page.addInitScript(install, options);

// Estado do app simulado (sem as funções).
export const nativeState = (page) =>
  page.evaluate(() => {
    const { calls, plans, health, notifications, cloudAuth } = window.__native;
    return { calls, plans, health, notifications, cloudAuth };
  });
