import { useLayoutEffect, useState } from 'react';

const same = (a, b) => a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

// Onde está o item escolhido de uma lista (o descendente de `ref.current` que casa com `selector`),
// para um indicador deslizar até ele: { x, y, width, height } em relação ao contêiner, que precisa
// ser `relative`. Devolve null enquanto não mediu (ou sem item escolhido): até lá, quem usa mostra o
// item marcado do jeito de sempre. Mede de novo quando `value` muda e quando o contêiner ou os itens
// mudam de tamanho (texto ampliado, fonte que acabou de carregar, tela girada).
export function useSelectedBox(ref, selector, value) {
  const [box, setBox] = useState(null);

  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return undefined;
    const measure = () => {
      const el = container.querySelector(selector);
      const next = el && { x: el.offsetLeft, y: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
      setBox((current) => (same(current, next) ? current : (next ?? null)));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    for (const child of container.children) observer.observe(child);
    return () => observer.disconnect();
  }, [ref, selector, value]);

  return box;
}

// Estilo do indicador (absolute, no canto do contêiner) para cobrir a caixa medida.
export const boxStyle = (box) => ({ width: box.width, height: box.height, translate: `${box.x}px ${box.y}px` });
