// Monta o arquivo PDF a partir das páginas (page.js), no próprio aparelho e sem biblioteca: texto de
// verdade (dá para selecionar, buscar e copiar), desenho vetorial e as fontes do app embutidas.
import { FONT_CHARS, FONT_GLYPHS, FONT_METRICS, FONT_WIDTHS } from './font-metrics.js';
import { PAGE_HEIGHT, PAGE_WIDTH } from './page.js';
import { glyphIndex } from './text.js';

const encoder = new TextEncoder();
const hex4 = (n) => n.toString(16).padStart(4, '0');
const num = (n) => String(Math.round(n * 100) / 100 || 0);

const color = (hex) =>
  [1, 3, 5].map((i) => String(Math.round((parseInt(hex.slice(i, i + 2), 16) / 255) * 1000) / 1000)).join(' ');

// Texto de fora das páginas (o título do documento), em UTF-16 com a marca de ordem.
const utf16 = (text) => `<feff${[...Array(text.length).keys()].map((i) => hex4(text.charCodeAt(i))).join('')}>`;

// "D:20261225183000Z"
const pdfDate = (date) => `(D:${date.toISOString().replace(/\D/g, '').slice(0, 14)}Z)`;

function drawPath({ d, fill, stroke, width = 1, dash, cap }) {
  const out = [];
  if (fill) out.push(`${color(fill)} rg`);
  if (stroke) {
    out.push(`${color(stroke)} RG ${num(width)} w ${cap === 'round' ? '1 J 1 j' : '0 J 0 j'}`);
    out.push(`[${(dash ?? []).map(num).join(' ')}] 0 d`);
  }
  const operator = { M: 'm', L: 'l', C: 'c' };
  for (const [name, ...args] of d) out.push(name === 'Z' ? 'h' : `${args.map(num).join(' ')} ${operator[name]}`);
  out.push(fill && stroke ? 'B' : fill ? 'f' : 'S');
  return out.join('\n');
}

function drawText({ text, x, y, size, weight, fill, spacing = 0 }) {
  const glyphs = [...text].map((char) => hex4(FONT_GLYPHS[glyphIndex(char)])).join('');
  return `${color(fill)} rg BT /F${weight} ${num(size)} Tf ${num(spacing)} Tc 1 0 0 -1 ${num(x)} ${num(y)} Tm <${glyphs}> Tj ET`;
}

// A página é desenhada de cima para baixo; o PDF conta de baixo para cima.
const pageContent = (page) =>
  [`1 0 0 -1 0 ${PAGE_HEIGHT} cm`, ...page.ops.map((op) => (op.type === 'text' ? drawText(op) : drawPath(op)))].join(
    '\n',
  );

// De glifo para letra: é o que deixa o texto ser copiado e buscado.
function toUnicode() {
  const lines = [...FONT_CHARS].map((char, i) => `<${hex4(FONT_GLYPHS[i])}> <${hex4(char.charCodeAt(0))}>`);
  const blocks = [];
  for (let i = 0; i < lines.length; i += 100) {
    const block = lines.slice(i, i + 100);
    blocks.push(`${block.length} beginbfchar\n${block.join('\n')}\nendbfchar`);
  }
  return [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange\n<0000> <ffff>\nendcodespacerange',
    ...blocks,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end end',
  ].join('\n');
}

// O deflate do próprio navegador; onde não existir (WebViews antigas), o arquivo sai sem compressão.
async function deflate(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// `pages`: [{ ops }]; `fonts`: { 500, 700, 800 } com os bytes de cada TrueType; `title`: o título do
// documento. Devolve os bytes do arquivo.
export async function writePdf({ pages, fonts, title, createdAt = new Date(), compress = deflate }) {
  const objects = []; // o objeto n fica em objects[n - 1]
  const add = (body) => objects.push(body);
  const reserve = () => objects.push(null);
  const stream = async (content, extra = '') => {
    const raw = typeof content === 'string' ? encoder.encode(content) : content;
    const packed = await compress(raw);
    const data = packed ?? raw;
    return add({
      head: `<< /Length ${data.length}${packed ? ' /Filter /FlateDecode' : ''}${extra} >>`,
      data,
    });
  };

  const catalog = reserve();
  const tree = reserve();
  const unicode = await stream(toUnicode());
  const fontRefs = [];
  const used = new Set(pages.flatMap((page) => page.ops.filter((op) => op.type === 'text').map((op) => op.weight)));
  for (const weight of [...used].sort()) {
    const bytes = new Uint8Array(fonts[weight]);
    const metrics = FONT_METRICS[weight];
    const name = `/AUREO${String.fromCharCode(65 + fontRefs.length)}+PlusJakartaSans-${weight}`;
    const file = await stream(bytes, ` /Length1 ${bytes.length}`);
    const descriptor = add(
      `<< /Type /FontDescriptor /FontName ${name} /Flags 32 /FontBBox [${metrics.box.join(' ')}] /ItalicAngle 0 ` +
        `/Ascent ${metrics.ascent} /Descent ${metrics.descent} /CapHeight ${metrics.capHeight} ` +
        `/StemV ${weight > 600 ? 140 : 90} /FontFile2 ${file} 0 R >>`,
    );
    const widths = FONT_GLYPHS.map((glyph, i) => [glyph, FONT_WIDTHS[weight][i]])
      .sort((a, b) => a[0] - b[0])
      .map(([glyph, width]) => `${glyph} [${width}]`)
      .join(' ');
    const descendant = add(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont ${name} /CIDToGIDMap /Identity /DW 600 /W [${widths}] ` +
        `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R >>`,
    );
    const font = add(
      `<< /Type /Font /Subtype /Type0 /BaseFont ${name} /Encoding /Identity-H ` +
        `/DescendantFonts [${descendant} 0 R] /ToUnicode ${unicode} 0 R >>`,
    );
    fontRefs.push(`/F${weight} ${font} 0 R`);
  }
  const resources = add(`<< /Font << ${fontRefs.join(' ')} >> >>`);
  const kids = [];
  for (const page of pages) {
    const content = await stream(pageContent(page));
    kids.push(
      add(
        `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
          `/Resources ${resources} 0 R /Contents ${content} 0 R >>`,
      ),
    );
  }
  const info = add(
    `<< /Title ${utf16(title)} /Creator ${utf16('Áureo')} /Producer ${utf16('Áureo')} /CreationDate ${pdfDate(createdAt)} >>`,
  );
  objects[tree - 1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((n) => `${n} 0 R`).join(' ')}] >>`;
  objects[catalog - 1] =
    `<< /Type /Catalog /Pages ${tree} 0 R /Lang (pt-BR) /ViewerPreferences << /DisplayDocTitle true >> >>`;

  const parts = [];
  const offsets = [];
  let size = 0;
  const push = (part) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    parts.push(bytes);
    size += bytes.length;
  };
  push('%PDF-1.7\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // diz a quem transfere que o arquivo é binário
  objects.forEach((object, i) => {
    offsets.push(size);
    push(`${i + 1} 0 obj\n`);
    if (typeof object === 'string') push(object);
    else {
      push(`${object.head}\nstream\n`);
      push(object.data);
      push('\nendstream');
    }
    push('\nendobj\n');
  });
  const start = size;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  push(offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join(''));
  push(`trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\n`);
  push(`startxref\n${start}\n%%EOF\n`);

  const file = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    file.set(part, at);
    at += part.length;
  }
  return file;
}
