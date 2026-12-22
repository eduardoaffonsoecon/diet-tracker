// Gera os ícones do site (public/) e os ícones e a splash do app Android a partir de assets/icon.svg.
// Uso: node scripts/generate-icons.js (os arquivos gerados ficam versionados).
//
// - Site: favicon.svg, ícones do app instalado (192, 512 e o "maskable", com a marca dentro do círculo
//   seguro) e o do iOS, que arredonda os cantos sozinho.
// - Ícone adaptativo (Android 8+): fundo preto (cor em values/ic_launcher_background.xml), a marca
//   no primeiro plano e uma versão monocromática para os ícones temáticos do Android 13+.
// - Ícones legados (quadrado arredondado e redondo), para launchers que não usam o adaptativo.
// - Splash: ícone central da splash do Android 12+ (splash_icon) e as imagens de tela cheia das versões
//   anteriores (splash.png), com fundo preto e a marca no centro.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RES = path.join(ROOT, 'android/app/src/main/res');
const PUBLIC = path.join(ROOT, 'public');
const BACKGROUND = '#0a0a0a';

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
// Tamanhos (em px, retrato) das splash.png do modelo do Capacitor.
const SPLASH_PORTRAIT = {
  mdpi: [320, 480],
  hdpi: [480, 800],
  xhdpi: [720, 1280],
  xxhdpi: [960, 1600],
  xxxhdpi: [1280, 1920],
};

// Escala da marca nos ícones adaptativos e na splash do Android 12+: mantém a marca dentro do círculo
// seguro (66 de 108 dp no ícone; 192 de 288 dp na splash), que é o que sobra depois da máscara.
const ADAPTIVE_SCALE = 0.68;

// Sem os comentários, que também citam os ids procurados abaixo.
const source = (await readFile(path.join(ROOT, 'assets/icon.svg'), 'utf8')).replace(/<!--[\s\S]*?-->/g, '');
const defs = source.match(/<defs>[\s\S]*?<\/defs>/)?.[0];
const mark = source.match(/<g id="mark"[^>]*>[\s\S]*?<\/g>/)?.[0];
if (!defs || !mark) throw new Error('assets/icon.svg precisa de <defs> e de <g id="mark">');

// SVG com a marca centralizada e escalada, sobre um fundo opcional.
function markSvg({ scale = 1, background = '', monochrome = false } = {}) {
  const body = monochrome ? mark.replaceAll(/stroke="(?:url\(#gold\)|#[0-9a-f]+)"/g, 'stroke="#ffffff"') : mark;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
    ${defs}
    ${background}
    <g transform="translate(512 512) scale(${scale}) translate(-512 -512)">${body}</g>
  </svg>`;
}

async function writePng(svg, size, file) {
  await mkdir(path.dirname(file), { recursive: true });
  // A densidade faz o SVG (1024 px a 72 dpi) ser rasterizado já no tamanho final, sem reamostragem.
  await sharp(Buffer.from(svg), { density: (72 * size) / 1024 })
    .resize(size, size)
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toFile(file);
}

async function writeSplash(width, height, file) {
  const markSize = Math.round(Math.min(width, height) * 0.75);
  const markPng = await sharp(Buffer.from(markSvg({ scale: ADAPTIVE_SCALE })), { density: (72 * markSize) / 1024 })
    .resize(markSize, markSize)
    .png()
    .toBuffer();
  await mkdir(path.dirname(file), { recursive: true });
  await sharp({ create: { width, height, channels: 3, background: BACKGROUND } })
    .composite([{ input: markPng, gravity: 'centre' }])
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toFile(file);
}

const roundBackground = `<circle cx="512" cy="512" r="512" fill="${BACKGROUND}" />`;
const written = [];

for (const [density, factor] of Object.entries(DENSITIES)) {
  const mipmap = path.join(RES, `mipmap-${density}`);
  const adaptive = Math.round(108 * factor);
  const legacy = Math.round(48 * factor);
  const splashIcon = Math.round(288 * factor);

  const jobs = [
    [markSvg({ scale: ADAPTIVE_SCALE }), adaptive, path.join(mipmap, 'ic_launcher_foreground.png')],
    [markSvg({ scale: ADAPTIVE_SCALE, monochrome: true }), adaptive, path.join(mipmap, 'ic_launcher_monochrome.png')],
    [source, legacy, path.join(mipmap, 'ic_launcher.png')],
    [markSvg({ scale: 0.9, background: roundBackground }), legacy, path.join(mipmap, 'ic_launcher_round.png')],
    [markSvg({ scale: ADAPTIVE_SCALE }), splashIcon, path.join(RES, `drawable-${density}`, 'splash_icon.png')],
  ];
  for (const [svg, size, file] of jobs) {
    await writePng(svg, size, file);
    written.push(file);
  }

  const [width, height] = SPLASH_PORTRAIT[density];
  for (const [dir, w, h] of [
    [`drawable-port-${density}`, width, height],
    [`drawable-land-${density}`, height, width],
  ]) {
    const file = path.join(RES, dir, 'splash.png');
    await writeSplash(w, h, file);
    written.push(file);
  }
}

const fallbackSplash = path.join(RES, 'drawable', 'splash.png');
await writeSplash(480, 320, fallbackSplash);
written.push(fallbackSplash);

// Site. O favicon é o próprio desenho, sem comentários nem espaços entre as marcações.
await writeFile(path.join(PUBLIC, 'favicon.svg'), `${source.replace(/>\s+</g, '><').trim()}\n`);
const square = `<rect width="1024" height="1024" fill="${BACKGROUND}" />`;
for (const [svg, size, name] of [
  [source, 192, 'icon-192.png'],
  [source, 512, 'icon-512.png'],
  [markSvg({ scale: 0.86, background: square }), 512, 'icon-maskable-512.png'],
  [markSvg({ background: square }), 180, 'apple-touch-icon.png'],
]) {
  await writePng(svg, size, path.join(PUBLIC, name));
}

console.log(`${written.length} arquivos em ${path.relative(ROOT, RES)} e 5 em ${path.relative(ROOT, PUBLIC)}`);
