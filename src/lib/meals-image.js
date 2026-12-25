// Preparo das fotos do diário de refeições, no navegador: o mesmo de lib/photo-image.js, com a
// imagem menor (o lado maior com 1280 px, JPEG em 0,8). Uma foto de prato não precisa do tamanho
// de uma foto de progresso, e são várias por dia: assim cada uma fica por volta de 150 a 300 kB.
//
// Todas devolvem { full: Blob, thumb: Blob, width, height }.
import { photoFromBytes, photoFromFile, photoFromVideo } from './photo-image.js';

export const MEAL_MAX_SIDE = 1280;
export const MEAL_QUALITY = 0.8;

const SIZE = { maxSide: MEAL_MAX_SIDE, quality: MEAL_QUALITY };

// O quadro atual da câmera, com o mesmo recorte da prévia.
export const mealFromVideo = (video, options = {}) => photoFromVideo(video, { ...options, ...SIZE });

// Uma foto escolhida na galeria (ou tirada pela câmera do sistema): mantém a proporção original.
export const mealFromFile = (file) => photoFromFile(file, SIZE);

// Uma foto vinda de um backup (.zip ou Google Drive): fica como está quando já cabe no tamanho do
// diário; só a miniatura é gerada.
export const mealFromBytes = (bytes) => photoFromBytes(bytes, SIZE);
