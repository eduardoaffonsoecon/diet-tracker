// "Voltar" (botão ou gesto do Android, botão do navegador) fecha a tela cheia que estiver por
// cima, em vez de sair do app.
//
// Enquanto houver alguma tela aberta, existe uma entrada a mais no histórico (a "sentinela").
// O voltar consome essa entrada e chama o onBack da tela do topo; se depois disso ainda houver
// tela aberta (outra por baixo, ou a mesma, que só cancelou a contagem), a sentinela é reposta.
// Quando a última tela fecha pela interface, a sentinela é desfeita com history.back().
//
// As mudanças no histórico são feitas no fim da volta atual do navegador: fechar uma tela e abrir
// outra no mesmo instante (visualizador -> câmera) não mexe no histórico.
//
// No app Android, o Capacitor volta no histórico da WebView quando há para onde voltar, então o
// mesmo mecanismo vale lá sem código nativo.
const stack = [];
let armed = false; // a sentinela está no histórico
let ignored = 0; // popstates provocados pelo history.back() daqui
let scheduled = false;
let listening = false;

function sync() {
  scheduled = false;
  if (stack.length > 0 && !armed) {
    armed = true;
    window.history.pushState({ ...(window.history.state ?? {}), photoOverlay: true }, '');
  } else if (stack.length === 0 && armed) {
    armed = false;
    ignored += 1;
    window.history.back();
  }
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(sync, 0);
}

function onPopState() {
  if (ignored > 0) {
    ignored -= 1;
    return;
  }
  if (!armed) return; // navegação que não é daqui
  armed = false;
  stack[stack.length - 1]?.();
  schedule();
}

// Registra a tela do topo. Devolve a função que a tira da pilha (chame ao desmontar).
export function pushBackHandler(onBack) {
  if (typeof window === 'undefined' || !window.history?.pushState) return () => {};
  if (!listening) {
    listening = true;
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
