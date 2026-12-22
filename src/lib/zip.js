// ZIP mínimo para os backups (o das fotos e o completo): escreve sem compressão (método 0,
// "stored"), porque JPEG já é comprimido, e lê arquivos "stored" ou "deflate" (um zip refeito no
// computador costuma vir comprimido). Sem ZIP64, sem criptografia e sem arquivos divididos: cabe
// até 4 GB e 65.535 itens.
//
// O escritor entrega o arquivo em partes, na ordem em que devem ser gravadas: dá para montar um
// Blob no navegador ou gravar aos poucos no app Android, sem manter o zip inteiro na memória.
// O leitor usa acesso aleatório (lê o diretório central no fim e depois cada item), então também
// não precisa carregar o arquivo inteiro.
//
// O arquivo lido vem de fora e pode estar quebrado ou ter sido montado para dar trabalho. Por isso
// o leitor limita a quantidade de itens (maxEntries), recusa itens que se sobrepõem ou que passam
// do diretório central, limita o tamanho de cada item lido (maxBytes) e para de descomprimir
// quando o conteúdo passa do tamanho declarado. Todo item lido tem o tamanho e o CRC conferidos.

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const LOCAL_HEADER_BYTES = 30;
const CENTRAL_HEADER_BYTES = 46;
const END_BYTES = 22;
const MAX_COMMENT_BYTES = 0xffff;
const UTF8_FLAG = 0x0800;
const ENCRYPTED_FLAG = 0x0001;
const MAX_U16 = 0xffff;
const MAX_U32 = 0xffffffff;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// CRC-32 (IEEE 802.3, o do ZIP e do PNG), com tabela de 256 entradas.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes, previous = 0) {
  let crc = ~previous >>> 0;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
}

export class ZipError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ZipError';
  }
}

const toBytes = (data) => {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (typeof data === 'string') return encoder.encode(data);
  throw new TypeError('zip: o conteúdo precisa ser bytes ou texto');
};

// Data e hora no formato do MS-DOS (hora local, resolução de 2 s, a partir de 1980).
function dosDateTime(date) {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

const fromDos = (date, time) =>
  new Date(
    ((date >> 9) & 0x7f) + 1980,
    ((date >> 5) & 0x0f) - 1,
    date & 0x1f,
    (time >> 11) & 0x1f,
    (time >> 5) & 0x3f,
    (time & 0x1f) * 2,
  );

// Escritor em partes. add() devolve [cabeçalho, dados] e finish(), o diretório central; gravadas
// nessa ordem, as partes formam o arquivo .zip.
export function createZipWriter() {
  const entries = [];
  const names = new Set();
  let offset = 0;
  let finished = false;

  return {
    get size() {
      return offset;
    },
    get count() {
      return entries.length;
    },
    add(name, data, modified = new Date()) {
      if (finished) throw new ZipError('O zip já foi finalizado.');
      const bytes = toBytes(data);
      const nameBytes = encoder.encode(name);
      if (!nameBytes.length || nameBytes.length > MAX_U16) throw new ZipError(`Nome de arquivo inválido: ${name}`);
      if (names.has(name)) throw new ZipError(`Arquivo repetido no zip: ${name}`);
      if (entries.length >= MAX_U16 || bytes.length > MAX_U32 || offset + bytes.length > MAX_U32 - 0x10000) {
        throw new ZipError('Fotos demais para um único arquivo .zip.');
      }
      names.add(name);
      const crc = crc32(bytes);
      const stamp = dosDateTime(modified);
      const header = new Uint8Array(LOCAL_HEADER_BYTES + nameBytes.length);
      const view = new DataView(header.buffer);
      view.setUint32(0, SIG_LOCAL, true);
      view.setUint16(4, 20, true); // versão necessária: 2.0
      view.setUint16(6, UTF8_FLAG, true);
      view.setUint16(8, 0, true); // método 0: sem compressão
      view.setUint16(10, stamp.time, true);
      view.setUint16(12, stamp.date, true);
      view.setUint32(14, crc, true);
      view.setUint32(18, bytes.length, true);
      view.setUint32(22, bytes.length, true);
      view.setUint16(26, nameBytes.length, true);
      view.setUint16(28, 0, true);
      header.set(nameBytes, LOCAL_HEADER_BYTES);
      entries.push({ name, nameBytes, crc, size: bytes.length, offset, stamp });
      offset += header.length + bytes.length;
      return [header, bytes];
    },
    finish() {
      if (finished) throw new ZipError('O zip já foi finalizado.');
      finished = true;
      const centralSize = entries.reduce((sum, entry) => sum + CENTRAL_HEADER_BYTES + entry.nameBytes.length, 0);
      const out = new Uint8Array(centralSize + END_BYTES);
      const view = new DataView(out.buffer);
      let at = 0;
      for (const entry of entries) {
        view.setUint32(at, SIG_CENTRAL, true);
        view.setUint16(at + 4, 20, true); // feito por: 2.0 (FAT)
        view.setUint16(at + 6, 20, true);
        view.setUint16(at + 8, UTF8_FLAG, true);
        view.setUint16(at + 10, 0, true);
        view.setUint16(at + 12, entry.stamp.time, true);
        view.setUint16(at + 14, entry.stamp.date, true);
        view.setUint32(at + 16, entry.crc, true);
        view.setUint32(at + 20, entry.size, true);
        view.setUint32(at + 24, entry.size, true);
        view.setUint16(at + 28, entry.nameBytes.length, true);
        // extra, comentário, disco, atributos internos e externos: zero.
        view.setUint32(at + 42, entry.offset, true);
        out.set(entry.nameBytes, at + CENTRAL_HEADER_BYTES);
        at += CENTRAL_HEADER_BYTES + entry.nameBytes.length;
      }
      view.setUint32(at, SIG_END, true);
      view.setUint16(at + 8, entries.length, true);
      view.setUint16(at + 10, entries.length, true);
      view.setUint32(at + 12, centralSize, true);
      view.setUint32(at + 16, offset, true);
      offset += out.length;
      return out;
    },
  };
}

export function concatBytes(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

// Zip inteiro de uma vez (arquivos pequenos e testes). files: [{ name, data, modified? }].
export function zipSync(files) {
  const writer = createZipWriter();
  const parts = files.flatMap((file) => writer.add(file.name, file.data, file.modified));
  parts.push(writer.finish());
  return concatBytes(parts);
}

// Fontes de leitura: { size, read(início, fim) → Promise<Uint8Array> }.
export const bytesSource = (bytes) => ({
  size: bytes.length,
  read: async (start, end) => bytes.subarray(start, end),
});

export const blobSource = (blob) => ({
  size: blob.size,
  read: async (start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer()),
});

const CORRUPT = 'O arquivo .zip está corrompido.';

// Quanto um item comprimido pode ocupar a mais do que o conteúdo: o deflate, no pior caso, só
// acrescenta alguns bytes por bloco.
const maxCompressedSize = (size) => size + Math.ceil(size / 256) + 1024;

// Descomprime até `size` bytes (o tamanho declarado do item). Se o conteúdo for maior do que o
// declarado, para ali: um item pequeno não consegue encher a memória do aparelho.
async function inflateRaw(bytes, size) {
  if (typeof DecompressionStream !== 'function') {
    throw new ZipError('Este aparelho não abre zip comprimido. Exporte o arquivo de novo pelo app.');
  }
  let out;
  let filled = 0;
  try {
    out = new Uint8Array(size);
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (filled + value.length > size) {
        await reader.cancel().catch(() => {});
        throw new ZipError(CORRUPT);
      }
      out.set(value, filled);
      filled += value.length;
    }
  } catch {
    throw new ZipError(CORRUPT);
  }
  return filled === size ? out : out.subarray(0, filled);
}

// Abre um zip: devolve os itens do diretório central e read(item, { maxBytes }), que lê um item,
// descomprime se preciso e confere o tamanho e o CRC do conteúdo. Lança ZipError quando o arquivo
// não é um zip legível, tem mais de `maxEntries` itens ou tem itens que se sobrepõem.
export async function openZip(source, { maxEntries = MAX_U16 } = {}) {
  if (source.size < END_BYTES) throw new ZipError('O arquivo não é um .zip válido.');
  const tailStart = Math.max(0, source.size - END_BYTES - MAX_COMMENT_BYTES);
  const tail = await source.read(tailStart, source.size);
  const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let end = -1;
  for (let i = tail.length - END_BYTES; i >= 0; i--) {
    if (tailView.getUint32(i, true) === SIG_END && i + END_BYTES + tailView.getUint16(i + 20, true) <= tail.length) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ZipError('O arquivo não é um .zip válido.');
  const count = tailView.getUint16(end + 10, true);
  const centralSize = tailView.getUint32(end + 12, true);
  const centralOffset = tailView.getUint32(end + 16, true);
  if (tailView.getUint16(end + 4, true) !== 0 || tailView.getUint16(end + 8, true) !== count) {
    throw new ZipError('Zip dividido em vários arquivos não é aceito.');
  }
  if (count === MAX_U16 || centralSize === MAX_U32 || centralOffset === MAX_U32) {
    throw new ZipError('Este .zip é grande demais (formato ZIP64).');
  }
  if (centralOffset + centralSize > source.size) throw new ZipError('O arquivo .zip está incompleto.');
  if (count > maxEntries) throw new ZipError('O arquivo .zip tem itens demais.');

  const central = await source.read(centralOffset, centralOffset + centralSize);
  const view = new DataView(central.buffer, central.byteOffset, central.byteLength);
  const entries = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (at + CENTRAL_HEADER_BYTES > central.length || view.getUint32(at, true) !== SIG_CENTRAL) {
      throw new ZipError(CORRUPT);
    }
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const name = decoder.decode(central.subarray(at + CENTRAL_HEADER_BYTES, at + CENTRAL_HEADER_BYTES + nameLength));
    entries.push({
      name,
      directory: name.endsWith('/'),
      flags: view.getUint16(at + 8, true),
      method: view.getUint16(at + 10, true),
      modified: fromDos(view.getUint16(at + 14, true), view.getUint16(at + 12, true)),
      crc: view.getUint32(at + 16, true),
      compressedSize: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      offset: view.getUint32(at + 42, true),
      nameLength,
    });
    at += CENTRAL_HEADER_BYTES + nameLength + extraLength + commentLength;
    if (at > central.length) throw new ZipError(CORRUPT);
  }

  // Cada item ocupa o seu trecho do arquivo, antes do diretório central. Itens sobrepostos são o
  // truque de um zip pequeno que finge ter muito conteúdo: recusados.
  let floor = 0;
  for (const entry of [...entries].sort((a, b) => a.offset - b.offset)) {
    if (entry.offset < floor) throw new ZipError(CORRUPT);
    floor = entry.offset + LOCAL_HEADER_BYTES + entry.nameLength + entry.compressedSize;
  }
  if (floor > centralOffset) throw new ZipError(CORRUPT);

  // maxBytes: o maior conteúdo aceito para este item. O tamanho declarado é conferido antes de
  // qualquer leitura, então um item enorme é recusado sem ocupar memória.
  async function read(entry, { maxBytes = MAX_U32 } = {}) {
    if (entry.flags & ENCRYPTED_FLAG) throw new ZipError(`"${entry.name}" está protegido por senha.`);
    if (entry.method !== 0 && entry.method !== 8) throw new ZipError(`"${entry.name}" usa uma compressão não aceita.`);
    if (entry.size > maxBytes) throw new ZipError(`"${entry.name}" é grande demais.`);
    const sizeFits =
      entry.method === 0 ? entry.compressedSize === entry.size : entry.compressedSize <= maxCompressedSize(entry.size);
    if (!sizeFits) throw new ZipError(`"${entry.name}" está corrompido dentro do .zip.`);
    if (entry.offset + LOCAL_HEADER_BYTES > source.size) throw new ZipError('O arquivo .zip está incompleto.');
    const header = await source.read(entry.offset, entry.offset + LOCAL_HEADER_BYTES);
    const local = new DataView(header.buffer, header.byteOffset, header.byteLength);
    if (local.getUint32(0, true) !== SIG_LOCAL) throw new ZipError(CORRUPT);
    const start = entry.offset + LOCAL_HEADER_BYTES + local.getUint16(26, true) + local.getUint16(28, true);
    if (start + entry.compressedSize > source.size) throw new ZipError('O arquivo .zip está incompleto.');
    const raw = await source.read(start, start + entry.compressedSize);
    const data = entry.method === 0 ? raw : await inflateRaw(raw, entry.size);
    if (data.length !== entry.size || crc32(data) !== entry.crc) {
      throw new ZipError(`"${entry.name}" está corrompido dentro do .zip.`);
    }
    return data;
  }

  return { entries, read };
}
