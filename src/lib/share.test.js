import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isShareCancel, SHARE_DIALOG_TITLE, SHARE_TITLE, shareImage, shareText } from './share.js';

// Plataforma falsa: registra as chamadas; cada função pode ser trocada por teste.
function fakePlatform(overrides = {}) {
  const calls = [];
  const record =
    (name, result) =>
    (...args) => {
      calls.push([name, ...args]);
      return typeof result === 'function' ? result(...args) : result;
    };
  return {
    calls,
    isNative: () => false,
    writeCacheFile: record('writeCacheFile', async (name) => `file:///data/cache/${name}`),
    nativeShare: record('nativeShare', async () => ({ activityType: 'com.whatsapp' })),
    toBase64: record('toBase64', async () => 'iVBORw0KGgo='),
    toFile: (blob, name) => ({ blob, name, type: 'image/png' }),
    canShareFiles: record('canShareFiles', false),
    webShare: record('webShare', async () => undefined),
    download: record('download', undefined),
    copyText: record('copyText', async () => undefined),
    ...overrides,
  };
}

const blob = { type: 'image/png', size: 1234 };
const filename = 'resumo-diet-tracker-2026-12-07-a-2026-12-20.png';
const abort = () => Object.assign(new Error('Share canceled'), { name: 'AbortError' });

test('isShareCancel reconhece o cancelamento do navegador e do Android', () => {
  assert.equal(isShareCancel(abort()), true);
  assert.equal(isShareCancel(new Error('Share canceled')), true);
  assert.equal(isShareCancel(Object.assign(new Error('x'), { name: 'NotAllowedError' })), false);
  assert.equal(isShareCancel(null), false);
});

test('imagem no app Android: grava no cache e compartilha o arquivo', async () => {
  const platform = fakePlatform({ isNative: () => true });
  assert.equal(await shareImage({ blob, filename }, platform), 'shared');
  assert.deepEqual(platform.calls, [
    ['toBase64', blob],
    ['writeCacheFile', filename, 'iVBORw0KGgo='],
    ['nativeShare', { title: SHARE_TITLE, files: [`file:///data/cache/${filename}`], dialogTitle: SHARE_DIALOG_TITLE }],
  ]);
});

test('imagem no app Android: cancelar não é erro; outros erros sobem', async () => {
  const cancelled = fakePlatform({
    isNative: () => true,
    nativeShare: async () => {
      throw new Error('Share canceled');
    },
  });
  assert.equal(await shareImage({ blob, filename }, cancelled), 'cancelled');

  const broken = fakePlatform({
    isNative: () => true,
    writeCacheFile: async () => {
      throw new Error('disco cheio');
    },
  });
  await assert.rejects(shareImage({ blob, filename }, broken), /disco cheio/);
});

test('imagem no navegador com Web Share de arquivos: compartilha', async () => {
  const platform = fakePlatform({ canShareFiles: () => true });
  assert.equal(await shareImage({ blob, filename }, platform), 'shared');
  const [[name, data]] = platform.calls.filter(([n]) => n === 'webShare');
  assert.equal(name, 'webShare');
  assert.equal(data.title, SHARE_TITLE);
  assert.deepEqual(data.files, [{ blob, name: filename, type: 'image/png' }]);
  assert.equal(
    platform.calls.some(([n]) => n === 'download'),
    false,
  );
});

test('imagem no navegador: cancelar fica aberto; recusa do navegador baixa o PNG', async () => {
  const cancelled = fakePlatform({ canShareFiles: () => true, webShare: async () => Promise.reject(abort()) });
  assert.equal(await shareImage({ blob, filename }, cancelled), 'cancelled');
  assert.equal(
    cancelled.calls.some(([n]) => n === 'download'),
    false,
  );

  const refused = fakePlatform({
    canShareFiles: () => true,
    webShare: async () => Promise.reject(Object.assign(new Error('sem gesto'), { name: 'NotAllowedError' })),
  });
  assert.equal(await shareImage({ blob, filename }, refused), 'downloaded');
  assert.deepEqual(refused.calls.at(-1), ['download', blob, filename]);
});

test('imagem no navegador sem Web Share de arquivos (ou se canShare falhar): baixa o PNG', async () => {
  const platform = fakePlatform();
  assert.equal(await shareImage({ blob, filename }, platform), 'downloaded');
  assert.deepEqual(platform.calls.at(-1), ['download', blob, filename]);

  const throwing = fakePlatform({
    canShareFiles: () => {
      throw new TypeError('files não suportado');
    },
  });
  assert.equal(await shareImage({ blob, filename }, throwing), 'downloaded');
});

test('texto: no app Android, compartilha; no navegador, copia', async () => {
  const native = fakePlatform({ isNative: () => true });
  assert.equal(await shareText({ text: 'Resumo' }, native), 'shared');
  assert.deepEqual(native.calls, [
    ['nativeShare', { title: SHARE_TITLE, text: 'Resumo', dialogTitle: SHARE_DIALOG_TITLE }],
  ]);

  const web = fakePlatform();
  assert.equal(await shareText({ text: 'Resumo' }, web), 'copied');
  assert.deepEqual(web.calls, [['copyText', 'Resumo']]);
});

test('texto: cancelar no Android não é erro; falha ao copiar sobe', async () => {
  const native = fakePlatform({
    isNative: () => true,
    nativeShare: async () => Promise.reject(new Error('Share canceled')),
  });
  assert.equal(await shareText({ text: 'Resumo' }, native), 'cancelled');

  const web = fakePlatform({ copyText: async () => Promise.reject(new Error('sem permissão')) });
  await assert.rejects(shareText({ text: 'Resumo' }, web), /sem permissão/);
});
