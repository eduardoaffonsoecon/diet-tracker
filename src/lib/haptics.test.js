import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hapticsEnabled, setHapticsEnabled, tap, tapOnToggle } from './haptics.js';

function memoryStorage() {
  const data = new Map();
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) };
}

const fakeNavigator = () => {
  const calls = [];
  return { calls, vibrate: (pattern) => calls.push(pattern) };
};

test('vibração vem ligada e pode ser desligada neste aparelho', () => {
  const storage = memoryStorage();
  const navigator = fakeNavigator();
  assert.equal(hapticsEnabled(storage), true);
  tap({ storage, navigator });
  assert.deepEqual(navigator.calls, [10]);

  setHapticsEnabled(false, storage);
  assert.equal(storage.getItem('diet-haptics'), 'off');
  tap({ storage, navigator });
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
  assert.doesNotThrow(() => tap({ storage: blocked, navigator: {} }));
  assert.doesNotThrow(() => tap({ storage: blocked, navigator: undefined }));
  setHapticsEnabled(false, blocked); // fica na memória
  assert.equal(hapticsEnabled(blocked), false);
  setHapticsEnabled(true, blocked);
  assert.equal(hapticsEnabled(blocked), true);
});

test('tapOnToggle só reage a switches e botões de escolha', () => {
  const target = (matches) => ({ target: { closest: () => (matches ? {} : null) } });
  assert.doesNotThrow(() => tapOnToggle(target(false)));
  assert.doesNotThrow(() => tapOnToggle(target(true)));
  assert.doesNotThrow(() => tapOnToggle({ target: null }));
});
