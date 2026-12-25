// Uma página do PDF como uma lista de desenhos, com a origem no canto de cima à esquerda e medidas
// em pontos (A4: 595 × 842). Só há dois tipos de desenho, para o arquivo (writer.js) e a prévia na
// tela (components/report/PdfPage.jsx) saírem iguais:
//
//   { type: 'path', d: [['M', x, y], ['L', x, y], ['C', x1, y1, x2, y2, x, y], ['Z']],
//     fill, stroke, width, dash, cap }
//   { type: 'text', text, x, y (linha de base), size, weight, fill, spacing }
import { capHeight, pdfText, textWidth } from './text.js';

export const PAGE_WIDTH = 595;
export const PAGE_HEIGHT = 842;

const K = 0.5522847498; // quarto de círculo em uma curva de Bézier

// Retângulo com raio por canto: [cima-esquerda, cima-direita, baixo-direita, baixo-esquerda].
function rectPath(x, y, w, h, radius) {
  const limit = Math.min(w, h) / 2;
  const [a, b, c, d] = (Array.isArray(radius) ? radius : [radius, radius, radius, radius]).map((r) =>
    Math.max(0, Math.min(r, Array.isArray(radius) ? Math.min(w, h) : limit)),
  );
  const path = [
    ['M', x + a, y],
    ['L', x + w - b, y],
  ];
  if (b) path.push(['C', x + w - b + b * K, y, x + w, y + b - b * K, x + w, y + b]);
  path.push(['L', x + w, y + h - c]);
  if (c) path.push(['C', x + w, y + h - c + c * K, x + w - c + c * K, y + h, x + w - c, y + h]);
  path.push(['L', x + d, y + h]);
  if (d) path.push(['C', x + d - d * K, y + h, x, y + h - d + d * K, x, y + h - d]);
  path.push(['L', x, y + a]);
  if (a) path.push(['C', x, y + a - a * K, x + a - a * K, y, x + a, y]);
  path.push(['Z']);
  return path;
}

// Arco de `start` a `end` em voltas (0 = meio-dia, sentido horário), em pedaços de até 1/8 de volta.
function arcPath(cx, cy, r, start, end) {
  const steps = Math.max(1, Math.ceil(Math.abs(end - start) * 8));
  const at = (turn) => [Math.sin(turn * 2 * Math.PI), -Math.cos(turn * 2 * Math.PI)];
  const delta = (end - start) / steps;
  const k = (4 / 3) * Math.tan((delta * 2 * Math.PI) / 4) * r;
  const [sx, sy] = at(start);
  const path = [['M', cx + sx * r, cy + sy * r]];
  for (let i = 0; i < steps; i++) {
    const [ax, ay] = at(start + delta * i);
    const [bx, by] = at(start + delta * (i + 1));
    path.push([
      'C',
      cx + ax * r - ay * k,
      cy + ay * r + ax * k,
      cx + bx * r + by * k,
      cy + by * r - bx * k,
      cx + bx * r,
      cy + by * r,
    ]);
  }
  return path;
}

export function createPage() {
  const ops = [];
  const path = (d, style) => ops.push({ type: 'path', d, ...style });
  return {
    ops,
    path,
    rect: (x, y, w, h, { radius = 0, ...style }) => {
      if (w > 0 && h > 0) path(rectPath(x, y, w, h, radius), style);
    },
    line: (x1, y1, x2, y2, style) =>
      path(
        [
          ['M', x1, y1],
          ['L', x2, y2],
        ],
        style,
      ),
    polyline: (points, style) =>
      path(
        points.map(([x, y], i) => [i ? 'L' : 'M', x, y]),
        { cap: 'round', ...style },
      ),
    circle: (cx, cy, r, style) => path([...arcPath(cx, cy, r, 0, 1), ['Z']], style),
    arc: (cx, cy, r, start, end, style) => {
      if (end > start) path(arcPath(cx, cy, r, start, Math.min(end, start + 1)), { cap: 'round', ...style });
    },
    // `align`: 'left' (padrão), 'center' ou 'right', em relação a x. `middle`: y é o meio das
    // maiúsculas, em vez da linha de base. Devolve a largura escrita.
    text: (value, x, y, { size = 10, weight = 500, fill, align = 'left', spacing = 0, middle = false }) => {
      const text = pdfText(value);
      if (!text) return 0;
      const width = textWidth(text, size, weight, spacing);
      const left = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
      const baseline = middle ? y + capHeight(size, weight) / 2 : y;
      ops.push({ type: 'text', text, x: left, y: baseline, size, weight, fill, spacing });
      return width;
    },
  };
}
