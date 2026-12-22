import { useId } from 'react';
import {
  MARK_ACCENT,
  MARK_BACKGROUND,
  MARK_GRADIENT,
  MARK_OFFSET_Y,
  MARK_SIZE,
  MARK_STROKES,
  strokePath,
} from '../lib/brand.js';

// O monograma "Á" do ícone (lib/brand.js). `tile` desenha também o quadrado preto arredondado.
export default function BrandGlyph({ className, tile = false }) {
  const gradientId = `mark-gold-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { from, to, stops } = MARK_GRADIENT;
  return (
    <svg viewBox={`0 0 ${MARK_SIZE} ${MARK_SIZE}`} className={className} aria-hidden focusable="false">
      <defs>
        <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]}>
          {stops.map(([offset, color]) => (
            <stop key={offset} offset={offset} stopColor={color} />
          ))}
        </linearGradient>
      </defs>
      {tile && <rect width={MARK_SIZE} height={MARK_SIZE} rx="116" fill={MARK_BACKGROUND} />}
      <g transform={`translate(0 ${MARK_OFFSET_Y})`} fill="none" strokeLinecap="round" strokeLinejoin="round">
        {MARK_STROKES.map((stroke) => (
          <path
            key={stroke.width}
            d={strokePath(stroke)}
            stroke={stroke.accent ? MARK_ACCENT : `url(#${gradientId})`}
            strokeWidth={stroke.width}
          />
        ))}
      </g>
    </svg>
  );
}
