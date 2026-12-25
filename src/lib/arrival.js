// De que lado a tela nova entra ao navegar (App.jsx): 'forward' quando ela fica à direita ou mais
// fundo que a atual (Registrar → Histórico → Relatório → Ajustes → uma página de Ajustes), 'back' no
// caminho contrário, e null quando nada mudou.
const VIEW_ORDER = { input: 0, history: 1, report: 2, settings: 3 };
const depth = ({ view, page = null }) => VIEW_ORDER[view] * 2 + (view === 'settings' && page ? 1 : 0);

export function arrivalSide(from, to) {
  if (from.view === to.view && (from.page ?? null) === (to.page ?? null)) return null;
  // De uma página de Ajustes direto para outra: segue em frente.
  return depth(to) >= depth(from) ? 'forward' : 'back';
}
