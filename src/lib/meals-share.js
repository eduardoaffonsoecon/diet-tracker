// "Compartilhar o dia" do diário de refeições: uma imagem só (JPEG, 1080 px de largura) com as
// fotos do dia numa grade, cada uma com a hora, o tipo e a legenda, e a marca do Áureo no rodapé.
// É para mostrar à nutricionista pelo compartilhamento do sistema (lib/share.js).
//
// Este módulo só desenha: recebe as imagens já lidas e os textos prontos. Não conhece o acervo das
// refeições, o das fotos de progresso nem o registro privado, e não acessa a rede.
import { CARD_COLORS, CARD_FONT, drawMark, loadCardFonts } from './share-card.js';

export const MEAL_CARD_WIDTH = 1080;
export const MEAL_CARD_MIME = 'image/jpeg';
export const MEAL_CARD_QUALITY = 0.9;
// Largura ÷ altura de cada foto na grade: a mesma das fotos tiradas no app, que entram inteiras.
export const MEAL_CARD_ASPECT = 3 / 4;

const MARGIN = 56;
const GAP = 24;
const HEADER = 208;
const FOOTER = 124;
const RADIUS = 28;

// Tamanhos do texto conforme o número de colunas: [hora e tipo, legenda].
const TEXT = { 1: [40, 30], 2: [32, 25], 3: [26, 21], 4: [21, 18] };

export const mealCardColumns = (count) => (count <= 1 ? 1 : count <= 4 ? 2 : count <= 9 ? 3 : 4);

// A grade para `count` fotos: colunas, tamanho de cada foto, altura de cada linha e da imagem.
// Com `captions`, cada foto ganha uma linha a mais de texto, para a legenda.
export function mealCardLayout(count, { captions = false } = {}) {
  const total = Math.max(1, count);
  const columns = mealCardColumns(total);
  const rows = Math.ceil(total / columns);
  const width = Math.floor((MEAL_CARD_WIDTH - MARGIN * 2 - GAP * (columns - 1)) / columns);
  const height = Math.round(width / MEAL_CARD_ASPECT);
  const [labelSize, captionSize] = TEXT[columns];
  const labelHeight = Math.round(labelSize * 1.9) + (captions ? Math.round(captionSize * 1.5) : 0);
  const rowHeight = height + labelHeight + GAP;
  return {
    columns,
    rows,
    width,
    height,
    labelSize,
    captionSize,
    labelHeight,
    rowHeight,
    cardHeight: HEADER + rows * rowHeight + FOOTER,
    cell: (index) => ({
      x: MARGIN + (index % columns) * (width + GAP),
      y: HEADER + Math.floor(index / columns) * rowHeight,
    }),
  };
}

// O trecho da imagem (centralizado) que preenche um quadro de proporção `aspect` sem deformar.
export function coverArea(width, height, aspect = MEAL_CARD_ASPECT) {
  if (width / height > aspect) {
    const cropped = height * aspect;
    return { x: (width - cropped) / 2, y: 0, width: cropped, height };
  }
  const cropped = width / aspect;
  return { x: 0, y: (height - cropped) / 2, width, height: cropped };
}

const rgba = (hex, alpha) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// O texto inteiro, ou o começo dele com reticências, para caber na largura.
export function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

// Desenha a imagem do dia no contexto (MEAL_CARD_WIDTH × layout.cardHeight).
//   day: { heading, title, footer, meals: [{ image, label, caption }] }
//   image: o que drawImage aceita, com width e height (ou null, se a foto não pôde ser lida)
export function drawMealCard(ctx, day, { family = CARD_FONT } = {}) {
  const meals = day.meals;
  const layout = mealCardLayout(meals.length, { captions: meals.some((meal) => meal.caption) });
  const inner = MEAL_CARD_WIDTH - MARGIN * 2;
  const font = (weight, size) => {
    ctx.font = `${weight} ${size}px ${family}`;
  };
  const spacing = (px) => {
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
  };

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = CARD_COLORS.page;
  ctx.fillRect(0, 0, MEAL_CARD_WIDTH, layout.cardHeight);
  const glow = ctx.createRadialGradient(MEAL_CARD_WIDTH * 0.8, -160, 0, MEAL_CARD_WIDTH * 0.8, -160, 760);
  glow.addColorStop(0, rgba(CARD_COLORS.goldLight, 0.18));
  glow.addColorStop(1, rgba(CARD_COLORS.goldLight, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, MEAL_CARD_WIDTH, Math.min(layout.cardHeight, 700));

  // Cabeçalho: o que é e de que dia.
  font(700, 24);
  spacing(5);
  ctx.fillStyle = CARD_COLORS.gold;
  ctx.fillText(day.heading.toUpperCase(), MARGIN, 84);
  spacing(0);
  let titleSize = 56;
  font(800, titleSize);
  while (titleSize > 36 && ctx.measureText(day.title).width > inner) {
    titleSize -= 2;
    font(800, titleSize);
  }
  ctx.fillStyle = CARD_COLORS.white;
  ctx.fillText(fitText(ctx, day.title, inner), MARGIN, 154);

  // A grade.
  meals.forEach((meal, index) => {
    const { x, y } = layout.cell(index);
    ctx.save();
    roundRect(ctx, x, y, layout.width, layout.height, RADIUS);
    ctx.fillStyle = CARD_COLORS.tile;
    ctx.fill();
    if (meal.image?.width && meal.image?.height) {
      ctx.clip();
      const area = coverArea(meal.image.width, meal.image.height);
      ctx.drawImage(meal.image, area.x, area.y, area.width, area.height, x, y, layout.width, layout.height);
    }
    ctx.restore();
    roundRect(ctx, x, y, layout.width, layout.height, RADIUS);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.stroke();

    const base = y + layout.height + Math.round(layout.labelSize * 1.35);
    font(700, layout.labelSize);
    ctx.fillStyle = CARD_COLORS.text;
    ctx.fillText(fitText(ctx, meal.label, layout.width), x, base);
    if (meal.caption) {
      font(500, layout.captionSize);
      ctx.fillStyle = CARD_COLORS.muted;
      ctx.fillText(fitText(ctx, meal.caption, layout.width), x, base + Math.round(layout.captionSize * 1.45));
    }
  });

  // Rodapé: a marca, pequena, e quantas refeições.
  const y = layout.cardHeight - 52;
  const rule = ctx.createLinearGradient(MARGIN, 0, MARGIN + inner, 0);
  rule.addColorStop(0, rgba(CARD_COLORS.gold, 0));
  rule.addColorStop(0.5, rgba(CARD_COLORS.gold, 0.45));
  rule.addColorStop(1, rgba(CARD_COLORS.gold, 0));
  ctx.fillStyle = rule;
  ctx.fillRect(MARGIN, y - 44, inner, 2);
  drawMark(ctx, MARGIN, y - 22, 30);
  font(700, 22);
  ctx.fillStyle = CARD_COLORS.soft;
  ctx.fillText('Áureo', MARGIN + 42, y);
  if (day.footer) {
    font(500, 20);
    ctx.fillStyle = CARD_COLORS.muted;
    ctx.textAlign = 'right';
    ctx.fillText(day.footer, MARGIN + inner, y);
    ctx.textAlign = 'left';
  }
  ctx.restore();
  return layout;
}

// Abre a foto para o desenho, já na orientação certa. Uma foto que não abre vira um quadro vazio.
async function decode(blob) {
  if (!blob) return null;
  try {
    if (typeof createImageBitmap === 'function') return await createImageBitmap(blob);
  } catch {
    // Tenta pelo elemento de imagem, abaixo.
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// A imagem do dia, pronta para compartilhar.
//   day: { heading, title, footer, meals: [{ blob, label, caption }] }
export async function renderMealCard(day, doc = globalThis.document) {
  await loadCardFonts(doc);
  const images = await Promise.all(day.meals.map((meal) => decode(meal.blob)));
  try {
    const meals = day.meals.map((meal, index) => ({ ...meal, image: images[index] }));
    const layout = mealCardLayout(meals.length, { captions: meals.some((meal) => meal.caption) });
    const canvas = doc.createElement('canvas');
    canvas.width = MEAL_CARD_WIDTH;
    canvas.height = layout.cardHeight;
    drawMealCard(canvas.getContext('2d'), { ...day, meals });
    return await new Promise((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Não foi possível gerar a imagem'))),
        MEAL_CARD_MIME,
        MEAL_CARD_QUALITY,
      ),
    );
  } finally {
    for (const image of images) image?.close?.();
  }
}

export const mealCardFileName = (date) => `refeicoes-${date}.jpg`;
