// Contagem animada de um número (components/CountUp.jsx).

const easeOut = (t) => 1 - (1 - t) ** 3;

// O valor a mostrar em `progress` (0 a 1) do caminho de `start` até `end`, arredondado em `decimals`
// casas. Devolve null quando a contagem terminou (dali em diante vale o texto do valor final).
// Desacelera no fim e nunca passa do destino, nem na subida nem na descida.
export function countFrame(start, end, progress, decimals = 0) {
  if (!(progress < 1)) return null;
  const scale = 10 ** decimals;
  const current = start + (end - start) * easeOut(Math.max(progress, 0));
  return Math.round(current * scale) / scale;
}
