// Entrada animada de uma tela (App.jsx): a nova chega do lado para onde a pessoa foi, com um
// deslize curto e a opacidade subindo. É a Web Animations API (só transform e opacity, compostos
// fora da thread principal), e não uma classe: nada precisa ser montado de novo para a animação
// repetir, e o elemento volta ao estado normal assim que ela termina.
const FRAMES = {
  forward: [
    { opacity: 0, transform: 'translateX(18px)' },
    { opacity: 1, transform: 'none' },
  ],
  back: [
    { opacity: 0, transform: 'translateX(-18px)' },
    { opacity: 1, transform: 'none' },
  ],
  // Sem lado (o app acabou de abrir): sobe de leve.
  rise: [
    { opacity: 0, transform: 'translateY(8px)' },
    { opacity: 1, transform: 'none' },
  ],
};
const TIMING = { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };

const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

let running = 0;

// Anima a entrada de `el` vindo de `side` ('forward', 'back' ou 'rise') e devolve a função que a
// cancela. Com "reduzir movimento" (ou sem a API), não faz nada.
// Enquanto a animação corre, o #root corta o que passar da lateral: o deslize para a direita não
// vira rolagem horizontal da página.
export function arrive(el, side, doc = globalThis.document) {
  if (!el?.animate || reducedMotion()) return () => {};
  const shell = doc.getElementById('root');
  const animation = el.animate(FRAMES[side] ?? FRAMES.rise, TIMING);
  running += 1;
  if (shell) shell.style.overflowX = 'clip';
  const release = () => {
    running -= 1;
    if (running === 0 && shell) shell.style.overflowX = '';
  };
  animation.finished.then(release, release);
  return () => animation.cancel();
}
