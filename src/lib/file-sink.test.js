import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SinkBusyError,
  bytesToBase64,
  createDownloadSink,
  createExclusiveSink,
  createShareSink,
  isSinkBusy,
  saveTextFile,
} from './file-sink.js';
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

// ---- Arquivos pequenos de texto (o backup em JSON e o CSV) ----

// Um navegador de mentira para o destino de download: guarda o Blob e os cliques.
function fakeBrowser() {
  const state = { clicks: [], blob: null };
  state.deps = {
    document: {
      createElement: () => ({
        click() {
          state.clicks.push({ href: this.href, download: this.download });
        },
      }),
    },
    URL: { createObjectURL: (blob) => ((state.blob = blob), 'blob:texto'), revokeObjectURL() {} },
    Blob,
    setTimeout() {},
  };
  return state;
}

const CSV_TEXT = '\uFEFF"Data","Anotação"\n"2026-12-22","pão de queijo, café"';

test('saveTextFile no navegador: baixa o texto com o nome e o tipo pedidos', async () => {
  const browser = fakeBrowser();
  const result = await saveTextFile(createDownloadSink(browser.deps), {
    filename: 'dieta_teste_2026-12-22.csv',
    type: 'text/csv;charset=utf-8;',
    text: CSV_TEXT,
  });
  assert.deepEqual(result, { via: 'download', shared: true });
  assert.deepEqual(browser.clicks, [{ href: 'blob:texto', download: 'dieta_teste_2026-12-22.csv' }]);
  assert.equal(browser.blob.type, 'text/csv;charset=utf-8;');
  const bytes = new Uint8Array(await browser.blob.arrayBuffer());
  // O BOM vai como bytes (EF BB BF) e os acentos em UTF-8.
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes), CSV_TEXT);
});

test('saveTextFile no app Android: grava o texto no cache e abre a folha de compartilhamento', async () => {
  const native = fakeNative();
  const json = JSON.stringify({ app: 'diet-tracker', entries: [{ date: '2026-12-22', note: 'maçã' }] }, null, 2);
  const result = await saveTextFile(createShareSink({ ...native, title: 'Backup do Diet Tracker' }), {
    filename: 'diet-tracker-backup-2026-12-22.json',
    type: 'application/json',
    text: json,
  });
  const path = 'fotos-exportadas/diet-tracker-backup-2026-12-22.json';
  assert.deepEqual(result, { via: 'share', shared: true, uri: `file:///cache/${path}` });
  assert.equal(native.content(path).toString('utf8'), json);
  assert.deepEqual(native.calls, [
    'rmdir CACHE fotos-exportadas true',
    `writeFile CACHE ${path} true`,
    `getUri CACHE ${path}`,
    `share ${JSON.stringify({
      title: 'Backup do Diet Tracker',
      dialogTitle: 'Salvar ou compartilhar',
      files: [`file:///cache/${path}`],
    })}`,
  ]);

  // Fechar a folha sem escolher um destino não é erro.
  const cancelled = fakeNative({
    share: () => {
      throw new Error('Share canceled');
    },
  });
  const outcome = await saveTextFile(createShareSink(cancelled), { filename: 'a.csv', type: 'text/csv', text: 'x' });
  assert.equal(outcome.shared, false);
});

test('saveTextFile: se a gravação ou a entrega falhar, apaga o que gravou e repassa o erro', async () => {
  const broken = fakeNative({
    share: () => {
      throw new Error('No Activity found to handle Intent');
    },
  });
  await assert.rejects(
    saveTextFile(createShareSink(broken), { filename: 'a.json', type: 'application/json', text: '{}' }),
    /No Activity/,
  );
  assert.equal(broken.files.size, 0);

  const full = fakeNative();
  full.Filesystem.writeFile = async () => {
    throw new Error('ENOSPC');
  };
  await assert.rejects(
    saveTextFile(createShareSink(full), { filename: 'a.csv', type: 'text/csv', text: 'x' }),
    /ENOSPC/,
  );
});

// ---- Uma exportação por vez na pasta do cache ----

test('createExclusiveSink: a segunda exportação é recusada enquanto a primeira grava ou compartilha', async () => {
  // A primeira folha de compartilhamento fica aberta até o teste a fechar; as seguintes, não.
  let finishShare = null;
  const native = fakeNative({
    share: () => (finishShare ? {} : new Promise((resolve) => (finishShare = resolve))),
  });
  const lock = { busy: false };
  // Duas fábricas (uma por exportação, como no app) com a mesma trava.
  const zips = createExclusiveSink(createShareSink({ ...native, chunkBytes: 100 }), lock);
  const texts = createExclusiveSink(createShareSink(native), lock);

  const backup = zips('backup.zip');
  await backup.write(noise(250, 7));
  // No meio da gravação: outra exportação não começa (ela apagaria o arquivo em andamento).
  assert.throws(() => texts('dados.csv'), SinkBusyError);
  await assert.rejects(saveTextFile(texts, { filename: 'dados.csv', type: 'text/csv', text: 'x' }), (error) => {
    assert.ok(isSinkBusy(error));
    assert.match(error.message, /Outra exportação está em andamento/);
    return true;
  });
  // A limpeza da pasta (ao abrir os Ajustes) também espera.
  await texts.clear();
  await zips.clear();
  assert.deepEqual([...native.files.keys()], ['fotos-exportadas/backup.zip']);

  await backup.write(noise(120, 8));
  const closing = backup.close();
  await new Promise((resolve) => setTimeout(resolve, 0));
  // Com a folha de compartilhamento aberta, continua valendo.
  assert.equal(lock.busy, true);
  assert.throws(() => texts('dados.csv'), SinkBusyError);
  finishShare({});
  assert.equal((await closing).shared, true);
  // O arquivo saiu inteiro: nada foi apagado no meio.
  assert.deepEqual(native.content('fotos-exportadas/backup.zip'), Buffer.concat([noise(250, 7), noise(120, 8)]));

  // Terminada a primeira, a próxima exportação entra (e apaga a anterior do cache).
  assert.equal(lock.busy, false);
  const next = await saveTextFile(texts, { filename: 'dados.csv', type: 'text/csv', text: 'x' });
  assert.equal(next.shared, true);
  assert.deepEqual([...native.files.keys()], ['fotos-exportadas/dados.csv']);
  assert.equal(lock.busy, false);
});

test('createExclusiveSink: desistir ou falhar libera a trava, e desistir depois de entregar não apaga nada', async () => {
  const lock = { busy: false };
  const native = fakeNative();
  // Blocos pequenos: cada write() já grava no cache.
  const create = createExclusiveSink(createShareSink({ ...native, chunkBytes: 8 }), lock);

  // Desistir no meio apaga o arquivo e libera.
  const dropped = create('a.zip');
  await dropped.write(noise(10));
  await dropped.abort();
  assert.equal(lock.busy, false);
  assert.equal(native.files.size, 0);

  // Depois de entregue, a pasta pode já ser de outra exportação: abort() não apaga mais nada, nem
  // solta a trava da outra.
  const first = create('primeiro.zip');
  await first.write(noise(10));
  await first.close();
  const second = create('segundo.zip');
  await second.write(noise(10));
  assert.deepEqual([...native.files.keys()], ['fotos-exportadas/segundo.zip']);
  await first.abort();
  assert.equal(lock.busy, true);
  assert.deepEqual([...native.files.keys()], ['fotos-exportadas/segundo.zip']);
  await second.close();
  assert.equal(native.content('fotos-exportadas/segundo.zip').length, 10);
  assert.equal(lock.busy, false);

  // Uma entrega que falha também libera.
  const broken = fakeNative({
    share: () => {
      throw new Error('No Activity found to handle Intent');
    },
  });
  const failing = createExclusiveSink(createShareSink(broken), lock)('b.zip');
  await failing.write(noise(10));
  await assert.rejects(failing.close(), /No Activity/);
  assert.equal(lock.busy, false);

  // Se o destino nem chega a ser criado, a trava não fica presa.
  const unlucky = createExclusiveSink(() => {
    throw new Error('sem destino');
  }, lock);
  assert.throws(() => unlucky('c.zip'), /sem destino/);
  assert.equal(lock.busy, false);
  await unlucky.clear(); // fábrica sem clear(): não faz nada
});
