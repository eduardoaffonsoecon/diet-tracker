import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ZipError, bytesSource, blobSource, concatBytes, crc32, createZipWriter, openZip, zipSync } from './zip.js';

const text = (s) => new TextEncoder().encode(s);
const has = (command) => spawnSync(command, ['-v'], { stdio: 'ignore' }).status === 0;

// Bytes pseudoaleatórios determinísticos (como um JPEG: não comprimem).
function noise(length, seed = 1) {
  const out = new Uint8Array(length);
  let s = seed;
  for (let i = 0; i < length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out[i] = s >>> 16;
  }
  return out;
}

const FILES = [
  { name: 'manifest.json', data: text('{"app":"diet-tracker","fotos":2}') },
  { name: '2026-12-21_frente.jpg', data: noise(70_000, 7), modified: new Date(2026, 11, 21, 7, 42, 10) },
  { name: '2026-12-21_lado.jpg', data: noise(1234, 9), modified: new Date(2026, 11, 21, 7, 43, 0) },
  { name: 'vazio.txt', data: new Uint8Array(0) },
  { name: 'pasta/ação é útil.txt', data: text('acentos no nome e no conteúdo: ção') },
];

test('crc32: vetores conhecidos e cálculo em partes', () => {
  assert.equal(crc32(text('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
  assert.equal(crc32(text('The quick brown fox jumps over the lazy dog')), 0x414fa339);
  const data = noise(5000, 3);
  assert.equal(crc32(data.subarray(2000), crc32(data.subarray(0, 2000))), crc32(data));
});

test('escreve e lê de volta: nomes, tamanhos, datas e conteúdo idênticos', async () => {
  const zip = await openZip(bytesSource(zipSync(FILES)));
  assert.deepEqual(
    zip.entries.map((entry) => entry.name),
    FILES.map((file) => file.name),
  );
  for (const [i, entry] of zip.entries.entries()) {
    assert.equal(entry.method, 0);
    assert.equal(entry.size, FILES[i].data.length);
    assert.equal(entry.compressedSize, FILES[i].data.length);
    assert.equal(entry.crc, crc32(FILES[i].data));
    assert.deepEqual(await zip.read(entry), FILES[i].data);
  }
  // Data de modificação (resolução de 2 s do formato).
  assert.deepEqual(zip.entries[1].modified, new Date(2026, 11, 21, 7, 42, 10));
  assert.equal(zip.entries[4].directory, false);
});

test('o escritor em partes produz o mesmo arquivo e informa o tamanho', () => {
  const writer = createZipWriter();
  const parts = [];
  const fixed = new Date(2026, 0, 2, 3, 4, 6);
  for (const file of FILES) parts.push(...writer.add(file.name, file.data, fixed));
  parts.push(writer.finish());
  const whole = concatBytes(parts);
  assert.equal(writer.size, whole.length);
  assert.equal(writer.count, FILES.length);
  assert.deepEqual(whole, zipSync(FILES.map((file) => ({ ...file, modified: fixed }))));
  assert.throws(() => writer.add('depois.txt', text('x')), ZipError);
  assert.throws(() => writer.finish(), ZipError);
});

test('zip vazio é válido', async () => {
  const bytes = zipSync([]);
  assert.equal(bytes.length, 22);
  assert.deepEqual((await openZip(bytesSource(bytes))).entries, []);
});

test('recusa nomes repetidos, vazios e conteúdo que não é binário', () => {
  const writer = createZipWriter();
  writer.add('a.txt', text('1'));
  assert.throws(() => writer.add('a.txt', text('2')), /repetido/);
  assert.throws(() => writer.add('', text('2')), /inválido/);
  assert.throws(() => writer.add('b.txt', 42), TypeError);
  assert.throws(() => writer.add('c.txt', null), TypeError);
});

test('lê de um Blob por fatias, sem carregar o arquivo inteiro', async () => {
  const bytes = zipSync(FILES);
  const blob = new Blob([bytes]);
  const reads = [];
  const base = blobSource(blob);
  const source = {
    size: base.size,
    read: (start, end) => {
      reads.push(end - start);
      return base.read(start, end);
    },
  };
  const zip = await openZip(source);
  assert.deepEqual(await zip.read(zip.entries[2]), FILES[2].data);
  // Fim do arquivo + diretório central, depois só o cabeçalho e os dados do item pedido.
  assert.deepEqual(reads.slice(2), [30, FILES[2].data.length]);
  assert.ok(reads.reduce((sum, n) => sum + n, 0) < bytes.length + 1000);
});

test('arquivos que não são zip, incompletos ou corrompidos dão ZipError', async () => {
  await assert.rejects(openZip(bytesSource(new Uint8Array(10))), ZipError);
  await assert.rejects(openZip(bytesSource(text('isto não é um zip, é só um texto comprido o bastante'))), ZipError);

  const good = zipSync(FILES);
  // Cortado no meio: o diretório central some.
  await assert.rejects(openZip(bytesSource(good.subarray(0, good.length - 40))), ZipError);

  // Um byte trocado no conteúdo: o CRC denuncia.
  const corrupt = good.slice();
  const second = (await openZip(bytesSource(good))).entries[1];
  corrupt[second.offset + 30 + second.name.length + 100] ^= 0xff;
  const zip = await openZip(bytesSource(corrupt));
  assert.deepEqual(await zip.read(zip.entries[0]), FILES[0].data);
  await assert.rejects(zip.read(zip.entries[1]), /corrompido/);
});

test('comentário no fim do zip não atrapalha a leitura', async () => {
  const bytes = zipSync(FILES.slice(0, 2));
  const comment = text('gerado para teste');
  const withComment = concatBytes([bytes, comment]);
  new DataView(withComment.buffer).setUint16(bytes.length - 2, comment.length, true);
  const zip = await openZip(bytesSource(withComment));
  assert.equal(zip.entries.length, 2);
  assert.deepEqual(await zip.read(zip.entries[1]), FILES[1].data);
});

test('unzip do sistema aceita o arquivo gerado (lista e teste de integridade)', { skip: !has('unzip') }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'diet-zip-'));
  try {
    const path = join(dir, 'fotos.zip');
    writeFileSync(path, zipSync(FILES));
    const listing = execFileSync('unzip', ['-l', path], { encoding: 'utf8' });
    for (const file of FILES.slice(0, 4)) assert.match(listing, new RegExp(`\\b${file.data.length}\\b.*${file.name}`));
    assert.match(listing, /5 files/);
    assert.match(listing, /2026-12-21 07:42\s+2026-12-21_frente\.jpg|12-21-2026 07:42\s+2026-12-21_frente\.jpg/);
    assert.match(execFileSync('unzip', ['-t', path], { encoding: 'utf8' }), /No errors detected/);

    execFileSync('unzip', ['-q', path, '-d', join(dir, 'out')]);
    assert.deepEqual(new Uint8Array(readFileSync(join(dir, 'out', '2026-12-21_frente.jpg'))), FILES[1].data);
    assert.equal(
      readFileSync(join(dir, 'out', 'pasta', 'ação é útil.txt'), 'utf8'),
      'acentos no nome e no conteúdo: ção',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lê zips feitos pelo zip do sistema, sem compressão e comprimidos', { skip: !has('zip') }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'diet-zip-'));
  try {
    const repeated = text('linha repetida para comprimir bem\n'.repeat(400));
    writeFileSync(join(dir, 'texto.txt'), repeated);
    writeFileSync(join(dir, '2026-12-20_lado.jpg'), FILES[1].data);
    for (const [flag, method] of [
      ['-0', 0],
      ['-9', 8],
    ]) {
      const path = join(dir, `sistema${flag}.zip`);
      execFileSync('zip', ['-q', flag, path, 'texto.txt', '2026-12-20_lado.jpg'], { cwd: dir });
      const zip = await openZip(bytesSource(new Uint8Array(readFileSync(path))));
      const byName = Object.fromEntries(zip.entries.map((entry) => [entry.name, entry]));
      assert.equal(byName['texto.txt'].method, method);
      assert.deepEqual(await zip.read(byName['texto.txt']), repeated);
      assert.deepEqual(await zip.read(byName['2026-12-20_lado.jpg']), FILES[1].data);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('recusa itens com senha e métodos de compressão desconhecidos', async () => {
  const bytes = zipSync([{ name: 'a.txt', data: text('abc') }]);
  const zip = await openZip(bytesSource(bytes));
  await assert.rejects(zip.read({ ...zip.entries[0], flags: 1 }), /senha/);
  await assert.rejects(zip.read({ ...zip.entries[0], method: 12 }), /compressão/);
});
