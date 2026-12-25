// As fontes embutidas no PDF, buscadas só quando alguém abre a tela dele (ficam no cache offline).
import bold from './fonts/jakarta-700.ttf?url';
import extraBold from './fonts/jakarta-800.ttf?url';
import medium from './fonts/jakarta-500.ttf?url';

const FILES = { 500: medium, 700: bold, 800: extraBold };
let loading = null;

export function loadPdfFonts() {
  loading ??= Promise.all(
    Object.entries(FILES).map(async ([weight, url]) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Fonte ${weight} indisponível (${response.status})`);
      return [weight, await response.arrayBuffer()];
    }),
  ).then(Object.fromEntries);
  loading.catch(() => (loading = null)); // sem conexão agora: a próxima tentativa busca de novo
  return loading;
}
