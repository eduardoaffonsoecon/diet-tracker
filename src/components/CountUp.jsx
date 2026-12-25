import { useLayoutEffect, useRef } from 'react';
import { cx } from '../lib/cx.js';
import { countFrame } from '../lib/count-up.js';

const DURATION = 350;
const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// O último valor mostrado de cada número com `id`: quem volta à tela com o mesmo valor não conta de
// novo, e quem volta com outro conta do antigo até o novo.
const shown = new Map();

const onScreen = (el) => {
  const rect = el.getBoundingClientRect();
  return rect.bottom > 0 && rect.top < window.innerHeight;
};

// Número que conta até o valor na primeira vez que aparece (e, quando o valor muda, do antigo até o
// novo), em 350 ms. O texto do documento é sempre o valor final, para os leitores de tela e para os
// testes; enquanto conta, ele fica transparente e o número em movimento é desenhado por cima, pelo
// CSS (.count-up, em index.css), no mesmo espaço: nada muda de tamanho nem de lugar.
// Fora da tela, espera entrar nela para contar. Com "reduzir movimento", mostra só o valor final.
//
// `decimals`: casas depois da vírgula (1 para o peso); `fixed` mantém as casas mesmo quando são zero.
// `from`: de onde parte na primeira vez. `id`: identifica o número entre montagens
// ("steps:2026-12-25"); sem ele, conta a cada montagem. `align="end"`: número alinhado à direita.
export default function CountUp({ value, decimals = 0, fixed = false, from = 0, id, align, className }) {
  const ref = useRef(null);
  const last = useRef(null);
  const digits = { minimumFractionDigits: fixed ? decimals : 0, maximumFractionDigits: decimals };

  useLayoutEffect(() => {
    const el = ref.current;
    const start = last.current ?? (id !== undefined && shown.has(id) ? shown.get(id) : from);
    last.current = value;
    // Só fica como "já mostrado" o número que foi visto: fora da tela, ele ainda vai contar.
    const seen = () => id !== undefined && shown.set(id, value);
    if (!Number.isFinite(value) || !Number.isFinite(start) || start === value || reducedMotion()) {
      seen();
      return undefined;
    }

    const text = (n) => n.toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    let frame = 0;
    let observer = null;
    const run = () => {
      seen();
      const began = performance.now();
      const tick = (now) => {
        const current = countFrame(start, value, (now - began) / DURATION, decimals);
        if (current === null) {
          delete el.dataset.count;
          return;
        }
        el.dataset.count = text(current);
        frame = requestAnimationFrame(tick);
      };
      tick(began);
    };

    if (onScreen(el) || typeof IntersectionObserver !== 'function') run();
    else {
      // Fora da tela: fica no valor de partida e conta quando aparecer.
      el.dataset.count = text(start);
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        run();
      });
      observer.observe(el);
    }
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      delete el.dataset.count;
    };
  }, [value, id, from, decimals]);

  return (
    <span ref={ref} className={cx('count-up', className)} data-align={align}>
      <span>{Number.isFinite(value) ? value.toLocaleString('pt-BR', digits) : value}</span>
    </span>
  );
}
