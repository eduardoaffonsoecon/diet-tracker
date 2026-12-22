import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OWNER_KEY, claimDevice, readOwner } from './device-owner.js';

test('guarda o UID da conta dona do aparelho; sem armazenamento, não falha', () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  assert.equal(readOwner(storage), null);
  claimDevice('uid1', storage);
  assert.equal(data.get(OWNER_KEY), 'uid1');
  assert.equal(readOwner(storage), 'uid1');

  const blocked = {
    getItem: () => {
      throw new Error('bloqueado');
    },
    setItem: () => {
      throw new Error('bloqueado');
    },
  };
  assert.equal(readOwner(blocked), null);
  assert.doesNotThrow(() => claimDevice('uid1', blocked));
});
