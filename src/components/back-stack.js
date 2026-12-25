// "Voltar" (botão ou gesto do Android, botão do navegador) sai da tela que estiver por cima: a
// câmera e as fotos em tela cheia, os diálogos, a página de Ajustes e o menu de Ajustes.
//
// Cada tela registrada tem a sua entrada no histórico, criada quando ela abre. O voltar consome uma
// entrada e chama o onBack da tela do topo; se a tela não fechou (só cancelou a contagem, por
// exemplo), a entrada é reposta. Quando uma tela fecha pela interface, a entrada dela é desfeita com
// history.go(). É uma entrada por tela, e não uma só reposta a cada voltar, porque o Chromium pode
// pular, no botão voltar, as entradas que a página cria sem um toque da pessoa.
//
// As mudanças no histórico são feitas no fim da volta atual do navegador: fechar uma tela e abrir
// outra no mesmo instante (visualizador -> câmera) não mexe no histórico.
//
// No app Android, o Capacitor volta no histórico da WebView quando há para onde voltar, então o
// mesmo mecanismo vale lá sem código nativo.
const stack = [];
const depthOf = (state) => state?.backDepth ?? 0;

let base = null; // profundidade da entrada em que o app abriu (recarregar no meio de uma tela)
let armed = 0; // quantas entradas daqui estão no histórico
let traveling = false; // um history.go() daqui ainda não chegou
let scheduled = false;

function sync() {
  scheduled = false;
  if (traveling) return; // o popstate que vem aí chama de novo
  if (armed < stack.length) {
    // Quem cuida da rolagem ao voltar é o app (o navegador traria a da entrada anterior).
    window.history.scrollRestoration = 'manual';
    while (armed < stack.length) {
      armed += 1;
      window.history.pushState({ ...(window.history.state ?? {}), backDepth: base + armed }, '');
    }
  } else if (armed > stack.length) {
    traveling = true;
    window.history.go(stack.length - armed);
  }
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(sync, 0);
}

function onPopState(event) {
  const before = armed;
  const depth = depthOf(event.state);
  if (depth < base) base = depth; // saiu das entradas de antes de recarregar
  armed = depth - base;
  if (traveling) traveling = false;
  else if (armed < before) stack.at(-1)?.();
  schedule();
}

// Registra a tela do topo. Devolve a função que a tira da pilha (chame ao desmontar).
export function pushBackHandler(onBack) {
  if (typeof window === 'undefined' || !window.history?.pushState) return () => {};
  if (base === null) {
    base = depthOf(window.history.state);
    window.addEventListener('popstate', onPopState);
  }
  stack.push(onBack);
  schedule();
  return () => {
    const index = stack.lastIndexOf(onBack);
    if (index >= 0) stack.splice(index, 1);
    schedule();
  };
}
