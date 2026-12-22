// Funções reais de compartilhamento usadas por lib/share.js: plugins Share e Filesystem do
// Capacitor no app Android; Web Share, download e área de transferência no navegador.
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isNativeApp } from '../native/index.js';

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('Não foi possível ler a imagem'));
    reader.readAsDataURL(blob);
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Copia o texto. Sem a API de área de transferência (ou se ela recusar), usa o método antigo,
// com uma caixa de texto temporária; o foco volta para onde estava.
export async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Tenta o método antigo abaixo.
    }
  }
  const previous = document.activeElement;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.append(area);
  area.select();
  const copied = document.execCommand?.('copy');
  area.remove();
  previous?.focus?.({ preventScroll: true });
  if (!copied) throw new Error('Não foi possível copiar o texto');
}

export const sharePlatform = {
  isNative: isNativeApp,
  async writeCacheFile(path, data) {
    const { uri } = await Filesystem.writeFile({ path, data, directory: Directory.Cache });
    return uri;
  },
  nativeShare: (options) => Share.share(options),
  toBase64: blobToBase64,
  toFile: (blob, name) => new File([blob], name, { type: blob.type || 'image/png' }),
  canShareFiles: (files) =>
    typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files }),
  webShare: (data) => navigator.share(data),
  download: downloadBlob,
  copyText,
};
