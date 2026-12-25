import assert from 'node:assert/strict';
import { test } from 'node:test';
import { haptic, hapticsEnabled, hapticsHint, setHapticsEnabled, tap, tapOnToggle } from './haptics.js';

function memoryStorage() {
  const data = new Map();
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) };
}

const fakeNavigator = () => {
  const calls = [];
  return { calls, vibrate: (pattern) => calls.push(pattern) };
};

// O app Android (native) ou o site (web), só com o que o retorno tátil usa.
const fakeNative = (isNative) => {
  const calls = [];
  return { calls, isNativeApp: () => isNative, performHaptic: (kind) => calls.push(kind) };
};
const web = () => fakeNative(false);

test('vibração vem ligada e pode ser desligada neste aparelho', () => {
  const storage = memoryStorage();
  const navigator = fakeNavigator();
  assert.equal(hapticsEnabled(storage), true);
  tap({ storage, navigator, native: web() });
  assert.deepEqual(navigator.calls, [10]);

  setHapticsEnabled(false, storage);
  assert.equal(storage.getItem('diet-haptics'), 'off');
  tap({ storage, navigator, native: web() });
  assert.deepEqual(navigator.calls, [10]);
});

test('sem suporte a vibração ou com armazenamento bloqueado, nada quebra', () => {
  const blocked = {
    getItem: () => {
      throw new Error('bloqueado');
    },
    setItem: () => {
      throw new Error('bloqueado');
    },
  };
  assert.doesNotThrow(() => tap({ storage: blocked, navigator: {}, native: web() }));
  assert.doesNotThrow(() => tap({ storage: blocked, navigator: undefined, native: web() }));
  setHapticsEnabled(false, blocked); // fica na memória
  assert.equal(hapticsEnabled(blocked), false);
  setHapticsEnabled(true, blocked);
  assert.equal(hapticsEnabled(blocked), true);
});

test('no site, cada tipo de toque tem a sua vibração', () => {
  const storage = memoryStorage();
  const navigator = fakeNavigator();
  for (const kind of ['tap', 'toggleOn', 'toggleOff', 'confirm', 'reject', 'outro', undefined]) {
    haptic(kind, { storage, navigator, native: web() });
  }
  assert.deepEqual(navigator.calls, [10, 10, 10, 20, [25, 50, 25], 10, 10]);
});

test('no app Android, o retorno tátil é o nativo, e nunca o navigator.vibrate', () => {
  const storage = memoryStorage();
  const navigator = fakeNavigator();
  const native = fakeNative(true);
  tap({ storage, navigator, native });
  haptic('confirm', { storage, navigator, native });
  haptic('reject', { storage, navigator, native });
  haptic('desconhecido', { storage, navigator, native });
  assert.deepEqual(native.calls, ['tap', 'confirm', 'reject', 'tap']);
  assert.deepEqual(navigator.calls, []);

  // O interruptor dos Ajustes continua mandando.
  setHapticsEnabled(false, storage);
  haptic('confirm', { storage, navigator, native });
  assert.deepEqual(native.calls, ['tap', 'confirm', 'reject', 'tap']);
});

test('tapOnToggle só reage a switches e botões de escolha, e diz o que o toque fez', () => {
  const storage = memoryStorage();
  setHapticsEnabled(true, storage); // o teste anterior deixou a preferência desligada na memória
  const native = fakeNative(true);
  // A tela se refaz depois do toque: `rerender` roda o que ficou esperando por isso.
  const waiting = [];
  const rerender = () => waiting.splice(0).forEach((run) => run());
  const options = { storage, native, defer: (run) => waiting.push(run) };
  const control = (attributes) => ({ attributes, getAttribute: (name) => attributes[name] ?? null });
  const click = (found) => ({ target: { closest: () => found } });
  // Toca no controle; a página troca os atributos dele (ou não) e se refaz.
  const touch = (found, changes = {}) => {
    tapOnToggle(click(found), options);
    assert.deepEqual(native.calls, [], 'antes de a tela se refazer, ainda não se sabe o que o toque fez');
    Object.assign(found.attributes ?? {}, changes);
    rerender();
    return native.calls.splice(0);
  };

  assert.doesNotThrow(() => tapOnToggle(click(null), options));
  assert.doesNotThrow(() => tapOnToggle({ target: null }, options));
  rerender();
  assert.deepEqual(native.calls, []);

  // Interruptor: ligou, desligou.
  assert.deepEqual(touch(control({ 'aria-checked': 'false' }), { 'aria-checked': 'true' }), ['toggleOn']);
  assert.deepEqual(touch(control({ 'aria-checked': 'true' }), { 'aria-checked': 'false' }), ['toggleOff']);
  // Botão de escolha: escolhido, desfeito.
  assert.deepEqual(touch(control({ 'aria-pressed': 'false' }), { 'aria-pressed': 'true' }), ['toggleOn']);
  assert.deepEqual(touch(control({ 'aria-pressed': 'true' }), { 'aria-pressed': 'false' }), ['toggleOff']);
  // A opção já escolhida de um grupo continua escolhida: só o toque leve.
  assert.deepEqual(touch(control({ 'aria-pressed': 'true' })), ['tap']);
  assert.deepEqual(touch(control({ 'aria-checked': 'false' })), ['tap']);
  assert.deepEqual(touch({}), ['tap']); // sem os atributos (ou sem getAttribute)

  // Sem `defer`, espera a tela se refazer por conta própria (não pede nada na hora).
  tapOnToggle(click(control({ 'aria-pressed': 'false' })), { storage, native });
  assert.deepEqual(native.calls, []);
});

test('a linha de apoio dos Ajustes diz o que o aparelho faz', () => {
  const vibrates = { vibrate: () => true };
  assert.equal(hapticsHint({ navigator: vibrates, native: web() }), 'Ao salvar, excluir e alternar opções');
  assert.equal(hapticsHint({ navigator: {}, native: web() }), 'Este navegador não oferece vibração');
  assert.equal(hapticsHint({ navigator: undefined, native: web() }), 'Este navegador não oferece vibração');
  // No app, o navigator.vibrate existe e não faz nada: quem manda é o ajuste do Android.
  const inApp = hapticsHint({ navigator: vibrates, native: fakeNative(true) });
  assert.equal(inApp, 'Segue o ajuste de vibração do celular');
});
