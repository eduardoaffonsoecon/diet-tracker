// Textos de "quantas fotos e quanto ocupam" para a página Backup e fotos dos Ajustes.
import { formatBytes } from '../../lib/photos.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// "5 fotos em 3 dias · 800 kB"
export const describeUsage = ({ count, days, bytes }) =>
  `${plural(count, 'foto', 'fotos')} em ${plural(days.length, 'dia', 'dias')} · ${formatBytes(bytes)}`;

// A linha "Fotos guardadas": sem refeições, a de sempre; com elas, quantas são de cada tipo e o
// espaço que ocupam juntas ("4 de progresso · 12 de refeições · 3,4 MB").
export function describePhotoUsage(photos, meals) {
  if (!photos.ready || !meals.ready) return 'Carregando…';
  if (!photos.available) return 'Este navegador não deixa o app guardar fotos';
  if (meals.count === 0) return photos.count === 0 ? 'Nenhuma foto ainda' : describeUsage(photos);
  return [
    photos.count === 0 ? 'Nenhuma de progresso' : `${photos.count} de progresso`,
    `${meals.count} de ${meals.count === 1 ? 'refeição' : 'refeições'}`,
    formatBytes(photos.bytes + meals.bytes),
  ].join(' · ');
}
