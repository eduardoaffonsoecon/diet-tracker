import { isNativeApp, setSystemBars } from './native/index.js';
import { createThemeController } from './lib/theme-mode.js';

// O tema deste aparelho, ligado às barras do sistema no app Android.
export const themeControl = createThemeController({
  onChange: (theme) => {
    if (isNativeApp()) setSystemBars(theme);
  },
});
