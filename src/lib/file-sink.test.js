import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bytesToBase64, createDownloadSink, createShareSink } from './file-sink.js';
import { bytesSource, openZip, zipSync } from './zip.js';

const bytesOf = (base64) => new Uint8Array(Buffer.from(base64, 'base64'));

function noise(length, seed = 1) {
  const out = new Uint8Array(length);
  let s = seed;
  for (let i = 0; i < length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out[i] = s >>> 16;
  }
  return out;
}

// Filesystem e Share do Capacitor simulados: arquivos na memória e registro das chamadas.
function fakeNative({ share } = {}) {
  const files = new Map();
  const calls = [];
  const Filesystem = {
    async rmdir({ path, directory, recursive }) {
      calls.push(`rmdir ${directory} ${path} ${recursive}`);
      const inside = [...files.keys()].filter((name) => name.startsWith(`${path}/`));
      if (!inside.length) throw new Error('Folder does not exist.');
      for (const name of inside) files.delete(name);
    },
    async writeFile({ path, directory, data, recursive, encoding }) {
      assert.equal(encoding, undefined, 'sem encoding: os dados vão em base64');
      calls.push(`writeFile ${directory} ${path} ${recursive}`);
      files.set(path, [bytesOf(data)]);
      return { uri: `file:///cache/${path}` };
    },
    async appendFile({ path, directory, data }) {
      calls.push(`appendFile ${directory} ${path}`);
      files.get(path).push(bytesOf(data));
    },
    async getUri({ path, directory }) {
      calls.push(`getUri ${directory} ${path}`);
      return { uri: `file:///cache/${path}` };
    },
  };
  const Share = {
    async share(options) {
      calls.push(`share ${JSON.stringify(options)}`);
      if (share) return share(options);
      return { activityType: 'com.google.android.apps.docs' };
    },
  };
  const content = (path) => Buffer.concat(files.get(path));
  return { Filesystem, Share, files, calls, content };
}

test('bytesToBase64 confere com o Buffer, inclusive em blocos grandes', () => {
  assert.equal(bytesToBase64(new Uint8Array(0)), '');
  assert.equal(bytesToBase64(new TextEncoder().encode('fotos')), 'Zm90b3M=');
  const big = noise(100_001, 5);
  assert.equal(bytesToBase64(big), Buffer.from(big).toString('base64'));
});

test('app Android: grava em blocos no cache e abre a folha de compartilhamento', async () => {
  const native = fakeNative();
  const zip = zipSync([
    { name: '2026-12-21_frente.jpg', data: noise(2500, 1) },
    { name: '2026-12-21_lado.jpg', data: noise(1800, 2) },
  ]);
  const sink = createShareSink({ ...native, chunkBytes: 1000 })('diet-tracker-fotos-2026-12-22.zip');
  // Partes de tamanhos variados, como as do escritor de zip.
  await sink.write(zip.subarray(0, 30));
  await sink.write(zip.subarray(30, 2600));
  await sink.write(zip.subarray(2600));
  const result = await sink.close();

  const path = 'fotos-exportadas/diet-tracker-fotos-2026-12-22.zip';
  assert.deepEqual(result, { via: 'share', shared: true, uri: `file:///cache/${path}` });
  assert.deepEqual(new Uint8Array(native.content(path)), zip);
  // Blocos de exatamente 1000 bytes, menos o último.
  assert.deepEqual(
    native.files.get(path).map((chunk) => chunk.length),
    [...Array(Math.floor(zip.length / 1000)).fill(1000), zip.length % 1000],
  );
  assert.deepEqual(native.calls.slice(0, 3), [
    'rmdir CACHE fotos-exportadas true',
    `writeFile CACHE ${path} true`,
    `appendFile CACHE ${path}`,
  ]);
  assert.deepEqual(native.calls.slice(-2), [
    `getUri CACHE ${path}`,
    `share ${JSON.stringify({ title: 'Fotos de progresso', dialogTitle: 'Salvar ou compartilhar', files: [`file:///cache/${path}`] })}`,
  ]);
  // O que chegou ao "disco" é um zip íntegro.
  const read = await openZip(bytesSource(new Uint8Array(native.content(path))));
  assert.deepEqual(await read.read(read.entries[1]), noise(1800, 2));
});

test('app Android: uma exportação nova apaga a anterior do cache', async () => {
  const native = fakeNative();
  const create = createShareSink(native);
  const first = create('a.zip');
  await first.write(noise(10));
  await first.close();
  const second = create('b.zip');
  await second.write(noise(20));
  await second.close();
  assert.deepEqual([...native.files.keys()], ['fotos-exportadas/b.zip']);
  await create.clear();
  assert.deepEqual([...native.files.keys()], []);
  await create.clear(); // pasta já vazia: sem erro
});

test('app Android: fechar a folha sem compartilhar não é erro; outras falhas são', async () => {
  for (const error of [new Error('Share canceled'), Object.assign(new Error('x'), { name: 'AbortError' })]) {
    const native = fakeNative({
      share: () => {
        throw error;
      },
    });
    const sink = createShareSink(native)('fotos.zip');
    await sink.write(noise(5));
    assert.deepEqual(await sink.close(), {
      via: 'share',
      shared: false,
      uri: 'file:///cache/fotos-exportadas/fotos.zip',
    });
  }
  const broken = fakeNative({
    share: () => {
      throw new Error('No Activity found to handle Intent');
    },
  });
  const sink = createShareSink(broken)('fotos.zip');
  await sink.write(noise(5));
  await assert.rejects(sink.close(), /No Activity/);
});

test('app Android: desistir no meio apaga o que foi gravado; arquivo vazio também é criado', async () => {
  const native = fakeNative();
  const create = createShareSink({ ...native, chunkBytes: 100 });
  const sink = create('fotos.zip');
  await sink.write(noise(250));
  assert.equal(native.files.size, 1);
  await sink.abort();
  assert.equal(native.files.size, 0);

  const empty = create('vazio.zip');
  await empty.close();
  assert.equal(native.content('fotos-exportadas/vazio.zip').length, 0);
});

test('navegador: junta as partes num Blob e dispara o download', async () => {
  const clicks = [];
  const revoked = [];
  const timers = [];
  let blob = null;
  const sink = createDownloadSink({
    document: {
      createElement: (tag) => ({
        tag,
        click() {
          clicks.push({ href: this.href, download: this.download });
        },
      }),
    },
    URL: {
      createObjectURL: (b) => ((blob = b), 'blob:fotos'),
      revokeObjectURL: (url) => revoked.push(url),
    },
    Blob,
    setTimeout: (fn) => timers.push(fn),
  })('diet-tracker-fotos-2026-12-22.zip', 'application/zip');

  const zip = zipSync([{ name: '2026-12-21_frente.jpg', data: noise(900, 3) }]);
  await sink.write(zip.subarray(0, 100));
  await sink.write(zip.subarray(100));
  assert.deepEqual(await sink.close(), { via: 'download', shared: true });
  assert.deepEqual(clicks, [{ href: 'blob:fotos', download: 'diet-tracker-fotos-2026-12-22.zip' }]);
  assert.equal(blob.type, 'application/zip');
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), zip);
  assert.deepEqual(revoked, []);
  timers.forEach((fn) => fn());
  assert.deepEqual(revoked, ['blob:fotos']);
});
