// Telas cheias das fotos (câmera, visualizador e guia das poses), abertas de qualquer lugar do app.
//
// O estado fica aqui, fora dos componentes que as abrem, e quem desenha é o <PhotoOverlays />
// montado uma vez em main.jsx: assim a câmera não se perde quando o formulário é montado de novo
// (ao salvar o dia, ou quando o app volta para a tela depois do pedido de permissão da câmera).
let state = { capture: null, viewer: null, guide: null };
let sequence = 0;
const listeners = new Set();

function set(patch) {
  state = { ...state, ...patch };
  for (const listener of [...listeners]) listener();
}

export const photoOverlays = {
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: () => state,

  // Câmera para a foto de um dia e de uma pose ('front' | 'side').
  openCapture({ date, pose }) {
    set({ capture: { id: ++sequence, date, pose } });
  },
  closeCapture() {
    if (state.capture) set({ capture: null });
  },

  // Visualizador. `browse`: as setas e o deslize passam pelos outros dias com foto daquela pose.
  openViewer({ date, pose, browse = false }) {
    set({ viewer: { id: ++sequence, date, pose, browse } });
  },
  closeViewer() {
    if (state.viewer) set({ viewer: null });
  },

  // Guia das poses e dicas. `pose` destaca uma das duas.
  openGuide({ pose = null } = {}) {
    set({ guide: { id: ++sequence, pose } });
  },
  closeGuide() {
    if (state.guide) set({ guide: null });
  },
};
