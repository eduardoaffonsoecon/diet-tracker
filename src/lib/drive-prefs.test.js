import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_DRIVE_PREFS,
  DRIVE_PREFS_KEY,
  createDrivePrefs,
  normalizeDrivePrefs,
  parseDrivePrefs,
} from './drive-prefs.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

test('só os campos conhecidos valem; lixo volta ao padrão (desligado)', () => {
  assert.deepEqual(normalizeDrivePrefs(null), DEFAULT_DRIVE_PREFS);
  assert.deepEqual(normalizeDrivePrefs({ connected: 'sim' }), DEFAULT_DRIVE_PREFS);
  assert.deepEqual(normalizeDrivePrefs({ connected: true, lastSyncAt: '2026-12-22T07:00:00-03:00', token: 'x' }), {
    connected: true,
    lastSyncAt: '2026-12-22T10:00:00.000Z',
  });
  // Desligado não guarda a hora da última sincronização.
  assert.deepEqual(
    normalizeDrivePrefs({ connected: false, lastSyncAt: '2026-12-22T10:00:00.000Z' }),
    DEFAULT_DRIVE_PREFS,
  );
  for (const raw of [null, '', '{', '[]', '"x"', '{"connected":false}'])
    assert.equal(parseDrivePrefs(raw), DEFAULT_DRIVE_PREFS);
});

test('liga, lembra a última sincronização e, ao desligar, a chave some do aparelho', () => {
  const storage = memoryStorage();
  const prefs = createDrivePrefs({ storage, events: null });
  const seen = [];
  prefs.subscribe(() => seen.push(prefs.get()));
  assert.deepEqual(prefs.get(), DEFAULT_DRIVE_PREFS);

  prefs.set({ connected: true });
  prefs.set({ lastSyncAt: '2026-12-22T10:00:00.000Z' });
  assert.deepEqual(JSON.parse(storage.data.get(DRIVE_PREFS_KEY)), {
    connected: true,
    lastSyncAt: '2026-12-22T10:00:00.000Z',
  });
  // Outra abertura do app lê o mesmo.
  assert.deepEqual(createDrivePrefs({ storage, events: null }).get(), {
    connected: true,
    lastSyncAt: '2026-12-22T10:00:00.000Z',
  });

  // Nada além dos dois fatos é gravado, mesmo que alguém tente.
  prefs.set({ accessToken: 'segredo', token: 'segredo' });
  assert.equal(storage.data.get(DRIVE_PREFS_KEY).includes('segredo'), false);

  prefs.set({ connected: false });
  assert.equal(storage.data.has(DRIVE_PREFS_KEY), false);
  assert.deepEqual(prefs.get(), DEFAULT_DRIVE_PREFS);
  assert.deepEqual(
    seen.map((value) => value.connected),
    [true, true, true, false],
  );
});

test('sem armazenamento (bloqueado), vale em memória e não quebra', () => {
  const prefs = createDrivePrefs({
    storage: {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => {
        throw new Error('bloqueado');
      },
      removeItem: () => {},
    },
    events: null,
  });
  assert.equal(prefs.set({ connected: true }).connected, true);
  assert.equal(prefs.get().connected, true);
});
