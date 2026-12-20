// Gera os ícones e a splash do app Android a partir de assets/icon.svg.
// Uso: node scripts/generate-android-assets.js (os PNGs gerados ficam versionados em android/).
//
// - Ícone adaptativo (Android 8+): fundo preto (cor em values/ic_launcher_background.xml), folha dourada
//   no primeiro plano e uma versão monocromática para os ícones temáticos do Android 13+.
// - Ícones legados (quadrado arredondado e redondo), para launchers que não usam o adaptativo.
// - Splash: ícone central da splash do Android 12+ (splash_icon) e as imagens de tela cheia das versões
//   anteriores (splash.png), com fundo preto e a folha no centro.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RES = path.join(ROOT, 'android/app/src/main/res');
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

// Escala da folha nos ícones adaptativos e na splash do Android 12+: mantém a folha dentro do círculo
// seguro (66 de 108 dp no ícone; 192 de 288 dp na splash), que é o que sobra depois da máscara.
const ADAPTIVE_LEAF_SCALE = 0.68;

// Sem os comentários, que também citam os ids procurados abaixo.
const source = (await readFile(path.join(ROOT, 'assets/icon.svg'), 'utf8')).replace(/<!--[\s\S]*?-->/g, '');
const defs = source.match(/<defs>[\s\S]*?<\/defs>/)?.[0];
const leaf = source.match(/<g id="leaf">[\s\S]*?<\/g>/)?.[0];
if (!defs || !leaf) throw new Error('assets/icon.svg precisa de <defs> e de <g id="leaf">');

// SVG com a folha centralizada e escalada, sobre um fundo opcional.
function leafSvg({ scale = 1, background = '', monochrome = false } = {}) {
  const body = monochrome ? leaf.replaceAll('url(#gold)', '#ffffff') : leaf;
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
  const leafSize = Math.round(Math.min(width, height) * 0.75);
  const leafPng = await sharp(Buffer.from(leafSvg({ scale: ADAPTIVE_LEAF_SCALE })), { density: (72 * leafSize) / 1024 })
    .resize(leafSize, leafSize)
    .png()
    .toBuffer();
  await mkdir(path.dirname(file), { recursive: true });
  await sharp({ create: { width, height, channels: 3, background: BACKGROUND } })
    .composite([{ input: leafPng, gravity: 'centre' }])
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
    [leafSvg({ scale: ADAPTIVE_LEAF_SCALE }), adaptive, path.join(mipmap, 'ic_launcher_foreground.png')],
    [
      leafSvg({ scale: ADAPTIVE_LEAF_SCALE, monochrome: true }),
      adaptive,
      path.join(mipmap, 'ic_launcher_monochrome.png'),
    ],
    [source, legacy, path.join(mipmap, 'ic_launcher.png')],
    [leafSvg({ scale: 0.9, background: roundBackground }), legacy, path.join(mipmap, 'ic_launcher_round.png')],
    [leafSvg({ scale: ADAPTIVE_LEAF_SCALE }), splashIcon, path.join(RES, `drawable-${density}`, 'splash_icon.png')],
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

console.log(`${written.length} arquivos gerados em ${path.relative(ROOT, RES)}`);
