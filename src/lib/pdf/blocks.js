// Os gráficos e blocos do PDF do(a) nutricionista. Cada função devolve { height, draw(page, x, y) } para
// uma largura dada: quem monta a página (nutrition-pages.js) decide onde cabe.
//
// Cores: dourado é "na dieta", rosa é "escapou", cinza é contexto. O par foi conferido para daltonismo e
// impressão; ainda assim, todo gráfico diz o número ou tem legenda, e nada depende só da cor.
import { formatDayMonth } from '../dates.js';
import { dayTicks, formatWeight, fromDayNumber, weightAxis } from '../weight.js';
import { fitText, textWidth, wrapText } from './text.js';

export const COLORS = {
  black: '#0a0a0a',
  ink: '#141414',
  text: '#2f2d29',
  soft: '#6a665d',
  line: '#e6e1d6',
  tile: '#f8f5ee',
  track: '#efebe1',
  gray: '#c8c3b7',
  gold: '#b8892b',
  goldPale: '#f0dcaa',
  goldText: '#7d5b12',
  rose: '#be123c',
  white: '#ffffff',
};
const C = COLORS;
export const LINE = 1.42; // altura da linha de texto, em tamanhos de letra

const row = (height, draw) => ({ height, draw });

// Parágrafo: linhas já quebradas na largura.
export function paragraph(text, width, { size = 9, weight = 500, fill = C.text, maxLines, align = 'left' } = {}) {
  const lines = wrapText(text, size, weight, width, maxLines);
  const step = size * LINE;
  return row(lines.length * step, (page, x, y) => {
    lines.forEach((line, i) =>
      page.text(line, align === 'right' ? x + width : x, y + step * i + size, { size, weight, fill, align }),
    );
  });
}

// Blocos um embaixo do outro.
export function stack(blocks, gap = 0) {
  const list = blocks.filter(Boolean);
  const height = list.reduce((sum, block) => sum + block.height, 0) + gap * Math.max(0, list.length - 1);
  return row(height, (page, x, y) => {
    let top = y;
    for (const block of list) {
      block.draw(page, x, top);
      top += block.height + gap;
    }
  });
}

// Título de um gráfico, com uma linha de apoio.
export const chartTitle = (title, hint, width) =>
  stack(
    [
      paragraph(title, width, { size: 10, weight: 700, fill: C.ink }),
      hint && paragraph(hint, width, { size: 8, fill: C.soft }),
    ],
    1,
  );

// [{ color, label, outline }] em linha, quebrando quando não cabe.
export function legend(items, width) {
  const placed = [];
  let x = 0;
  let line = 0;
  for (const item of items) {
    const w = 12 + textWidth(item.label, 8, 500) + 12;
    if (x > 0 && x + w - 12 > width) {
      x = 0;
      line++;
    }
    placed.push({ ...item, x, line });
    x += w;
  }
  return row((line + 1) * 13, (page, left, top) => {
    for (const { color, label, outline, dot, x: dx, line: n } of placed) {
      const cy = top + n * 13 + 6;
      if (dot) page.circle(left + dx + 4, cy, 1.8, { fill: color });
      else
        page.rect(left + dx, cy - 4, 8, 8, {
          radius: 2,
          fill: color,
          stroke: outline,
          width: outline ? 0.8 : undefined,
        });
      page.text(label, left + dx + 12, cy, { size: 8, fill: C.soft, middle: true });
    }
  });
}

// ---- Números ----

// Um número grande com o rótulo, a base e a variação.
export function tile({ label, value, unit, detail, change }, width) {
  return row(66, (page, x, y) => {
    page.rect(x, y, width, 66, { radius: 10, fill: C.tile });
    page.text(fitText(label, 8, 700, width - 24), x + 12, y + 16, { size: 8, weight: 700, fill: C.soft });
    const w = page.text(value, x + 12, y + 37, { size: 18, weight: 800, fill: C.ink });
    if (unit) page.text(unit, x + 12 + w + 4, y + 37, { size: 9, fill: C.soft });
    const base = [detail, change].filter(Boolean).join(' · ');
    if (base) page.text(fitText(base, 7.5, 500, width - 24), x + 12, y + 54, { size: 7.5, fill: C.soft });
  });
}

// "O que foi bem" e "O que mais escapou": frases com um ponto da cor.
export function findings({ title, items, color, empty }, width) {
  const inner = width - 28;
  const texts = (items.length ? items : [empty]).map((text) =>
    paragraph(text, inner - 12, { size: 9, fill: items.length ? C.text : C.soft }),
  );
  const list = stack(texts, 6);
  const height = 34 + list.height + 12;
  return {
    height,
    // A caixa pode ser mais alta que o texto, para alinhar com a do lado.
    draw: (page, x, y, full = height) => {
      page.rect(x, y, width, full, { radius: 12, fill: C.white, stroke: C.line, width: 0.8 });
      page.rect(x + 14, y + 14, 3, 11, { radius: 1.5, fill: color });
      page.text(title, x + 23, y + 19.5, { size: 10.5, weight: 800, fill: C.ink, middle: true });
      let top = y + 34;
      for (const text of texts) {
        if (items.length) page.circle(x + 16, top + 5.8, 1.6, { fill: color });
        text.draw(page, x + 14 + (items.length ? 10 : 0), top);
        top += text.height + 6;
      }
    },
  };
}

// ---- Barras deitadas ----

// [{ label, value (0 a 1), note, color }]: o rótulo e o número em cima, a barra embaixo.
export function bars(items, width) {
  const step = 25;
  return row(items.length * step - 5, (page, x, y) => {
    items.forEach(({ label, value, note, color = C.gray }, i) => {
      const top = y + i * step;
      const noteWidth = textWidth(note, 8.5, 700);
      page.text(fitText(label, 8.5, 500, width - noteWidth - 10), x, top + 8.5, { size: 8.5, fill: C.text });
      page.text(note, x + width, top + 8.5, { size: 8.5, weight: 700, fill: C.ink, align: 'right' });
      page.rect(x, top + 13, width, 6, { radius: 3, fill: C.track });
      if (value > 0) {
        const w = Math.max(3, width * Math.min(1, value));
        page.rect(x, top + 13, w, 6, { radius: w >= width - 1 ? 3 : [0, 3, 3, 0], fill: color });
        page.rect(x, top + 13, Math.min(3, w), 6, { radius: [3, 0, 0, 3], fill: color });
      }
    });
  });
}

// Duas barras por linha: nos dias fora da dieta e nos dias na dieta.
export function pairedBars(items, width) {
  const step = 35;
  const track = width - 30;
  return row(items.length * step - 6, (page, x, y) => {
    items.forEach(({ label, offRate, keptRate }, i) => {
      const top = y + i * step;
      page.text(label, x, top + 8.5, { size: 8.5, fill: C.text });
      [
        [offRate, C.rose, 700],
        [keptRate, C.gold, 500],
      ].forEach(([rate, color, weight], n) => {
        const line = top + 13 + n * 8;
        const w = Math.max(1.5, (track * rate) / 100);
        page.rect(x, line, w, 6, { radius: [0, Math.min(3, w), Math.min(3, w), 0], fill: color });
        page.text(`${rate}%`, x + w + 5, line + 3, { size: 7.5, weight, fill: C.ink, middle: true });
      });
    });
  });
}

// ---- Colunas ----

// items: [{ label, value (null = sem coluna), text, color }]; `max`: o topo da escala; `limit`: linha
// tracejada nesse valor. Os rótulos de baixo pulam quando não cabem.
export function columns(items, width, { height = 96, max, limit, barWidth = 20 }) {
  const top = 14;
  const plot = height - top - 14;
  const slot = width / items.length;
  const bar = Math.min(barWidth, slot - 2);
  const y0 = (y) => y + top + plot;
  const widest = Math.max(...items.map((item) => textWidth(item.label, 7.5, 500)));
  const every = Math.max(1, Math.ceil((widest + 4) / slot));
  const textFits = Math.max(...items.map((item) => textWidth(item.text ?? '', 7.5, 700))) + 3 <= slot;
  return row(height, (page, x, y) => {
    const base = y0(y);
    items.forEach(({ label, value, text, color = C.gray, strong }, i) => {
      const cx = x + slot * (i + 0.5);
      if (value !== null) {
        const h = max > 0 ? (plot * value) / max : 0;
        if (h > 0)
          page.rect(cx - bar / 2, base - h, bar, h, { radius: [Math.min(4, h), Math.min(4, h), 0, 0], fill: color });
        if (text && (textFits || strong)) {
          page.text(text, cx, base - h - 4, {
            size: 7.5,
            weight: strong ? 800 : 500,
            fill: strong ? C.ink : C.soft,
            align: 'center',
          });
        }
      } else page.text('–', cx, base - 4, { size: 7.5, fill: C.soft, align: 'center' });
      // O último sempre aparece; os outros, de `every` em `every` a partir dele.
      if ((items.length - 1 - i) % every === 0) {
        page.text(label, cx, base + 11, {
          size: 7.5,
          weight: strong ? 700 : 500,
          fill: strong ? C.ink : C.soft,
          align: 'center',
        });
      }
    });
    page.line(x, base, x + width, base, { stroke: C.line, width: 0.8 });
    if (limit > 0 && limit <= max) {
      const ly = base - (plot * limit) / max;
      page.line(x, ly, x + width, ly, { stroke: C.soft, width: 0.9, dash: [3, 3] });
    }
  });
}

// ---- Peso ----

export function weightChart(points, width, { height = 140, goal = null }) {
  const { domain, ticks } = weightAxis(points, ['weight']);
  const left = 20;
  const inset = 20; // o primeiro e o último valor cabem entre o eixo e a borda
  const top = 12;
  const plotW = width - left - inset * 2;
  const plotH = height - top - 18;
  const first = points[0].day;
  const last = points.at(-1).day;
  return row(height, (page, x, y) => {
    const px = (day) => x + left + inset + (last > first ? ((day - first) / (last - first)) * plotW : plotW / 2);
    const py = (kg) => y + top + plotH - ((kg - domain[0]) / (domain[1] - domain[0])) * plotH;
    for (const tick of ticks) {
      page.line(x + left, py(tick), x + width, py(tick), { stroke: C.line, width: 0.7 });
      page.text(String(tick), x + left - 7, py(tick), { size: 7.5, fill: C.soft, align: 'right', middle: true });
    }
    if (goal !== null && goal >= domain[0] && goal <= domain[1]) {
      page.line(x + left, py(goal), x + width, py(goal), { stroke: C.soft, width: 1, dash: [3, 3] });
      page.text(`meta ${formatWeight(goal)}`, x + left + 4, py(goal) - 4, { size: 7.5, weight: 700, fill: C.soft });
    }
    for (const day of dayTicks(first, last, 6)) {
      page.text(formatDayMonth(fromDayNumber(day)), px(day), y + height - 4, {
        size: 7.5,
        fill: C.soft,
        align: 'center',
      });
    }
    if (points.length > 1) {
      page.polyline(
        points.map((p) => [px(p.day), py(p.weight)]),
        { stroke: C.gold, width: 2 },
      );
    }
    const dots = points.length <= 40 ? points : [points[0], points.at(-1)];
    for (const p of dots) page.circle(px(p.day), py(p.weight), 3.6, { fill: C.gold, stroke: C.white, width: 1.6 });
    const label = (p) =>
      page.text(formatWeight(p.weight), px(p.day), py(p.weight) - 8, {
        size: 8.5,
        weight: 800,
        fill: C.ink,
        align: 'center',
      });
    label(points[0]);
    if (points.length > 1) label(points.at(-1));
  });
}

// ---- Dias ----

const CELL = {
  kept: { fill: C.goldPale },
  off: { fill: C.rose },
  none: { fill: C.white, stroke: C.line, width: 0.8 },
};

// Um calendário com o número de cada dia, uma semana por linha (períodos de até dois meses).
export function dayCalendar(weeks, width) {
  const gap = 3;
  const w = (width - gap * 6) / 7;
  const h = weeks.length > 6 ? 15 : 19;
  return row(12 + weeks.length * (h + gap) - gap, (page, x, y) => {
    ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].forEach((name, i) =>
      page.text(name, x + i * (w + gap) + w / 2, y + 7, { size: 7.5, weight: 700, fill: C.soft, align: 'center' }),
    );
    weeks.forEach(({ cells }, r) =>
      cells.forEach((cell, c) => {
        if (!cell.inside) return;
        const left = x + c * (w + gap);
        const top = y + 12 + r * (h + gap);
        page.rect(left, top, w, h, { radius: 4, ...CELL[cell.status] });
        const off = cell.status === 'off';
        const fill = off ? C.white : cell.status === 'kept' ? C.ink : C.soft;
        const day = String(Number(cell.date.slice(8)));
        page.text(day, left + w / 2, top + h / 2, {
          size: 8,
          weight: off ? 800 : 500,
          fill,
          align: 'center',
          middle: true,
        });
        if (cell.cheat) page.circle(left + w - 5, top + 5, 1.6, { fill: off ? C.white : C.ink });
      }),
    );
  });
}

// Uma semana por coluna, sem os números (períodos longos).
export function dayMap(weeks, width) {
  const label = 14;
  const pitch = Math.min(13, (width - label) / weeks.length);
  const size = pitch - Math.min(2, pitch * 0.2);
  return row(14 + pitch * 7, (page, x, y) => {
    ['D', '', 'T', '', 'Q', '', 'S'].forEach((name, i) =>
      page.text(name, x, y + 14 + pitch * i + size / 2, { size: 6.5, fill: C.soft, middle: true }),
    );
    let lastLabel = -Infinity;
    weeks.forEach(({ cells }, c) => {
      const left = x + label + c * pitch;
      const firstOfMonth = cells.find(
        (cell) => cell.inside && (cell.date.endsWith('-01') || (c === 0 && cell.date.slice(8) < '16')),
      );
      if (firstOfMonth && left - lastLabel > 24) {
        page.text(MONTHS[Number(firstOfMonth.date.slice(5, 7)) - 1], left, y + 7, { size: 7, fill: C.soft });
        lastLabel = left;
      }
      cells.forEach((cell, r) => {
        if (!cell.inside) return;
        const top = y + 14 + r * pitch;
        page.rect(left, top, size, size, { radius: 1.6, ...CELL[cell.status] });
        if (cell.cheat && size >= 6) {
          page.circle(left + size / 2, top + size / 2, 1.1, { fill: cell.status === 'off' ? C.white : C.ink });
        }
      });
    });
  });
}
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// ---- Etiquetas ----

// "Pizza 4×", uma ao lado da outra.
export function chips(items, width) {
  const placed = [];
  let x = 0;
  let line = 0;
  for (const text of items) {
    const w = Math.min(width, textWidth(text, 8, 700) + 16);
    if (x > 0 && x + w > width) {
      x = 0;
      line++;
    }
    placed.push({ text: fitText(text, 8, 700, width - 16), x, line, w });
    x += w + 5;
  }
  return row(line * 21 + 17, (page, left, top) => {
    for (const { text, x: dx, line: n, w } of placed) {
      page.rect(left + dx, top + n * 21, w, 17, { radius: 8.5, fill: C.tile });
      page.text(text, left + dx + w / 2, top + n * 21 + 8.5, {
        size: 8,
        weight: 700,
        fill: C.text,
        align: 'center',
        middle: true,
      });
    }
  });
}
