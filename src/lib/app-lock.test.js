import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUTH_GRACE_MS,
  AUTH_SETTLE_MS,
  DEFAULT_LOCK_PREFS,
  LOCK_PREFS_KEY,
  LOCK_PROMPTS,
  RELOCK_DELAYS,
  createAppLock,
  describeLockFailure,
  parseLockPrefs,
  relockMs,
} from './app-lock.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

const SUCCESS = { result: 'success', reason: null };
const CANCELLED = { result: 'cancelled', reason: null };
const AVAILABLE = { available: true, reason: null };
const NO_SCREEN_LOCK = { available: false, reason: 'no_screen_lock' };

const memoryStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    saved: () => JSON.parse(data.get(LOCK_PREFS_KEY) ?? 'null'),
  };
};

// Deixa as promessas pendentes andarem (a confirmação passa por alguns awaits).
const settle = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

// App Android de mentira: cada aviso do sistema fica aberto até o teste responder com answer().
function setup({ prefs, platform = true, device = AVAILABLE, graceMs } = {}) {
  const clock = { now: 1_000_000 };
  const prompts = [];
  const secure = [];
  const world = { device };
  const native = {
    isNativeApp: () => platform,
    getDeviceLockStatus: async () => world.device,
    authenticateWithDevice: (prompt) => new Promise((resolve) => prompts.push({ prompt, resolve })),
    setSecureScreen: async (on) => {
      secure.push(on);
      return true;
    },
  };
  const storage = memoryStorage(prefs ? { [LOCK_PREFS_KEY]: JSON.stringify(prefs) } : {});
  const lock = createAppLock({ native, storage, now: () => clock.now, graceMs });
  return {
    lock,
    storage,
    prompts,
    secure,
    world,
    state: () => lock.getState(),
    advance: (ms) => {
      clock.now += ms;
    },
    // Responde ao aviso do sistema que está aberto (o mais recente).
    answer: async (outcome) => {
      const open = prompts.filter((entry) => !entry.answered).at(-1);
      assert.ok(open, 'não há aviso do sistema aberto');
      open.answered = true;
      open.resolve(outcome);
      await settle();
    },
    open: () => prompts.filter((entry) => !entry.answered).length,
  };
}

const ENABLED = { enabled: true, relock: '1m', hideInRecents: true };

// App aberto e já desbloqueado.
async function unlocked(options = {}) {
  const app = setup({ prefs: ENABLED, ...options });
  app.lock.start();
  await settle();
  await app.answer(SUCCESS);
  assert.equal(app.state().locked, false);
  // Passa o tempo em que uma volta ainda seria a do aviso que acabou de fechar.
  app.advance(AUTH_GRACE_MS + SECOND);
  return app;
}

// Sai do app e volta depois de `ms`.
async function away(app, ms) {
  app.lock.pause();
  app.advance(ms);
  app.lock.resume();
  await settle();
}

// ---------- preferências ----------

test('parseLockPrefs: o padrão é desligado, 1 minuto e ocultar nos recentes', () => {
  assert.deepEqual(parseLockPrefs(null), { enabled: false, relock: '1m', hideInRecents: true });
  assert.deepEqual(parseLockPrefs(undefined), DEFAULT_LOCK_PREFS);
  assert.deepEqual(parseLockPrefs(''), DEFAULT_LOCK_PREFS);
  assert.deepEqual(parseLockPrefs('{não é json'), DEFAULT_LOCK_PREFS);
  assert.deepEqual(parseLockPrefs('[]'), DEFAULT_LOCK_PREFS);
  assert.deepEqual(parseLockPrefs('"sim"'), DEFAULT_LOCK_PREFS);
});

test('parseLockPrefs: lê o que foi guardado e ignora valores estranhos', () => {
  assert.deepEqual(parseLockPrefs(JSON.stringify({ enabled: true, relock: '5m', hideInRecents: false })), {
    enabled: true,
    relock: '5m',
    hideInRecents: false,
  });
  // Só `true` liga o bloqueio; tempo desconhecido volta para 1 minuto; só `false` mostra nos recentes.
  assert.deepEqual(parseLockPrefs({ enabled: 'true', relock: '2h', hideInRecents: 0 }), DEFAULT_LOCK_PREFS);
  assert.deepEqual(parseLockPrefs({ enabled: 1, relock: 'immediate' }), {
    enabled: false,
    relock: 'immediate',
    hideInRecents: true,
  });
});

test('os tempos para bloquear de novo: imediatamente, 1 minuto e 5 minutos', () => {
  assert.deepEqual(
    RELOCK_DELAYS.map(({ value, label }) => [value, label]),
    [
      ['immediate', 'Imediatamente'],
      ['1m', '1 minuto'],
      ['5m', '5 minutos'],
    ],
  );
  assert.equal(relockMs('immediate'), 0);
  assert.equal(relockMs('1m'), MINUTE);
  assert.equal(relockMs('5m'), 5 * MINUTE);
  assert.equal(relockMs('qualquer coisa'), MINUTE);
});

test('describeLockFailure: uma frase curta para cada motivo', () => {
  assert.equal(describeLockFailure(null), null);
  assert.equal(describeLockFailure(SUCCESS), null);
  assert.equal(describeLockFailure(CANCELLED), 'Desbloqueio cancelado.');
  assert.equal(describeLockFailure({ result: 'cancelled', reason: 'background' }), null);
  assert.match(describeLockFailure({ result: 'failed', reason: 'lockout' }), /Muitas tentativas/);
  assert.match(describeLockFailure({ result: 'failed', reason: 'lockout_permanent' }), /PIN, o padrão ou a senha/);
  assert.match(describeLockFailure({ result: 'failed', reason: 'timeout' }), /tempo/);
  assert.equal(describeLockFailure({ result: 'failed', reason: 'error' }), 'Não foi possível confirmar.');
  assert.equal(describeLockFailure({ result: 'failed', reason: 'outro' }), 'Não foi possível confirmar.');
});

// ---------- ao abrir o app ----------

test('fora do app Android nada bloqueia, mesmo com a preferência guardada', async () => {
  const app = setup({ prefs: ENABLED, platform: false });
  assert.equal(app.state().supported, false);
  assert.equal(app.state().locked, false);
  await app.lock.start();
  await away(app, 10 * MINUTE);
  assert.equal(app.state().locked, false);
  assert.equal(app.prompts.length, 0);
  assert.deepEqual(app.secure, []);
  assert.deepEqual(await app.lock.setEnabled(true), { ok: false, result: 'failed', reason: 'unsupported' });
});

test('com o bloqueio desligado o app abre direto e a tela não é protegida', async () => {
  const app = setup();
  assert.equal(app.state().locked, false);
  await app.lock.start();
  assert.equal(app.prompts.length, 0);
  assert.deepEqual(app.secure, [false]);
  await away(app, 10 * MINUTE);
  assert.equal(app.state().locked, false);
});

test('com o bloqueio ligado o app abre bloqueado e o aviso do sistema aparece sozinho, uma vez', async () => {
  const app = setup({ prefs: ENABLED });
  // Bloqueado desde o primeiro instante, antes de qualquer resposta do aparelho.
  assert.equal(app.state().locked, true);
  app.lock.start();
  await settle();
  assert.equal(app.prompts.length, 1);
  assert.deepEqual(app.prompts[0].prompt, LOCK_PROMPTS.unlock);
  assert.equal(app.state().authenticating, true);
  assert.deepEqual(app.secure, [true]);

  await app.answer(SUCCESS);
  assert.equal(app.state().locked, false);
  assert.equal(app.state().authenticating, false);
  assert.equal(app.state().failure, null);
  assert.equal(app.prompts.length, 1);
});

test('cancelar deixa bloqueado com o motivo; o botão tenta de novo', async () => {
  const app = setup({ prefs: ENABLED });
  app.lock.start();
  await settle();
  await app.answer(CANCELLED);
  assert.equal(app.state().locked, true);
  assert.deepEqual(app.state().failure, CANCELLED);
  assert.equal(app.prompts.length, 1, 'cancelar não reabre o aviso sozinho');

  app.lock.unlock();
  await settle();
  assert.equal(app.prompts.length, 2);
  assert.equal(app.state().failure, null, 'o motivo anterior some ao tentar de novo');
  await app.answer({ result: 'failed', reason: 'lockout' });
  assert.equal(app.state().locked, true);
  assert.deepEqual(app.state().failure, { result: 'failed', reason: 'lockout' });

  app.lock.unlock();
  await settle();
  await app.answer(SUCCESS);
  assert.equal(app.state().locked, false);
  assert.equal(app.state().failure, null);
});

test('o botão vale mesmo com uma confirmação presa; a resposta antiga é ignorada', async () => {
  const app = setup({ prefs: ENABLED });
  app.lock.start();
  await settle();
  const [first] = app.prompts;
  app.lock.unlock();
  await settle();
  assert.equal(app.prompts.length, 2);

  // A primeira confirmação responde tarde: não desbloqueia nem mexe no estado.
  first.answered = true;
  first.resolve(SUCCESS);
  await settle();
  assert.equal(app.state().locked, true);
  assert.equal(app.state().authenticating, true);

  await app.answer(SUCCESS);
  assert.equal(app.state().locked, false);
});

test('unlock() sem estar bloqueado não pede nada', async () => {
  const app = await unlocked();
  await app.lock.unlock();
  assert.equal(app.prompts.length, 1);
});

// ---------- voltar para o app ----------

test('bloqueia de novo depois do tempo escolhido, e não antes', async () => {
  const app = await unlocked();
  await away(app, 59 * SECOND);
  assert.equal(app.state().locked, false);
  assert.equal(app.prompts.length, 1);

  await away(app, MINUTE);
  assert.equal(app.state().locked, true);
  assert.equal(app.prompts.length, 2, 'o aviso abre sozinho ao bloquear');
  await app.answer(SUCCESS);
  assert.equal(app.state().locked, false);
});

test('cada tempo para bloquear de novo vale no seu limite', async () => {
  for (const [relock, stays, locks] of [
    ['1m', 59 * SECOND, MINUTE],
    ['5m', 5 * MINUTE - SECOND, 5 * MINUTE],
  ]) {
    const app = await unlocked({ prefs: { ...ENABLED, relock } });
    await away(app, stays);
    assert.equal(app.state().locked, false, `${relock}: ${stays} ms ainda não bloqueia`);
    await away(app, locks);
    assert.equal(app.state().locked, true, `${relock}: ${locks} ms bloqueia`);
  }
});

test('"Imediatamente" bloqueia em qualquer saída', async () => {
  const app = await unlocked({ prefs: { ...ENABLED, relock: 'immediate' } });
  await away(app, 0);
  assert.equal(app.state().locked, true);
  assert.equal(app.prompts.length, 2);
});

test('o tempo fora é contado da primeira pausa até a volta', async () => {
  const app = await unlocked();
  app.lock.pause();
  app.advance(50 * SECOND);
  app.lock.pause(); // outra pausa sem volta no meio não reinicia a contagem
  app.advance(20 * SECOND);
  app.lock.resume();
  await settle();
  assert.equal(app.state().locked, true);
});

test('uma volta sem pausa antes não bloqueia', async () => {
  const app = await unlocked();
  app.advance(10 * MINUTE);
  app.lock.resume();
  await settle();
  assert.equal(app.state().locked, false);
  // E a pausa já usada não vale para a volta seguinte.
  await away(app, MINUTE);
  await app.answer(SUCCESS);
  app.advance(10 * MINUTE);
  app.lock.resume();
  await settle();
  assert.equal(app.state().locked, false);
});

test('relógio que andou para trás bloqueia', async () => {
  const app = await unlocked();
  await away(app, -5 * MINUTE);
  assert.equal(app.state().locked, true);
});

test('mudar o tempo vale na próxima volta', async () => {
  const app = await unlocked();
  app.lock.setRelock('5m');
  assert.equal(app.storage.saved().relock, '5m');
  await away(app, 4 * MINUTE);
  assert.equal(app.state().locked, false);
  app.lock.setRelock('immediate');
  await away(app, SECOND);
  assert.equal(app.state().locked, true);
  app.lock.setRelock('nunca');
  assert.equal(app.state().relock, 'immediate', 'valor desconhecido é ignorado');
});

// ---------- sem laço de bloqueio ----------

test('a pausa e a volta do próprio aviso do sistema não bloqueiam de novo (resposta antes da volta)', async () => {
  const app = setup({ prefs: { ...ENABLED, relock: 'immediate' } });
  app.lock.start();
  await settle();
  // O aviso do sistema tira o app da tela…
  app.lock.pause();
  app.advance(4 * SECOND);
  // …a pessoa confirma, e o app volta logo depois.
  await app.answer(SUCCESS);
  app.advance(300);
  app.lock.resume();
  await settle();
  assert.equal(app.state().locked, false);
  assert.equal(app.prompts.length, 1);
});

test('a pausa e a volta do próprio aviso do sistema não bloqueiam de novo (volta antes da resposta)', async () => {
  const app = setup({ prefs: { ...ENABLED, relock: 'immediate' } });
  app.lock.start();
  await settle();
  app.lock.pause();
  app.advance(4 * SECOND);
  app.lock.resume();
  await settle();
  assert.equal(app.prompts.length, 1, 'com a confirmação em andamento, a volta não abre outro aviso');
  app.advance(200);
  await app.answer(SUCCESS);
  assert.equal(app.state().locked, false);
  assert.equal(app.prompts.length, 1);
});

test('cancelar o aviso e voltar para o app não reabre o aviso', async () => {
  const app = setup({ prefs: { ...ENABLED, relock: 'immediate' } });
  app.lock.start();
  await settle();
  app.lock.pause();
  app.advance(2 * SECOND);
  await app.answer(CANCELLED);
  app.advance(300);
  app.lock.resume();
  await settle();
  assert.equal(app.state().locked, true);
  assert.equal(app.prompts.length, 1);
  assert.deepEqual(app.state().failure, CANCELLED);
});

test('sair de verdade com a tela de bloqueio aberta mostra o aviso de novo ao voltar', async () => {
  const app = setup({ prefs: ENABLED });
  app.lock.start();
  await settle();
  await app.answer(CANCELLED);
  // Uma saída nova, começada depois de o aviso fechar (mesmo que curta).
  app.advance(AUTH_SETTLE_MS);
  await away(app, 2 * SECOND);
  assert.equal(app.prompts.length, 2);
  assert.equal(app.state().failure, null);
  await app.answer(SUCCESS);
  assert.equal(app.state().locked, false);
});

test('passado o instante do aviso, uma saída nova vale mesmo dentro do tempo de tolerância', async () => {
  const app = setup({ prefs: { ...ENABLED, relock: 'immediate' } });
  app.lock.start();
  await settle();
  await app.answer(SUCCESS);
  // Uma saída começada depois de desbloquear, já fora do instante em que o aviso fecha.
  app.advance(AUTH_SETTLE_MS);
  await away(app, SECOND);
  assert.equal(app.state().locked, true);
});

test('aparelho que pausa e retoma o app ao fechar o aviso: não bloqueia de novo nem reabre o aviso', async () => {
  // Deu certo, e o app ainda sai e volta num instante.
  const unlockedApp = setup({ prefs: { ...ENABLED, relock: 'immediate' } });
  unlockedApp.lock.start();
  await settle();
  await unlockedApp.answer(SUCCESS);
  unlockedApp.advance(200);
  await away(unlockedApp, 300);
  assert.equal(unlockedApp.state().locked, false);
  assert.equal(unlockedApp.prompts.length, 1);

  // Cancelado, e o app ainda sai e volta num instante: o aviso não volta sozinho.
  const lockedApp = setup({ prefs: ENABLED });
  lockedApp.lock.start();
  await settle();
  await lockedApp.answer(CANCELLED);
  lockedApp.advance(200);
  await away(lockedApp, 300);
  assert.equal(lockedApp.state().locked, true);
  assert.equal(lockedApp.prompts.length, 1);
  assert.deepEqual(lockedApp.state().failure, CANCELLED);
});

test('a volta do aviso só é ignorada por pouco tempo', async () => {
  const app = setup({ prefs: ENABLED });
  app.lock.start();
  await settle();
  app.lock.pause();
  await app.answer(SUCCESS);
  // O app ficou fora muito depois de a confirmação terminar.
  app.advance(AUTH_GRACE_MS + 2 * MINUTE);
  app.lock.resume();
  await settle();
  assert.equal(app.state().locked, true);
});

test('câmera, arquivos, compartilhar e Health Connect: dentro do tempo não bloqueia; depois, pede uma vez só', async () => {
  const app = await unlocked({ prefs: { ...ENABLED, relock: '5m' } });
  // Várias telas do sistema seguidas, todas curtas.
  for (let i = 0; i < 5; i += 1) {
    await away(app, 40 * SECOND);
    app.advance(5 * SECOND);
  }
  assert.equal(app.state().locked, false);
  assert.equal(app.prompts.length, 1);

  // Uma saída longa: um aviso, e nenhum outro depois que ele fecha.
  await away(app, 6 * MINUTE);
  assert.equal(app.prompts.length, 2);
  app.lock.pause();
  app.advance(3 * SECOND);
  await app.answer(SUCCESS);
  app.lock.resume();
  await settle();
  assert.equal(app.state().locked, false);
  assert.equal(app.prompts.length, 2);
});

test('uma confirmação presa não segura o bloqueio depois do tempo fora', async () => {
  const app = await unlocked();
  // A pessoa abre o aviso de desligar e sai do app sem responder; a resposta nunca chega.
  app.lock.setEnabled(false);
  await settle();
  assert.equal(app.prompts.length, 2);
  await away(app, 2 * MINUTE);
  assert.equal(app.state().locked, true);
  assert.equal(app.state().enabled, true);
  // O botão continua valendo.
  app.lock.unlock();
  await settle();
  assert.equal(app.prompts.length, 3);
  await app.answer(SUCCESS);
  assert.equal(app.state().locked, false);
});

// ---------- ligar e desligar ----------

test('ligar pede uma confirmação; cancelar deixa desligado', async () => {
  const app = setup();
  await app.lock.start();
  const pending = app.lock.setEnabled(true);
  await settle();
  assert.equal(app.prompts.length, 1);
  assert.deepEqual(app.prompts[0].prompt, LOCK_PROMPTS.enable);
  assert.equal(app.state().authenticating, true);
  await app.answer(CANCELLED);
  assert.deepEqual(await pending, { ok: false, result: 'cancelled', reason: null });
  assert.equal(app.state().enabled, false);
  assert.equal(app.state().authenticating, false);
  assert.equal(app.storage.saved(), null, 'nada foi gravado');
  assert.deepEqual(app.secure, [false]);
});

test('ligar com a confirmação certa grava, protege a tela e não bloqueia na hora', async () => {
  const app = setup();
  await app.lock.start();
  const pending = app.lock.setEnabled(true);
  await settle();
  // O aviso tirou o app da tela; a volta dele não pode bloquear logo depois de ligar.
  app.lock.pause();
  app.advance(3 * SECOND);
  await app.answer(SUCCESS);
  app.lock.resume();
  await settle();
  assert.deepEqual(await pending, { ok: true });
  assert.equal(app.state().enabled, true);
  assert.equal(app.state().locked, false);
  assert.deepEqual(app.storage.saved(), ENABLED);
  assert.deepEqual(app.secure, [false, true]);
  assert.equal(app.prompts.length, 1);
});

test('ligar falha com o motivo quando a confirmação falha', async () => {
  const app = setup();
  const pending = app.lock.setEnabled(true);
  await settle();
  await app.answer({ result: 'failed', reason: 'lockout' });
  assert.deepEqual(await pending, { ok: false, result: 'failed', reason: 'lockout' });
  assert.equal(app.state().enabled, false);
});

test('ligar em um celular sem bloqueio de tela não mostra aviso nenhum e fica desligado', async () => {
  const app = setup({ device: NO_SCREEN_LOCK });
  assert.deepEqual(await app.lock.setEnabled(true), { ok: false, result: 'failed', reason: 'no_screen_lock' });
  assert.equal(app.prompts.length, 0);
  assert.equal(app.state().enabled, false);
  assert.equal(app.state().notice, null);
  assert.deepEqual(app.state().device, NO_SCREEN_LOCK);
});

test('desligar também pede uma confirmação; cancelar deixa ligado', async () => {
  const app = await unlocked();
  const pending = app.lock.setEnabled(false);
  await settle();
  assert.deepEqual(app.prompts.at(-1).prompt, LOCK_PROMPTS.disable);
  await app.answer(CANCELLED);
  assert.deepEqual(await pending, { ok: false, result: 'cancelled', reason: null });
  assert.equal(app.state().enabled, true);
  assert.equal(app.storage.saved().enabled, true);

  const again = app.lock.setEnabled(false);
  await settle();
  await app.answer(SUCCESS);
  assert.deepEqual(await again, { ok: true });
  assert.equal(app.state().enabled, false);
  assert.equal(app.storage.saved().enabled, false);
  assert.deepEqual(app.secure, [true, false]);
  // Desligado, voltar para o app não bloqueia mais.
  await away(app, 10 * MINUTE);
  assert.equal(app.state().locked, false);
});

test('pedir o mesmo estado não pede confirmação; dois pedidos juntos, só um aviso', async () => {
  const app = setup();
  assert.deepEqual(await app.lock.setEnabled(false), { ok: true });
  assert.equal(app.prompts.length, 0);

  const first = app.lock.setEnabled(true);
  await settle();
  assert.deepEqual(await app.lock.setEnabled(true), { ok: false, result: 'cancelled', reason: null });
  assert.equal(app.prompts.length, 1);
  await app.answer(SUCCESS);
  assert.deepEqual(await first, { ok: true });
});

// ---------- tela protegida ----------

test('a tela protegida acompanha os dois ajustes e só é enviada quando muda', async () => {
  const app = setup({ prefs: { ...ENABLED, hideInRecents: false } });
  app.lock.start();
  await settle();
  await app.answer(SUCCESS);
  assert.deepEqual(app.secure, [false]);

  app.lock.setHideInRecents(true);
  assert.deepEqual(app.secure, [false, true]);
  assert.equal(app.storage.saved().hideInRecents, true);
  app.lock.setHideInRecents(true);
  assert.deepEqual(app.secure, [false, true]);

  app.lock.setHideInRecents(false);
  assert.deepEqual(app.secure, [false, true, false]);
});

test('com o bloqueio desligado, "ocultar nos recentes" fica guardado mas não protege a tela', async () => {
  const app = setup();
  await app.lock.start();
  app.lock.setHideInRecents(false);
  app.lock.setHideInRecents(true);
  assert.deepEqual(app.secure, [false]);
  assert.equal(app.storage.saved().hideInRecents, true);
});

// ---------- o celular ficou sem bloqueio de tela ----------

test('ao abrir sem bloqueio de tela no celular: o bloqueio do app desliga e avisa uma vez', async () => {
  const app = setup({ prefs: ENABLED, device: NO_SCREEN_LOCK });
  assert.equal(app.state().locked, true);
  await app.lock.start();
  assert.equal(app.prompts.length, 0, 'não há o que confirmar');
  assert.equal(app.state().locked, false);
  assert.equal(app.state().enabled, false);
  assert.equal(app.state().notice, 'no_screen_lock');
  assert.equal(app.storage.saved().enabled, false);
  assert.deepEqual(app.secure, [true, false]);

  app.lock.dismissNotice();
  assert.equal(app.state().notice, null);
  // Na próxima abertura o app já abre direto, sem aviso.
  const next = createAppLock({
    native: {
      isNativeApp: () => true,
      getDeviceLockStatus: async () => NO_SCREEN_LOCK,
      setSecureScreen: async () => {},
    },
    storage: app.storage,
  });
  assert.equal(next.getState().locked, false);
  assert.equal(next.getState().notice, null);
});

test('o bloqueio de tela sumiu com o app em segundo plano: desliga ao voltar, em vez de trancar', async () => {
  const app = await unlocked();
  app.world.device = NO_SCREEN_LOCK;
  await away(app, 2 * MINUTE);
  assert.equal(app.state().locked, false);
  assert.equal(app.state().enabled, false);
  assert.equal(app.state().notice, 'no_screen_lock');
  assert.equal(app.prompts.length, 1);
});

test('o aviso do sistema diz que não há bloqueio de tela: mesmo desfecho', async () => {
  const app = setup({ prefs: ENABLED });
  app.lock.start();
  await settle();
  await app.answer({ result: 'failed', reason: 'no_screen_lock' });
  assert.equal(app.state().locked, false);
  assert.equal(app.state().enabled, false);
  assert.equal(app.state().notice, 'no_screen_lock');
});

test('outras falhas do aparelho nunca desligam o bloqueio', async () => {
  for (const reason of ['unavailable', 'unsupported', 'lockout_permanent', 'timeout', 'error']) {
    const app = setup({ prefs: ENABLED });
    app.lock.start();
    await settle();
    await app.answer({ result: 'failed', reason });
    assert.equal(app.state().locked, true, reason);
    assert.equal(app.state().enabled, true, reason);
    assert.equal(app.state().notice, null, reason);
  }
});

test('sem digital cadastrada, o aviso do sistema ainda é pedido (PIN, padrão ou senha)', async () => {
  // A digital foi removida, mas o celular continua com bloqueio de tela.
  const app = setup({ prefs: ENABLED, device: { available: false, reason: 'unavailable' } });
  app.lock.start();
  await settle();
  assert.equal(app.prompts.length, 1);
  await app.answer(SUCCESS);
  assert.equal(app.state().locked, false);
  assert.equal(app.state().enabled, true);
});

test('refreshDevice: atualiza a situação e desliga o bloqueio se o celular ficou sem bloqueio de tela', async () => {
  const app = await unlocked();
  assert.deepEqual(await app.lock.refreshDevice(), AVAILABLE);
  assert.equal(app.state().enabled, true);

  app.world.device = NO_SCREEN_LOCK;
  assert.deepEqual(await app.lock.refreshDevice(), NO_SCREEN_LOCK);
  assert.deepEqual(app.state().device, NO_SCREEN_LOCK);
  assert.equal(app.state().enabled, false);
  assert.equal(app.state().notice, 'no_screen_lock');
  assert.deepEqual(app.secure, [true, false]);
});

test('desligar em um celular sem bloqueio de tela não exige confirmação nem mostra o aviso', async () => {
  const app = await unlocked();
  app.world.device = NO_SCREEN_LOCK;
  assert.deepEqual(await app.lock.setEnabled(false), { ok: true });
  assert.equal(app.state().enabled, false);
  assert.equal(app.state().notice, null);
  assert.equal(app.prompts.length, 1);
});

test('erro ao falar com o aparelho vira falha, nunca desbloqueio', async () => {
  const native = {
    isNativeApp: () => true,
    getDeviceLockStatus: async () => {
      throw new Error('ponte fora do ar');
    },
    authenticateWithDevice: async () => SUCCESS,
    setSecureScreen: async () => {
      throw new Error('ponte fora do ar');
    },
  };
  const storage = memoryStorage({ [LOCK_PREFS_KEY]: JSON.stringify(ENABLED) });
  const lock = createAppLock({ native, storage, now: () => 0 });
  await lock.start();
  assert.equal(lock.getState().locked, true);
  assert.deepEqual(lock.getState().failure, { result: 'failed', reason: 'error' });
  assert.deepEqual(await lock.refreshDevice(), { available: false, reason: 'unavailable' });
  assert.equal(lock.getState().enabled, true);
});

// ---------- armazenamento e ouvintes ----------

test('armazenamento bloqueado: vale o padrão e nada lança erro', async () => {
  const storage = {
    getItem: () => {
      throw new Error('bloqueado');
    },
    setItem: () => {
      throw new Error('bloqueado');
    },
  };
  const lock = createAppLock({
    native: {
      isNativeApp: () => true,
      getDeviceLockStatus: async () => AVAILABLE,
      authenticateWithDevice: async () => SUCCESS,
      setSecureScreen: async () => true,
    },
    storage,
    now: () => 0,
  });
  assert.equal(lock.getState().enabled, false);
  assert.deepEqual(await lock.setEnabled(true), { ok: true });
  assert.equal(lock.getState().enabled, true);
  lock.setRelock('5m');
  assert.equal(lock.getState().relock, '5m');
});

test('os ouvintes são avisados só quando o estado muda, e o estado é imutável', async () => {
  const app = setup({ prefs: ENABLED });
  let calls = 0;
  const stop = app.lock.subscribe(() => {
    calls += 1;
  });
  const before = app.state();
  assert.ok(Object.isFrozen(before));
  app.lock.setRelock('1m'); // o mesmo valor
  app.lock.dismissNotice();
  assert.equal(calls, 0);
  assert.equal(app.state(), before);

  app.lock.setRelock('5m');
  assert.equal(calls, 1);
  assert.notEqual(app.state(), before);
  stop();
  app.lock.setRelock('1m');
  assert.equal(calls, 1);
});

// ---------- conteúdo coberto fora da tela ----------

test('com o bloqueio ligado, o conteúdo é coberto ao sair e descoberto ao voltar dentro do tempo', async () => {
  const app = await unlocked();
  app.lock.pause();
  assert.equal(app.state().shielded, true);
  assert.equal(app.state().locked, false);
  app.advance(10 * SECOND);
  app.lock.resume();
  assert.equal(app.state().shielded, false);
  assert.equal(app.state().locked, false);
});

test('ao voltar depois do tempo, passa de coberto para bloqueado sem mostrar o conteúdo no meio', async () => {
  const app = await unlocked();
  app.lock.pause();
  app.advance(2 * MINUTE);
  const seen = [];
  app.lock.subscribe(() => seen.push({ ...app.state() }));
  app.lock.resume();
  await settle();
  assert.ok(seen.length > 0);
  assert.ok(
    seen.every((state) => state.locked || state.shielded),
    'nenhum estado intermediário deixa o conteúdo à mostra',
  );
  assert.equal(app.state().locked, true);
  assert.equal(app.state().shielded, false);
});

test('sem o bloqueio ligado, sair do app não cobre nada', async () => {
  const app = setup();
  await app.lock.start();
  app.lock.pause();
  assert.equal(app.state().shielded, false);
  app.lock.resume();
  assert.equal(app.state().shielded, false);
});

test('desligar o bloqueio com o app fora da tela também descobre o conteúdo', async () => {
  const app = await unlocked();
  const pending = app.lock.setEnabled(false);
  await settle();
  app.lock.pause(); // o aviso do sistema tirou o app da tela
  assert.equal(app.state().shielded, true);
  await app.answer(SUCCESS);
  assert.deepEqual(await pending, { ok: true });
  assert.equal(app.state().shielded, false);
  app.lock.resume();
  assert.equal(app.state().shielded, false);
  assert.equal(app.state().locked, false);
});

test('a volta do próprio aviso de ligar descobre o conteúdo', async () => {
  const app = setup();
  await app.lock.start();
  const pending = app.lock.setEnabled(true);
  await settle();
  await app.answer(SUCCESS);
  await pending;
  // Uma saída curta logo depois: coberto ao sair, descoberto ao voltar.
  app.advance(SECOND);
  app.lock.pause();
  assert.equal(app.state().shielded, true);
  app.advance(5 * SECOND);
  app.lock.resume();
  assert.equal(app.state().shielded, false);
  assert.equal(app.state().locked, false);
});
