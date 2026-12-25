// Telas cheias do diário de refeições (câmera e visualizador) e o aviso de "Desfazer", abertos de
// qualquer lugar do app.
//
// O estado fica aqui, fora dos componentes que as abrem, e quem desenha é o <MealOverlays />
// montado uma vez em main.jsx: a câmera não se perde quando o formulário é montado de novo, e o
// "Desfazer" continua na tela depois que o visualizador fecha.
import { mealTime } from '../../lib/meals.js';
import { mealStore } from './meal-store.js';

// Quanto tempo o "Desfazer" fica na tela.
export const MEAL_UNDO_MS = 9000;

let state = { capture: null, viewer: null, undo: null };
let sequence = 0;
let undoTimer = null;
const listeners = new Set();

// Quem estava com o foco ao abrir: é para lá que ele volta quando a tela fecha.
const opener = () => (typeof document === 'undefined' ? null : document.activeElement);

function set(patch) {
  state = { ...state, ...patch };
  for (const listener of [...listeners]) listener();
}

function stopUndoTimer() {
  clearTimeout(undoTimer);
  undoTimer = null;
}

function startUndoTimer(ms = MEAL_UNDO_MS) {
  stopUndoTimer();
  undoTimer = setTimeout(() => {
    undoTimer = null;
    set({ undo: null });
  }, ms);
}

export const mealOverlays = {
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: () => state,

  // Câmera para uma refeição do dia `date`.
  openCapture({ date }) {
    set({ capture: { id: ++sequence, date, opener: opener() } });
  },
  closeCapture() {
    if (state.capture) set({ capture: null });
  },

  // Visualizador, começando pela refeição `mealId`. O deslize e as setas passam pelas outras.
  openViewer({ mealId }) {
    set({ viewer: { id: ++sequence, mealId, opener: opener() } });
  },
  closeViewer() {
    if (state.viewer) set({ viewer: null });
  },

  // Exclui a refeição agora e oferece "Desfazer" por alguns segundos. Devolve true se excluiu.
  async remove(mealId) {
    const removed = await mealStore.remove(mealId);
    if (!removed) return false;
    // `text` é o que o aviso mostra (curto, cabe em 320 px); `spoken`, o que o leitor de tela diz.
    const spoken = `Foto das ${mealTime(removed.meta.id)} excluída`;
    set({ undo: { id: ++sequence, removed, text: 'Foto excluída', spoken } });
    startUndoTimer();
    return true;
  },
  // Devolve a refeição excluída por último. Devolve o id dela, ou null se não havia o que desfazer.
  async undoRemove() {
    const pending = state.undo;
    if (!pending) return null;
    stopUndoTimer();
    set({ undo: null });
    const restored = await mealStore.restore(pending.removed);
    return restored?.id ?? null;
  },
  dismissUndo() {
    stopUndoTimer();
    if (state.undo) set({ undo: null });
  },
  // O tempo para enquanto o ponteiro ou o foco estiverem no aviso.
  pauseUndo() {
    stopUndoTimer();
  },
  resumeUndo() {
    if (state.undo && !undoTimer) startUndoTimer(4000);
  },
};
