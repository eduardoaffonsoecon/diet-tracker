// Nome e marca do app. A marca é o monograma "Á": a letra em ouro e o acento em marfim, sobre preto.
// O mesmo desenho está em assets/icon.svg, de onde saem os ícones do site e do app Android
// (scripts/generate-icons.js); brand.test.js confere que os dois continuam iguais.
//
// O nome mudou de "Diet Tracker" para "Áureo". Os identificadores técnicos continuam os antigos de
// propósito (appId do Android, BACKUP_APP e nomes de arquivo): trocá-los faria o Android tratar o
// app como outro e os backups já feitos deixariam de abrir.
export const APP_NAME = 'Áureo';

// Em um quadro de 512 × 512, já com o deslocamento que centraliza a letra com o acento.
export const MARK_SIZE = 512;
export const MARK_OFFSET_Y = 22;
export const MARK_BACKGROUND = '#0a0a0a';
export const MARK_ACCENT = '#fff6d6';
export const MARK_GRADIENT = {
  from: [110, 90],
  to: [400, 420],
  stops: [
    [0, '#f8e7a0'],
    [0.55, '#d9b23c'],
    [1, '#a47c1b'],
  ],
};
// Traços de pontas redondas: as duas pernas, a barra e o acento.
export const MARK_STROKES = [
  {
    points: [
      [140, 396],
      [256, 136],
      [372, 396],
    ],
    width: 46,
  },
  {
    points: [
      [192, 308],
      [320, 308],
    ],
    width: 40,
  },
  {
    points: [
      [292, 92],
      [334, 50],
    ],
    width: 34,
    accent: true,
  },
];

// Os pontos de um traço como o atributo `d` de um <path>.
export const strokePath = ({ points }) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
