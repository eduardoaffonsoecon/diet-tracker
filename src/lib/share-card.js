// Imagem do resumo (PNG 1080×1350, retrato 4:5, como um post): preto e dourado, desenhada direto no
// Canvas 2D, sem bibliotecas. drawShareCard recebe o contexto e o resumo (lib/report-summary.js),
// para poder ser testada com um contexto falso; renderShareCard cria o canvas no navegador.
import { BODY, BRAND, HABITS, STEP_TONES, SURFACE } from '../components/theme.js';
import { formatDecimal, formatInteger, generatedLabel, plural } from './report-summary.js';
import { formatSteps } from './steps.js';
import { formatWeight, formatWeightChange } from './weight.js';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;
export const CARD_FONT = '"Plus Jakarta Sans Variable", "Plus Jakarta Sans", system-ui, sans-serif';
const WEIGHTS = [500, 700, 800];

// Mesmos valores dos tokens de src/theme.css e src/palette.css (conferidos em share-card.test.js).
export const CARD_COLORS = {
  page: SURFACE.page,
  tile: SURFACE.card,
  white: '#fafafa', // zinc-50: números grandes
  text: '#e4e4e7', // zinc-200: frases
  soft: '#d4d4d8', // zinc-300: rótulos
  muted: '#a1a1aa', // zinc-400: dicas
  gold: BRAND.gold,
  goldLight: BRAND.goldLight,
  goldPale: '#f6da8e', // gold-200: unidades, com 70% de opacidade (como text-gold-200/70)
  goldDeep: BRAND.goldDark,
};

const UNIT_ALPHA = 0.7;
const MARGIN = 72;
const INNER = CARD_WIDTH - MARGIN * 2;

const rgba = (hex, alpha) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

// ---- Primitivas ----

function font(ctx, weight, size, family) {
  ctx.font = `${weight} ${size}px ${family}`;
}

function setSpacing(ctx, px) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Maior tamanho (até `size`) em que o texto cabe na largura.
function fitSize(ctx, text, weight, size, maxWidth, family, min = size * 0.6) {
  let current = size;
  font(ctx, weight, current, family);
  while (current > min && ctx.measureText(text).width > maxWidth) {
    current -= 2;
    font(ctx, weight, current, family);
  }
  return current;
}

// Quebra o texto em até `maxLines` linhas; a última ganha reticências se sobrar texto.
// Quebra de preferência nos " · " (cada trecho inteiro numa linha) e, se não der, entre palavras.
export function wrapText(ctx, text, maxWidth, maxLines) {
  const fits = (s) => ctx.measureText(s).width <= maxWidth;
  const segments = text.split(' · ');
  if (segments.length > 1 && segments.length <= maxLines && segments.every(fits)) {
    const lines = [];
    for (const segment of segments) {
      const joined = lines.length ? `${lines[lines.length - 1]} · ${segment}` : null;
      if (joined && fits(joined)) lines[lines.length - 1] = joined;
      else lines.push(segment);
    }
    if (lines.length <= maxLines) return lines;
  }
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next) || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.includes(' ') && !fits(`${last}…`)) last = last.slice(0, last.lastIndexOf(' '));
  kept[maxLines - 1] = `${last.replace(/[\s,.;:·]+$/, '')}…`;
  return kept;
}

// Número grande em branco com a unidade menor, em dourado (o padrão dos números do app).
function valueWithUnit(ctx, { x, y, value, unit, size, unitSize, maxWidth, family, align = 'left' }) {
  font(ctx, 800, unitSize, family);
  const gap = unit ? (unit.startsWith('/') || unit === '%' ? 3 : 10) : 0;
  const unitWidth = unit ? ctx.measureText(unit).width : 0;
  const valueSize = fitSize(ctx, value, 800, size, maxWidth - unitWidth - gap, family, size * 0.5);
  const valueWidth = ctx.measureText(value).width;
  const start = align === 'center' ? x - (valueWidth + gap + unitWidth) / 2 : x;
  ctx.textAlign = 'left';
  ctx.fillStyle = CARD_COLORS.white;
  ctx.fillText(value, start, y);
  if (unit) {
    font(ctx, 700, unitSize, family);
    ctx.fillStyle = rgba(CARD_COLORS.goldPale, UNIT_ALPHA);
    ctx.fillText(unit, start + valueWidth + gap, y);
  }
  return valueSize;
}

// Folha dourada do ícone do app (public/favicon.svg), com `size` px de lado.
function drawLeaf(ctx, x, y, size) {
  const k = size / 512;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  roundRect(ctx, 0, 0, 512, 512, 116);
  ctx.fillStyle = '#0a0a0a';
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = rgba(CARD_COLORS.gold, 0.35);
  ctx.stroke();
  ctx.translate(10, -14);
  const gold = ctx.createLinearGradient(112, 400, 380, 140);
  gold.addColorStop(0, '#a87b0f');
  gold.addColorStop(0.5, '#d4a017');
  gold.addColorStop(1, '#f7d774');
  ctx.beginPath();
  ctx.moveTo(140, 372);
  ctx.bezierCurveTo(140, 228, 236, 140, 380, 140);
  ctx.bezierCurveTo(380, 284, 292, 372, 140, 372);
  ctx.closePath();
  ctx.fillStyle = gold;
  ctx.fill();
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(170, 342);
  ctx.lineTo(300, 212);
  ctx.lineWidth = 20;
  ctx.strokeStyle = '#0a0a0a';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(140, 372);
  ctx.lineTo(112, 400);
  ctx.lineWidth = 26;
  ctx.strokeStyle = gold;
  ctx.stroke();
  ctx.restore();
}

// Cartão grafite; `gold` dá o fio e o véu dourados dos cartões de destaque (card-gold).
function drawPanel(ctx, x, y, w, h, { gold = false, radius = 40 } = {}) {
  roundRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = CARD_COLORS.tile;
  ctx.fill();
  if (gold) {
    const veil = ctx.createLinearGradient(0, y, 0, y + h * 0.6);
    veil.addColorStop(0, rgba(CARD_COLORS.gold, 0.09));
    veil.addColorStop(1, rgba(CARD_COLORS.gold, 0));
    ctx.fillStyle = veil;
    ctx.fill();
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = gold ? rgba(CARD_COLORS.gold, 0.26) : 'rgba(255, 255, 255, 0.07)';
  ctx.stroke();
}

// Anéis concêntricos (como ActivityRings), cada um com o degradê do hábito ao longo do arco.
function drawRings(ctx, cx, cy, rings, { size, stroke, gap }) {
  ctx.lineCap = 'round';
  rings.forEach((ring, i) => {
    const r = size / 2 - stroke / 2 - i * (stroke + gap);
    ctx.lineWidth = stroke;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(ring.color, 0.16);
    ctx.stroke();
    const value = Math.min(Math.max(ring.value, 0), 1);
    if (value <= 0) return;
    // O degradê começa um pouco antes do topo, para a ponta arredondada do início ficar clara.
    const cap = stroke / 2 / r;
    const start = -Math.PI / 2;
    let paint;
    if (typeof ctx.createConicGradient === 'function') {
      paint = ctx.createConicGradient(start - cap, cx, cy);
      paint.addColorStop(0, ring.gradient[0]);
      paint.addColorStop(Math.min(1, (value * Math.PI * 2 + cap * 2) / (Math.PI * 2)), ring.gradient[1]);
    } else {
      paint = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
      paint.addColorStop(0, ring.gradient[0]);
      paint.addColorStop(1, ring.gradient[1]);
    }
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, start + value * Math.PI * 2);
    ctx.strokeStyle = paint;
    ctx.stroke();
  });
}

// ---- Conteúdo ----

const HABIT_ROWS = { diet: HABITS.diet, sleep: HABITS.sleep, exercise: HABITS.exercise, study: HABITS.study };

// Cartões de números, por ordem de interesse para o(a) nutricionista. Passos e peso só entram
// com dados no período; os de reserva completam a grade.
export function cardTiles(summary) {
  const { streak, cheats, exercise, steps, weight, study } = summary;
  const tiles = [
    {
      key: 'streak',
      label: 'Sequência',
      color: HABITS.diet.gradient[0],
      value: String(streak.current),
      unit: streak.current === 1 ? 'dia' : 'dias',
      hint: `recorde: ${plural(streak.record, 'dia', 'dias')}`,
    },
    {
      key: 'cheats',
      label: 'Refeições livres',
      color: HABITS.cheat.hex,
      value: formatDecimal(cheats.avgPerWeek),
      unit: '/sem',
      hint: `limite ${cheats.limit}/sem · ${cheats.total} no período`,
    },
    {
      key: 'exercise',
      label: 'Exercício',
      color: HABITS.exercise.gradient[0],
      value: String(exercise.days),
      unit: exercise.days === 1 ? 'dia' : 'dias',
      hint: exercise.days
        ? `${formatInteger(exercise.minutes)} min no total · média de ${exercise.avgMinutes} min`
        : 'sem treino no período',
    },
  ];
  if (steps) {
    tiles.push({
      key: 'steps',
      label: 'Passos',
      color: STEP_TONES.reached,
      value: formatSteps(steps.average),
      unit: '/dia',
      hint: `${steps.atGoal} de ${plural(steps.days, 'dia', 'dias')} na meta · de ${formatSteps(steps.goal)} passos`,
    });
  }
  if (weight) {
    tiles.push(
      weight.count > 1
        ? {
            key: 'weight',
            label: 'Peso',
            color: BODY.hex,
            value: formatWeightChange(weight.change),
            unit: 'kg',
            hint: `${formatWeight(weight.first)} → ${formatWeight(weight.current)} kg · ${weight.count} pesagens`,
          }
        : {
            key: 'weight',
            label: 'Peso',
            color: BODY.hex,
            value: formatWeight(weight.current),
            unit: 'kg',
            hint: '1 pesagem no período',
          },
    );
  }
  tiles.push(
    {
      key: 'recorded',
      label: 'Registros',
      color: HABITS.diet.gradient[0],
      value: String(summary.recorded),
      unit: `de ${summary.period.days}`,
      hint: 'dias com registro',
    },
    {
      key: 'study',
      label: 'Estudo',
      color: HABITS.study.gradient[0],
      value: study.avgHours > 0 ? formatDecimal(study.avgHours) : '—',
      unit: study.avgHours > 0 ? 'h' : '',
      hint: study.avgHours > 0 ? `média em ${plural(study.days, 'dia', 'dias')} com estudo` : 'sem estudo no período',
    },
  );
  return tiles.slice(0, 6);
}

function drawHeader(ctx, summary, family) {
  drawLeaf(ctx, MARGIN, 70, 48);
  font(ctx, 800, 22, family);
  setSpacing(ctx, 5);
  ctx.fillStyle = CARD_COLORS.goldLight;
  ctx.textAlign = 'left';
  ctx.fillText('DIET TRACKER', MARGIN + 66, 103);
  setSpacing(ctx, 0);

  // "Resumo · 7 a 20 de dezembro": "Resumo ·" em dourado, o período em branco.
  const prefix = 'Resumo · ';
  const size = fitSize(ctx, prefix + summary.period.label, 800, 62, INNER, family, 40);
  font(ctx, 800, size, family);
  ctx.fillStyle = CARD_COLORS.goldLight;
  ctx.fillText(prefix, MARGIN, 192);
  const prefixWidth = ctx.measureText(prefix).width;
  ctx.fillStyle = CARD_COLORS.white;
  ctx.fillText(summary.period.label, MARGIN + prefixWidth, 192);

  font(ctx, 500, 28, family);
  ctx.fillStyle = CARD_COLORS.muted;
  ctx.fillText(`${summary.recorded} de ${plural(summary.period.days, 'dia', 'dias')} registrados`, MARGIN, 238);
}

function drawAdherence(ctx, summary, y, h, family) {
  drawPanel(ctx, MARGIN, y, INNER, h, { gold: true, radius: 44 });
  const size = 252;
  const cx = MARGIN + 36 + size / 2;
  const cy = y + h / 2;
  const rows = summary.adherence.map((a) => ({ ...a, habit: HABIT_ROWS[a.key] }));
  drawRings(
    ctx,
    cx,
    cy,
    rows.map((row) => ({
      value: summary.recorded ? row.days / summary.recorded : 0,
      color: row.habit.hex,
      gradient: row.habit.gradient,
    })),
    { size, stroke: 16, gap: 5 },
  );

  // Centro: a dieta, em branco com o "%" dourado.
  const diet = rows[0];
  ctx.textAlign = 'left';
  valueWithUnit(ctx, {
    x: cx,
    y: cy + 10,
    value: String(diet.percent),
    unit: '%',
    size: 40,
    unitSize: 22,
    maxWidth: 84,
    family,
    align: 'center',
  });
  font(ctx, 600, 17, family);
  ctx.fillStyle = CARD_COLORS.muted;
  ctx.textAlign = 'center';
  ctx.fillText('dieta', cx, cy + 36);

  // Lista: rótulo e dias, uma barra fina com a fração e o percentual na cor do hábito.
  const x0 = MARGIN + 36 + size + 44;
  const x1 = MARGIN + INNER - 36;
  font(ctx, 800, 44, family);
  const numberWidth = Math.max(...rows.map((row) => ctx.measureText(String(row.percent)).width));
  font(ctx, 700, 24, family);
  const barEnd = x1 - numberWidth - ctx.measureText('%').width - 30;
  const rowHeight = (h - 52) / rows.length;
  rows.forEach((row, i) => {
    const top = y + 26 + i * rowHeight;
    const [light, dark] = row.habit.gradient;
    const dot = ctx.createLinearGradient(x0, top + 6, x0 + 16, top + 22);
    dot.addColorStop(0, light);
    dot.addColorStop(1, dark);
    ctx.beginPath();
    ctx.arc(x0 + 8, top + 18, 8, 0, Math.PI * 2);
    ctx.fillStyle = dot;
    ctx.fill();

    ctx.textAlign = 'left';
    font(ctx, 700, 26, family);
    ctx.fillStyle = CARD_COLORS.text;
    ctx.fillText(row.label, x0 + 26, top + 27);
    font(ctx, 500, 20, family);
    ctx.fillStyle = CARD_COLORS.muted;
    ctx.textAlign = 'right';
    ctx.fillText(`${row.days} de ${plural(summary.recorded, 'dia', 'dias')}`, barEnd, top + 27);

    const barY = top + 42;
    roundRect(ctx, x0, barY, barEnd - x0, 8, 4);
    ctx.fillStyle = rgba(row.habit.hex, 0.16);
    ctx.fill();
    const fill = summary.recorded ? (barEnd - x0) * Math.min(row.days / summary.recorded, 1) : 0;
    if (fill > 0) {
      const bar = ctx.createLinearGradient(x0, 0, barEnd, 0);
      bar.addColorStop(0, light);
      bar.addColorStop(1, dark);
      roundRect(ctx, x0, barY, Math.max(fill, 8), 8, 4);
      ctx.fillStyle = bar;
      ctx.fill();
    }

    // Percentual alinhado à direita: número na cor do hábito, "%" menor.
    font(ctx, 700, 24, family);
    const pct = ctx.measureText('%').width;
    ctx.fillStyle = rgba(light, 0.75);
    ctx.fillText('%', x1, top + 44);
    font(ctx, 800, 44, family);
    ctx.fillStyle = light;
    ctx.fillText(String(row.percent), x1 - pct - 2, top + 44);
  });
  ctx.textAlign = 'left';
}

function drawTiles(ctx, tiles, y, h, family) {
  const gap = 20;
  const rows =
    tiles.length <= 3
      ? [tiles]
      : tiles.length === 4
        ? [tiles.slice(0, 2), tiles.slice(2)]
        : [tiles.slice(0, 3), tiles.slice(3)];
  const tileHeight = (h - gap * (rows.length - 1)) / rows.length;
  rows.forEach((row, r) => {
    const width = (INNER - gap * (row.length - 1)) / row.length;
    row.forEach((tile, c) => {
      const x = MARGIN + c * (width + gap);
      const top = y + r * (tileHeight + gap);
      drawPanel(ctx, x, top, width, tileHeight, { radius: 36 });
      const pad = 28;
      const inner = width - pad * 2;

      ctx.beginPath();
      ctx.arc(x + pad + 6, top + 35, 6, 0, Math.PI * 2);
      ctx.fillStyle = tile.color;
      ctx.fill();
      ctx.textAlign = 'left';
      fitSize(ctx, tile.label, 700, 23, inner - 20, family, 18);
      ctx.fillStyle = CARD_COLORS.soft;
      ctx.fillText(tile.label, x + pad + 20, top + 43);

      valueWithUnit(ctx, {
        x: x + pad,
        y: top + 104,
        value: tile.value,
        unit: tile.unit,
        size: 58,
        unitSize: 24,
        maxWidth: inner,
        family,
      });

      font(ctx, 500, 20, family);
      ctx.fillStyle = CARD_COLORS.muted;
      wrapText(ctx, tile.hint, inner, 2).forEach((line, i) => ctx.fillText(line, x + pad, top + 135 + i * 26));
    });
  });
}

const INSIGHT_LINE = 34;
const MIN_GAP = 18;

function insightLayout(ctx, insights, family) {
  font(ctx, 500, 25, family);
  return insights.map((text) => wrapText(ctx, text, INNER - 66 - 32, 2));
}

const insightsHeight = (blocks) =>
  blocks.length
    ? 72 + blocks.reduce((sum, lines) => sum + lines.length * INSIGHT_LINE, 0) + (blocks.length - 1) * 14 + 22
    : 0;

function drawInsights(ctx, blocks, y, h, family) {
  drawPanel(ctx, MARGIN, y, INNER, h, { gold: true, radius: 40 });
  font(ctx, 800, 20, family);
  setSpacing(ctx, 4);
  ctx.fillStyle = CARD_COLORS.goldLight;
  ctx.textAlign = 'left';
  ctx.fillText('DESTAQUES', MARGIN + 32, y + 48);
  setSpacing(ctx, 0);

  let line = y + 92;
  font(ctx, 500, 25, family);
  blocks.forEach((lines, i) => {
    if (i > 0) line += 14;
    // Losango dourado no lugar do marcador.
    ctx.save();
    ctx.translate(MARGIN + 40, line - 9);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = CARD_COLORS.gold;
    ctx.fillRect(-5, -5, 10, 10);
    ctx.restore();
    ctx.fillStyle = CARD_COLORS.text;
    for (const text of lines) {
      ctx.fillText(text, MARGIN + 66, line);
      line += INSIGHT_LINE;
    }
  });
}

function drawFooter(ctx, summary, family) {
  const y = CARD_HEIGHT - 76;
  const rule = ctx.createLinearGradient(MARGIN, 0, MARGIN + INNER, 0);
  rule.addColorStop(0, rgba(CARD_COLORS.gold, 0));
  rule.addColorStop(0.5, rgba(CARD_COLORS.gold, 0.45));
  rule.addColorStop(1, rgba(CARD_COLORS.gold, 0));
  ctx.fillStyle = rule;
  ctx.fillRect(MARGIN, y - 42, INNER, 2);

  drawLeaf(ctx, MARGIN, y - 22, 30);
  font(ctx, 700, 22, family);
  ctx.fillStyle = CARD_COLORS.soft;
  ctx.textAlign = 'left';
  ctx.fillText('Diet Tracker', MARGIN + 42, y);
  font(ctx, 500, 20, family);
  ctx.fillStyle = CARD_COLORS.muted;
  ctx.textAlign = 'right';
  ctx.fillText(generatedLabel(summary), MARGIN + INNER, y);
  ctx.textAlign = 'left';
}

function drawBackground(ctx) {
  ctx.fillStyle = CARD_COLORS.page;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  const glow = ctx.createRadialGradient(CARD_WIDTH * 0.78, -140, 0, CARD_WIDTH * 0.78, -140, 820);
  glow.addColorStop(0, rgba(CARD_COLORS.goldLight, 0.2));
  glow.addColorStop(1, rgba(CARD_COLORS.goldLight, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  const low = ctx.createRadialGradient(0, CARD_HEIGHT + 80, 0, 0, CARD_HEIGHT + 80, 700);
  low.addColorStop(0, rgba(CARD_COLORS.gold, 0.08));
  low.addColorStop(1, rgba(CARD_COLORS.gold, 0));
  ctx.fillStyle = low;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  // Moldura dourada fina.
  roundRect(ctx, 22, 22, CARD_WIDTH - 44, CARD_HEIGHT - 44, 52);
  ctx.lineWidth = 2;
  ctx.strokeStyle = rgba(CARD_COLORS.gold, 0.3);
  ctx.stroke();
}

// Desenha o resumo inteiro no contexto (1080×1350). As seções do meio dividem o espaço livre
// por igual, para a imagem ficar equilibrada com ou sem destaques.
export function drawShareCard(ctx, summary, { family = CARD_FONT } = {}) {
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  drawBackground(ctx);
  drawHeader(ctx, summary, family);

  const tiles = cardTiles(summary);
  const blocks = insightLayout(ctx, summary.highlights, family);
  const sections = [
    { height: 284, draw: (y, h) => drawAdherence(ctx, summary, y, h, family) },
    { height: tiles.length > 3 ? 368 : 175, draw: (y, h) => drawTiles(ctx, tiles, y, h, family) },
  ];
  if (blocks.length)
    sections.push({ height: insightsHeight(blocks), draw: (y, h) => drawInsights(ctx, blocks, y, h, family) });

  const top = 264;
  const bottom = CARD_HEIGHT - 136; // acima do fio dourado do rodapé
  const used = sections.reduce((sum, s) => sum + s.height, 0);
  const gap = Math.max(MIN_GAP, (bottom - top - used) / (sections.length + 1));
  let y = top + Math.max(0, gap - MIN_GAP);
  for (const section of sections) {
    section.draw(y, section.height);
    y += section.height + gap;
  }

  drawFooter(ctx, summary, family);
  ctx.restore();
}

// Garante a fonte do app (servida pelo próprio app) antes de desenhar; sem ela, usa a do sistema.
export async function loadCardFonts(doc = globalThis.document) {
  if (!doc?.fonts) return;
  try {
    await Promise.all(
      WEIGHTS.map((w) => doc.fonts.load(`${w} 40px "Plus Jakarta Sans Variable"`, 'Resumo ÁÉÍÓÚçãõ ·→≥')),
    );
    await doc.fonts.ready;
  } catch {
    // Fonte indisponível: o canvas usa a próxima da lista.
  }
}

// PNG do resumo, pronto para a prévia e para compartilhar.
export async function renderShareCard(summary, doc = globalThis.document) {
  await loadCardFonts(doc);
  const canvas = doc.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  drawShareCard(canvas.getContext('2d'), summary);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Não foi possível gerar a imagem'))), 'image/png'),
  );
}
