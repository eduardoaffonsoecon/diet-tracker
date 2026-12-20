import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import { reactRefresh } from 'eslint-plugin-react-refresh';
import globals from 'globals';

export default defineConfig([
  globalIgnores(['dist', 'dist-e2e*', 'test-results', 'playwright-report', '.claude', 'android']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  {
    // Código do app: roda no navegador.
    files: ['src/**/*.{js,jsx}'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite()],
    languageOptions: { globals: globals.browser },
  },
  {
    // Configurações, scripts, testes unitários (node --test) e testes E2E rodam no Node.
    files: ['*.config.js', 'src/**/*.test.js', 'tests/**/*.js', 'scripts/**/*.js'],
    languageOptions: { globals: globals.node },
  },
  {
    // Nos testes E2E, o código passado a page.evaluate roda no navegador.
    files: ['tests/e2e/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
]);
