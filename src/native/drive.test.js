import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRIVE_AUTH_STATUSES, TOKEN_CHANNEL_PATTERN, normalizeDriveAuth, openTokenChannel } from './drive.js';

test('o canal do token tem nome sorteado, recebe o token uma vez e some ao fechar', () => {
  const win = {};
  const channel = openTokenChannel(win);
  const other = openTokenChannel(win);
  assert.match(channel.name, TOKEN_CHANNEL_PATTERN);
  assert.notEqual(channel.name, other.name);
  assert.deepEqual(Object.keys(win), [], 'a função não aparece ao listar window');
  assert.equal(typeof win[channel.name], 'function');

  assert.equal(channel.take(), null);
  for (const bad of [null, undefined, '', 42, {}]) win[channel.name](bad);
  assert.equal(channel.take(), null);
  win[channel.name]('token-de-acesso');
  assert.equal(other.take(), null, 'cada canal só vê o que foi entregue a ele');
  assert.equal(channel.take(), 'token-de-acesso');
  assert.equal(channel.take(), null, 'o token sai do canal ao ser lido');

  win[channel.name]('outro');
  channel.close();
  assert.equal(channel.take(), null);
  assert.equal(channel.name in win, false);
  other.close();
  assert.deepEqual(Object.getOwnPropertyNames(win), []);
});

test('o resultado só traz o token quando o status é granted', () => {
  assert.deepEqual(normalizeDriveAuth('granted', 'abc'), { status: 'granted', accessToken: 'abc' });
  assert.deepEqual(normalizeDriveAuth('granted', null), { status: 'error', accessToken: null });
  assert.deepEqual(normalizeDriveAuth('granted', ''), { status: 'error', accessToken: null });
  for (const status of DRIVE_AUTH_STATUSES.filter((name) => name !== 'granted')) {
    assert.deepEqual(normalizeDriveAuth(status, 'abc'), { status, accessToken: null }, status);
  }
  assert.deepEqual(normalizeDriveAuth('novidade', 'abc'), { status: 'error', accessToken: null });
  assert.deepEqual(normalizeDriveAuth(undefined, undefined), { status: 'error', accessToken: null });
});
