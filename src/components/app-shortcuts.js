import { useEffect, useRef } from 'react';

// Atalhos do ícone do app Android: tocar e segurar o ícone na tela inicial mostra "Registrar hoje",
// "Fotos de progresso" e "Relatório" (res/xml/shortcuts.xml; contrato em src/native/index.js). App.jsx chama
// este hook.
// - 'register' abre o Registrar de hoje; 'photo' faz o mesmo e deixa o cartão das fotos à vista;
//   'report' abre o Relatório.
// - O toque vale com o app fechado (o evento espera este hook existir) e com ele aberto.
// - Com o bloqueio do app ligado, a tela muda por baixo da cobertura: a pessoa só a vê depois de
//   confirmar a identidade.
// No site, nada disso acontece (isNativeApp() é false).
const PHOTOS_CARD = '[data-photos-card]';
const REVEAL_MS = 4000;
const TOUCHES = ['pointerdown', 'wheel', 'keydown'];

// Rola até o elemento assim que ele existir (o Registrar mostra uma silhueta enquanto carrega) e de
// novo enquanto a tela se acomoda (um cartão que entra acima dele o empurra para baixo). Para no
// primeiro toque da pessoa ou depois de `timeout`. Devolve a função que cancela.
function revealWhenReady(selector, timeout = REVEAL_MS) {
  const reveal = () => document.querySelector(selector)?.scrollIntoView({ block: 'center', behavior: 'instant' });
  const observer = new MutationObserver(reveal);
  const stop = () => {
    observer.disconnect();
    clearTimeout(timer);
    TOUCHES.forEach((type) => window.removeEventListener(type, stop, true));
  };
  const timer = setTimeout(stop, timeout);
  observer.observe(document.body, { childList: true, subtree: true });
  TOUCHES.forEach((type) => window.addEventListener(type, stop, { capture: true, passive: true }));
  reveal();
  return stop;
}

export function useAppShortcuts({ native, onRegister, onReport }) {
  const handlers = useRef({ onRegister, onReport });
  useEffect(() => {
    handlers.current = { onRegister, onReport };
  });

  useEffect(() => {
    let stopRevealing = () => {};
    const stopListening = native.onAppShortcut((target) => {
      stopRevealing();
      if (target === 'report') {
        handlers.current.onReport?.();
        return;
      }
      handlers.current.onRegister?.();
      if (target === 'photo') stopRevealing = revealWhenReady(PHOTOS_CARD);
    });
    return () => {
      stopListening();
      stopRevealing();
    };
  }, [native]);
}
