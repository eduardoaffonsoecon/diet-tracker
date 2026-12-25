const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// Troca de tema sem piscar: o navegador guarda a imagem da tela, `apply` troca o tema e as duas
// imagens se fundem (View Transitions; a duração está em index.css). Sem a API, ou com "reduzir
// movimento", a troca é imediata. `apply` é sempre chamada, uma vez só.
export function switchTheme(apply, doc = globalThis.document) {
  if (typeof doc?.startViewTransition !== 'function' || reducedMotion()) {
    apply();
    return;
  }
  const root = doc.documentElement;
  root.dataset.themeSwitch = '';
  const done = () => delete root.dataset.themeSwitch;
  try {
    doc.startViewTransition(apply).finished.then(done, done);
  } catch {
    done();
    apply();
  }
}
