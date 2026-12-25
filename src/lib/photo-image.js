// Preparo das fotos de progresso no navegador (canvas): reduz, comprime em JPEG e gera a
// miniatura. Tudo acontece no aparelho; nada daqui vai para a rede.
//
//   photoFromVideo(video, { mirror })  quadro atual da câmera, recortado em 3:4 como na prévia
//   photoFromFile(file)                foto da câmera do celular ou da galeria (respeita o EXIF)
//   photoFromBytes(bytes)              foto de um backup: mantém o JPEG original quando já está
//                                      no tamanho do app, só gerando a miniatura
//
// Todas devolvem { full: Blob, thumb: Blob, width, height }. `maxSide` e `quality` (opcionais)
// trocam o tamanho e a compressão da imagem inteira: o diário de refeições (lib/meals-image.js)
// guarda fotos menores com o mesmo preparo.
import { coverCrop, fitWithin, jpegSize, PHOTO_MIME } from './photos.js';

export const FULL_MAX_SIDE = 1600;
export const THUMB_MAX_SIDE = 320;
export const FULL_QUALITY = 0.82;
export const THUMB_QUALITY = 0.72;
// Proporção do quadro da câmera do app (largura ÷ altura): retrato 3:4, a do sensor do celular.
export const CAPTURE_ASPECT = 3 / 4;

export class PhotoImageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PhotoImageError';
  }
}

function canvasOf(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

const toJpeg = (canvas, quality) =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new PhotoImageError('Não foi possível gerar a imagem.'))),
      PHOTO_MIME,
      quality,
    );
  });

// Desenha o recorte da origem num canvas do tamanho pedido (espelhado, se for o caso).
function draw(source, crop, size, mirror = false) {
  const canvas = canvasOf(size.width, size.height);
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  if (mirror) {
    context.translate(size.width, 0);
    context.scale(-1, 1);
  }
  context.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, size.width, size.height);
  return canvas;
}

function thumbOf(canvas) {
  const size = fitWithin(canvas.width, canvas.height, THUMB_MAX_SIDE);
  return toJpeg(draw(canvas, { x: 0, y: 0, width: canvas.width, height: canvas.height }, size), THUMB_QUALITY);
}

async function encode(
  source,
  sourceWidth,
  sourceHeight,
  { crop, mirror = false, maxSide = FULL_MAX_SIDE, quality = FULL_QUALITY } = {},
) {
  const area = crop ?? { x: 0, y: 0, width: sourceWidth, height: sourceHeight };
  const size = fitWithin(area.width, area.height, maxSide);
  const canvas = draw(source, area, size, mirror);
  const [full, thumb] = await Promise.all([toJpeg(canvas, quality), thumbOf(canvas)]);
  return { full, thumb, width: size.width, height: size.height };
}

// Decodifica já na orientação certa (EXIF): createImageBitmap com imageOrientation 'from-image'
// onde existir; senão, um <img>, que os navegadores atuais também giram pelo EXIF.
async function decode(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch {
      // Opção não aceita ou formato que só o <img> abre: tenta do outro jeito.
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return image;
  } catch {
    throw new PhotoImageError('Não foi possível abrir esta imagem.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

const sizeOf = (image) => ({
  width: image.naturalWidth ?? image.videoWidth ?? image.width,
  height: image.naturalHeight ?? image.videoHeight ?? image.height,
});

// Quadro atual do vídeo, recortado no centro em 3:4 (o mesmo recorte da prévia, que usa
// object-fit: cover) e espelhado quando a prévia está espelhada: a foto sai como foi vista.
export async function photoFromVideo(video, { mirror = false, aspect = CAPTURE_ASPECT, maxSide, quality } = {}) {
  const { videoWidth: width, videoHeight: height } = video;
  if (!width || !height) throw new PhotoImageError('A câmera ainda não está pronta.');
  return encode(video, width, height, { crop: coverCrop(width, height, aspect), mirror, maxSide, quality });
}

// Foto escolhida pela pessoa: mantém a proporção original (não corta nada do corpo).
export async function photoFromFile(file, { maxSide, quality } = {}) {
  if (!file || (file.type && !file.type.startsWith('image/'))) {
    throw new PhotoImageError('Escolha um arquivo de imagem.');
  }
  const image = await decode(file);
  try {
    const { width, height } = sizeOf(image);
    if (!width || !height) throw new PhotoImageError('Não foi possível abrir esta imagem.');
    return await encode(image, width, height, { maxSide, quality });
  } finally {
    image.close?.();
  }
}

// Foto vinda de um backup (.zip). Um JPEG que já está no tamanho do app e sem rotação EXIF fica
// byte a byte como está (recomprimir de novo só perderia qualidade); o resto passa pelo preparo.
export async function photoFromBytes(bytes, { maxSide = FULL_MAX_SIDE, quality } = {}) {
  const blob = new Blob([bytes], { type: PHOTO_MIME });
  const image = await decode(blob);
  try {
    const { width, height } = sizeOf(image);
    if (!width || !height) throw new PhotoImageError('Não foi possível abrir esta imagem.');
    const header = jpegSize(bytes);
    const asIs = header?.width === width && header?.height === height && Math.max(width, height) <= maxSide;
    if (!asIs) return await encode(image, width, height, { maxSide, quality });
    const size = fitWithin(width, height, THUMB_MAX_SIDE);
    const thumb = await toJpeg(draw(image, { x: 0, y: 0, width, height }, size), THUMB_QUALITY);
    return { full: blob, thumb, width, height };
  } finally {
    image.close?.();
  }
}
