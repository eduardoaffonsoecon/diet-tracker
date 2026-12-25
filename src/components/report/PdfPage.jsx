import { memo } from 'react';
import { PAGE_HEIGHT, PAGE_WIDTH } from '../../lib/pdf/page.js';

const path = (d) => d.map(([name, ...args]) => name + args.map((n) => Math.round(n * 100) / 100).join(' ')).join('');

// Uma página do PDF na tela: os mesmos desenhos do arquivo (lib/pdf/page.js), em SVG. O papel é sempre
// branco, também no tema escuro. As letras saem sem kerning, como no arquivo.
function PdfPage({ page, label, className }) {
  return (
    <svg
      viewBox={`0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}`}
      role="img"
      aria-label={label}
      className={className}
      style={{ fontFamily: '"Plus Jakarta Sans Variable", sans-serif', fontKerning: 'none', forcedColorAdjust: 'none' }}
    >
      <rect width={PAGE_WIDTH} height={PAGE_HEIGHT} fill="#ffffff" />
      {page.ops.map((op, i) =>
        op.type === 'text' ? (
          <text
            key={i}
            x={op.x}
            y={op.y}
            fontSize={op.size}
            fontWeight={op.weight}
            fill={op.fill}
            letterSpacing={op.spacing || undefined}
          >
            {op.text}
          </text>
        ) : (
          <path
            key={i}
            d={path(op.d)}
            fill={op.fill ?? 'none'}
            stroke={op.stroke}
            strokeWidth={op.stroke && (op.width ?? 1)}
            strokeDasharray={op.dash?.join(' ')}
            strokeLinecap={op.cap}
            strokeLinejoin={op.cap}
          />
        ),
      )}
    </svg>
  );
}

export default memo(PdfPage);
