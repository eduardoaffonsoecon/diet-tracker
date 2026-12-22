import { useId } from 'react';
import { cx } from '../../lib/cx.js';
import { BRAND, tone } from '../theme.js';
import { POSE_VIEWBOX, posePaths } from './pose-shapes.js';

// Dourado da marca, do claro (cabeça) ao ouro velho (pés). gold-200 não está em BRAND.
const GOLD_SOFT = '#f6da8e';

const { width: W, height: H } = POSE_VIEWBOX;

// Manequim de uma pose ('front' | 'side'), desenhado como uma silhueta só: preenchimento dourado
// translúcido e um fio dourado no contorno. As formas (pose-shapes.js) se sobrepõem; as máscaras
// juntam tudo numa silhueta e abrem um vão em volta da camada da frente (o braço, de lado).
//
//   fill       opacidade do preenchimento (0 a 1)
//   rim        espessura do contorno, em unidades do desenho (o quadro tem 200 × 400)
//   className  tamanho: a figura ocupa a altura disponível e mantém a proporção 1:2
//
// É decorativa (aria-hidden): quem usa dá o nome da pose em texto.
export default function PoseFigure({ pose, fill = 0.2, rim = 1.6, className }) {
  const id = `pose-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const layers = posePaths(pose);
  const gap = 4;
  const draw = (paths) => paths.map((d, i) => <path key={i} d={d} />);
  const maskProps = { maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: W, height: H };

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={cx('block aspect-[1/2] h-full max-h-full w-auto', className)}
      aria-hidden
      focusable="false"
      data-pose-figure={pose}
    >
      <defs>
        <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={tone(GOLD_SOFT)} />
          <stop offset="0.55" stopColor={tone(BRAND.gold)} />
          <stop offset="1" stopColor={BRAND.goldDark} />
        </linearGradient>
        {layers.map((layer, i) => {
          const above = layers.slice(i + 1).flat();
          const cut = above.length > 0 && (
            <g fill="#000" stroke="#000" strokeWidth={gap * 2} strokeLinejoin="round">
              {draw(above)}
            </g>
          );
          return (
            <g key={i}>
              <mask id={`${id}-fill-${i}`} {...maskProps}>
                <g fill="#fff">{draw(layer)}</g>
                {cut}
              </mask>
              {/* Só o fio de fora: as formas engordadas pelo traço, menos as próprias formas. */}
              <mask id={`${id}-rim-${i}`} {...maskProps}>
                <g fill="#fff" stroke="#fff" strokeWidth={rim * 2} strokeLinejoin="round">
                  {draw(layer)}
                </g>
                <g fill="#000">{draw(layer)}</g>
                {cut}
              </mask>
            </g>
          );
        })}
      </defs>
      {layers.map((_, i) => (
        <g key={i} fill={`url(#${id}-gold)`}>
          {fill > 0 && <rect width={W} height={H} opacity={fill} mask={`url(#${id}-fill-${i})`} />}
          {rim > 0 && <rect width={W} height={H} mask={`url(#${id}-rim-${i})`} />}
        </g>
      ))}
    </svg>
  );
}
