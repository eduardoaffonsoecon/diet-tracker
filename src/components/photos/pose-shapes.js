// Geometria dos manequins das poses (frente e lado), em um quadro de 200 × 400.
//
// Cada figura é feita de formas arredondadas simples: elipses (cabeça, mãos, pés), "membros"
// (cápsulas que afinam de uma ponta à outra: braços e pernas) e alguns contornos suaves (tronco).
// As formas de uma camada se sobrepõem e são desenhadas como uma silhueta só (PoseFigure.jsx);
// uma segunda camada fica na frente da primeira, com um vão em volta (o braço, na vista de lado).
//
// Sem gênero: ombros e quadris com larguras próximas, sem cintura marcada.

export const POSE_VIEWBOX = { width: 200, height: 400 };
// Onde ficam o topo da cabeça e a sola dos pés (as linhas-guia da câmera usam estes valores).
export const POSE_HEAD_TOP = 16;
export const POSE_FEET = 388;

const n = (value) => Math.round(value * 100) / 100;

const ellipse = (cx, cy, rx, ry, rotate = 0) => ({ type: 'ellipse', cx, cy, rx, ry, rotate });
const limb = (x1, y1, r1, x2, y2, r2) => ({ type: 'limb', x1, y1, r1, x2, y2, r2 });
const outline = (d) => ({ type: 'path', d });

// Espelha uma forma em torno do eixo vertical do quadro (x = 100).
function mirror(shape) {
  if (shape.type === 'ellipse') return { ...shape, cx: 200 - shape.cx, rotate: -shape.rotate };
  if (shape.type === 'limb') return { ...shape, x1: 200 - shape.x1, x2: 200 - shape.x2 };
  throw new Error('só elipses e membros são espelhados');
}
const both = (shapes) => [...shapes, ...shapes.map(mirror)];

// De frente: em pé, pés na largura dos ombros, braços um pouco afastados do corpo.
const FRONT = [
  [
    ellipse(100, 42, 21, 26), // cabeça
    limb(100, 62, 10, 100, 84, 11.5), // pescoço
    // Tronco: ombros arredondados, leve afunilamento até a cintura, quadril suave.
    outline(
      'M74 82 Q100 76 126 82 Q142 86 144 104 L136 160 Q134 178 138 196 Q140 216 124 221 Q100 227 76 221 Q60 216 62 196 Q66 178 64 160 L56 104 Q58 86 74 82 Z',
    ),
    ...both([
      ellipse(56, 100, 14, 15), // ombro
      limb(53, 104, 12, 38, 160, 10.5), // braço
      limb(38, 160, 10.5, 28, 212, 8.5), // antebraço
      ellipse(26, 227, 8.5, 12.5, 10), // mão
      limb(82, 214, 19.5, 72, 292, 14.5), // coxa
      limb(72, 292, 14.5, 65, 364, 10), // perna
      ellipse(62, 380, 13, 8.5, -8), // pé
    ]),
  ],
];

// De lado: perfil voltado para a direita, braço relaxado ao longo do corpo, olhando para a frente.
const SIDE = [
  [
    ellipse(98, 41, 23, 25.5), // crânio
    ellipse(107, 51, 15, 16), // rosto e queixo, à frente do crânio
    ellipse(122, 48, 4.5, 5), // nariz: mostra para onde a pessoa olha
    limb(96, 62, 10.5, 94, 86, 11.5), // pescoço
    // Tronco de perfil: peito à direita; costas, lombar e glúteo à esquerda.
    outline(
      'M86 82 Q98 76 110 84 Q128 96 128 122 Q128 150 122 172 Q124 196 120 212 Q104 226 88 220 Q66 212 72 188 Q78 172 80 160 Q70 130 72 106 Q74 88 86 82 Z',
    ),
    limb(98, 214, 22, 100, 292, 15), // coxa
    limb(100, 292, 15, 96, 364, 10.5), // perna
    ellipse(93, 322, 13.5, 26, 4), // panturrilha
    limb(92, 379, 9, 130, 382, 6.5), // pé, apontando para a frente
  ],
  [
    ellipse(97, 102, 14.5, 15.5), // ombro
    limb(97, 106, 12.5, 99, 162, 10.5), // braço
    limb(99, 162, 10.5, 106, 212, 8.5), // antebraço, levemente à frente
    ellipse(108, 227, 8.5, 12.5, -12), // mão
  ],
];

export const POSE_SHAPES = { front: FRONT, side: SIDE };

// Cápsula entre dois círculos de raios diferentes: os dois arcos e as tangentes externas.
function limbPath({ x1, y1, r1, x2, y2, r2 }) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);
  const ux = dx / length;
  const uy = dy / length;
  // Normal (à esquerda de quem vai de 1 para 2, com o y para baixo).
  const nx = -uy;
  const ny = ux;
  const sin = Math.max(-1, Math.min(1, (r1 - r2) / length));
  const cos = Math.sqrt(1 - sin * sin);
  const point = (x, y, r, side) => [n(x + r * (sin * ux + side * cos * nx)), n(y + r * (sin * uy + side * cos * ny))];
  const a1 = point(x1, y1, r1, 1);
  const a2 = point(x2, y2, r2, 1);
  const b2 = point(x2, y2, r2, -1);
  const b1 = point(x1, y1, r1, -1);
  // O arco da ponta maior passa de 180°.
  const large1 = sin > 0 ? 1 : 0;
  const large2 = sin < 0 ? 1 : 0;
  return `M${a1} L${a2} A${n(r2)} ${n(r2)} 0 ${large2} 0 ${b2} L${b1} A${n(r1)} ${n(r1)} 0 ${large1} 0 ${a1} Z`;
}

function ellipsePath({ cx, cy, rx, ry, rotate }) {
  const angle = (rotate * Math.PI) / 180;
  const dx = n(rx * Math.cos(angle));
  const dy = n(rx * Math.sin(angle));
  const arc = `A${rx} ${ry} ${rotate} 1 0`;
  return `M${n(cx - dx)} ${n(cy - dy)} ${arc} ${n(cx + dx)} ${n(cy + dy)} ${arc} ${n(cx - dx)} ${n(cy - dy)} Z`;
}

export function shapePath(shape) {
  if (shape.type === 'ellipse') return ellipsePath(shape);
  if (shape.type === 'limb') return limbPath(shape);
  return shape.d;
}

// Camadas da pose, cada uma como uma lista de atributos "d" de <path>.
export const posePaths = (pose) => POSE_SHAPES[pose].map((layer) => layer.map(shapePath));
