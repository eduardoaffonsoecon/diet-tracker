// Aparência do app: escuro (o padrão), claro ou automático (segue o aparelho).
//
// É uma preferência do aparelho, não da conta: fica no localStorage e não vai para o Firebase. As cores
// de cada tema estão em theme.css (escuro) e light.css (claro); aqui só se escolhe qual vale, com
// data-theme no <html>. O index.html repete a leitura da preferência antes da primeira pintura, para o
// tema claro não piscar preto ao abrir.
export const THEME_KEY = 'diet-theme';
export const THEME_MODES = ['dark', 'light', 'auto'];
export const THEME_COLORS = { dark: '#000000', light: '#f8f6f1' }; // --color-ink de cada tema

const defaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

let memory = null; // vale quando o armazenamento está bloqueado (modo privado)

export function themeMode(storage = defaultStorage()) {
  try {
    const stored = storage?.getItem(THEME_KEY);
    if (THEME_MODES.includes(stored)) return stored;
  } catch {
    // segue para a memória
  }
  return memory ?? 'dark';
}

export const resolveTheme = (mode, prefersLight) => (mode === 'auto' ? (prefersLight ? 'light' : 'dark') : mode);

// Aplica o tema no documento e avisa `onChange` (o app Android ajusta os ícones das barras do sistema).
export function createThemeController({
  storage = defaultStorage(),
  doc = globalThis.document,
  media = globalThis.matchMedia?.('(prefers-color-scheme: light)'),
  onChange = () => {},
} = {}) {
  let covered = false;
  const apply = () => {
    const theme = resolveTheme(themeMode(storage), media?.matches ?? false);
    doc.documentElement.dataset.theme = theme;
    // Sob uma tela cheia preta (fotos), as barras do sistema seguem o preto, e não o tema.
    const bars = covered ? 'dark' : theme;
    doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[bars]);
    onChange(bars);
    return theme;
  };
  return {
    start() {
      media?.addEventListener?.('change', apply);
      return apply();
    },
    set(mode) {
      if (!THEME_MODES.includes(mode)) return apply();
      memory = mode;
      try {
        storage?.setItem(THEME_KEY, mode);
      } catch {
        // sem armazenamento: vale até fechar o app
      }
      return apply();
    },
    // Uma tela cheia preta abriu (true) ou a última fechou (false).
    cover(on) {
      if (covered === on) return;
      covered = on;
      apply();
    },
  };
}
