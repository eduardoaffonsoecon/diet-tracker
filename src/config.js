// Configuração do Firebase Realtime Database.
// Pode ser sobrescrita por variáveis de ambiente (arquivo .env local ou painel da Vercel);
// sem elas, valem os valores abaixo.
export const FIREBASE_DATABASE_URL =
  import.meta.env.VITE_FIREBASE_DATABASE_URL || 'https://diet-tracker-eduardo-default-rtdb.firebaseio.com';

// Quem usar o mesmo ID (por exemplo, o nutricionista) vê os mesmos dados.
export const USER_ID = import.meta.env.VITE_USER_ID || 'eduardoaffonso';

// Aviso de atualização do app Android (lib/app-update.js): repositório do GitHub cujo último
// release traz o APK. A consulta é pública, sem chave e sem nenhum dado da pessoa.
export const UPDATE_REPO = import.meta.env.VITE_UPDATE_REPO || 'eduardoaffonsoecon/diet-tracker';

// Endereço consultado. A variável existe para os testes responderem no lugar do GitHub.
export const UPDATE_API_URL =
  import.meta.env.VITE_UPDATE_API_URL || `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`;
