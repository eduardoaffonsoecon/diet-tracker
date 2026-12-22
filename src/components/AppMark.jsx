import { cx } from '../lib/cx.js';
import BrandGlyph from './BrandGlyph.jsx';

// Marca do app em tamanho grande: o monograma do ícone sobre preto, com um halo dourado. Usada nas
// telas de login e de bloqueio; o cabeçalho do app tem a versão pequena (App.jsx).
export default function AppMark({ className }) {
  return (
    <span
      className={cx(
        'relative grid shrink-0 place-items-center rounded-3xl bg-[#0a0a0a] shadow-[0_0_60px_-12px] shadow-gold-400/55 ring-1 ring-inset ring-gold-400/30',
        className,
      )}
    >
      <BrandGlyph className="h-full w-full" />
    </span>
  );
}
