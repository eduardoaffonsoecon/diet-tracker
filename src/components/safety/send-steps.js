// Manda para fora do app as instruções do celular novo (um texto pronto, vindo da folha "Trocar de
// celular"): no app Android, pela folha de compartilhamento do sistema; no navegador, copia.
// Este módulo só conhece o compartilhamento: não lê registros, fotos nem o registro privado.
import { sharePlatform } from '../../lib/share-platform.js';
import { shareText } from '../../lib/share.js';

const platform = {
  ...sharePlatform,
  nativeShare: (options) => sharePlatform.nativeShare({ ...options, dialogTitle: 'Enviar instruções' }),
};

// No app Android o texto sai pela folha de compartilhamento; no navegador, é copiado.
export const sendsByShare = () => sharePlatform.isNative();

// Devolve 'shared', 'copied' ou 'cancelled' (a pessoa fechou a folha sem escolher um app).
export const sendSteps = ({ text, title }) => shareText({ text, title }, platform);
