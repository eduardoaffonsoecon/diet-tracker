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

// ---- Arquivos montados para dar trabalho ----

// Monta um zip à mão, item por item, para declarar o que um arquivo honesto não declararia.
// entries: [{ name, data (bytes gravados), method?, size? (declarado), crc?, offset? (no diretório) }].
function rawZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = text(entry.name);
    const method = entry.method ?? 0;
    const size = entry.size ?? entry.data.length;
    const crc = entry.crc ?? crc32(entry.data);
    const local = new Uint8Array(30 + name.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(8, method, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, entry.data.length, true);
    view.setUint32(22, size, true);
    view.setUint16(26, name.length, true);
    local.set(name, 30);
    const header = new Uint8Array(46 + name.length);
    const cv = new DataView(header.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, entry.data.length, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, entry.offset ?? offset, true);
    header.set(name, 46);
    central.push(header);
    if (entry.offset === undefined) {
      parts.push(local, entry.data);
      offset += local.length + entry.data.length;
    }
  }
  const centralBytes = concatBytes(central);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralBytes.length, true);
  ev.setUint32(16, offset, true);
  return concatBytes([...parts, centralBytes, end]);
}

test('o zip montado à mão pelo teste é lido como um zip comum (controle)', async () => {
  const { deflateRawSync } = await import('node:zlib');
  const plain = noise(3000, 4);
  const repeated = new Uint8Array(50_000).fill(65);
  const zip = await openZip(
    bytesSource(
      rawZip([
        { name: 'a.bin', data: plain },
        { name: 'b.txt', data: deflateRawSync(repeated), method: 8, size: repeated.length, crc: crc32(repeated) },
      ]),
    ),
  );
  assert.deepEqual(await zip.read(zip.entries[0]), plain);
  assert.deepEqual(await zip.read(zip.entries[1]), repeated);
});

test('limite de itens: um zip com itens demais é recusado antes de ler o diretório', async () => {
  const bytes = zipSync(Array.from({ length: 30 }, (_, i) => ({ name: `item-${i}.txt`, data: text('x') })));
  const reads = [];
  const source = {
    size: bytes.length,
    read: async (start, end) => (reads.push(end - start), bytes.subarray(start, end)),
  };
  await assert.rejects(openZip(source, { maxEntries: 29 }), /itens demais/);
  assert.equal(reads.length, 1); // só o fim do arquivo
  assert.equal((await openZip(bytesSource(bytes), { maxEntries: 30 })).entries.length, 30);
});

test('limite por item: o tamanho declarado é conferido antes de ler o conteúdo', async () => {
  const bytes = zipSync([
    { name: 'pequeno.txt', data: text('abc') },
    { name: 'grande.bin', data: noise(5000, 2) },
  ]);
  const reads = [];
  const source = {
    size: bytes.length,
    read: async (start, end) => (reads.push(end - start), bytes.subarray(start, end)),
  };
  const zip = await openZip(source);
  const before = reads.length;
  await assert.rejects(zip.read(zip.entries[1], { maxBytes: 4999 }), /grande demais/);
  assert.equal(reads.length, before);
  assert.equal((await zip.read(zip.entries[1], { maxBytes: 5000 })).length, 5000);
  assert.deepEqual(await zip.read(zip.entries[0], { maxBytes: 3 }), text('abc'));
});

test('conteúdo comprimido maior do que o declarado: a leitura para no tamanho declarado', async () => {
  const { deflateRawSync } = await import('node:zlib');
  // 20 MB de zeros cabem em ~20 KB comprimidos; o item declara só 30 KB.
  const huge = new Uint8Array(20 * 1024 * 1024);
  const packed = deflateRawSync(huge);
  assert.ok(packed.length < 30_000);
  const zip = await openZip(
    bytesSource(rawZip([{ name: 'bomba.jpg', data: packed, method: 8, size: 30_000, crc: crc32(huge) }])),
  );
  const before = process.memoryUsage().arrayBuffers;
  await assert.rejects(zip.read(zip.entries[0]), ZipError);
  assert.ok(process.memoryUsage().arrayBuffers - before < 8 * 1024 * 1024, 'descomprimiu além do declarado');

  // Um item que declara muito mais do que os bytes comprimidos comportam, ou um "stored" com
  // tamanhos diferentes, nem chega a ser lido.
  const liar = await openZip(bytesSource(rawZip([{ name: 'a.jpg', data: text('abc'), size: 1_000_000 }])));
  await assert.rejects(liar.read(liar.entries[0]), /corrompido/);
  const fat = await openZip(
    bytesSource(rawZip([{ name: 'a.jpg', data: noise(5000, 3), method: 8, size: 10, crc: 0 }])),
  );
  await assert.rejects(fat.read(fat.entries[0]), /corrompido/);
});

test('itens que se sobrepõem ou passam do diretório central são recusados', async () => {
  const data = noise(2000, 5);
  // Dois nomes para o mesmo trecho do arquivo: um zip pequeno que finge ter o dobro do conteúdo.
  const overlapping = rawZip([
    { name: 'a.jpg', data },
    { name: 'b.jpg', data, offset: 0 },
  ]);
  await assert.rejects(openZip(bytesSource(overlapping)), /corrompido/);
  // Um item que diz começar depois do fim dos dados.
  const beyond = rawZip([
    { name: 'a.jpg', data },
    { name: 'b.jpg', data, offset: 2035 }, // logo depois de a.jpg, onde começa o diretório
  ]);
  await assert.rejects(openZip(bytesSource(beyond)), /corrompido/);
  // Diretório central cortado no meio de um item.
  const good = zipSync([{ name: 'a.txt', data: text('abc') }]);
  const short = good.slice();
  new DataView(short.buffer).setUint16(good.length - 22 + 10, 2, true);
  new DataView(short.buffer).setUint16(good.length - 22 + 8, 2, true);
  await assert.rejects(openZip(bytesSource(short)), ZipError);
});
