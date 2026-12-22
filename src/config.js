// Configuração do Firebase Realtime Database.
// Pode ser sobrescrita por variáveis de ambiente (arquivo .env local ou painel da Vercel);
// sem elas, valem os valores abaixo.
export const FIREBASE_DATABASE_URL =
  import.meta.env.VITE_FIREBASE_DATABASE_URL || 'https://diet-tracker-eduardo-default-rtdb.firebaseio.com';

// Quem usar o mesmo ID (por exemplo, o nutricionista) vê os mesmos dados.
export const USER_ID = import.meta.env.VITE_USER_ID || 'eduardoaffonso';

// Login (Firebase Authentication, e-mail e senha, pela API REST). A chave de API web do Firebase
// identifica o projeto e não é um segredo: fica visível no código publicado, e quem protege os
// dados são as regras do banco. Vazia, o login fica desligado e o app funciona como antes,
// sem autenticação (veja "Login e proteção dos dados" no README).
//
// O valor padrão é o depois de `??`: é a chave do projeto, e com ela o login vem ligado em todos
// os builds. Uma variável VITE_FIREBASE_API_KEY definida e vazia desliga o login (os testes de
// ponta a ponta usam isso), por isso `??` e não `||`.
export const FIREBASE_API_KEY = import.meta.env.VITE_FIREBASE_API_KEY ?? 'AIzaSyDHLCwwgw1iBqVlq84Yq0HEWCv0Dk1jlyk';

// Endereços do Firebase Authentication. Só mudam nos testes, que apontam para um servidor falso.
export const FIREBASE_AUTH_URL = import.meta.env.VITE_FIREBASE_AUTH_URL || 'https://identitytoolkit.googleapis.com/v1';
export const FIREBASE_TOKEN_URL =
  import.meta.env.VITE_FIREBASE_TOKEN_URL || 'https://securetoken.googleapis.com/v1/token';

// Aviso de atualização do app Android (lib/app-update.js): repositório do GitHub ('dono/nome')
// cujo último release traz o APK. A consulta é pública, sem chave e sem nenhum dado da pessoa, e o
// download só é aberto se o endereço for de um release deste mesmo repositório.
export const UPDATE_REPO = import.meta.env.VITE_UPDATE_REPO || 'eduardoaffonsoecon/diet-tracker';

// Só para os testes: outro endereço no lugar de api.github.com/repos/{UPDATE_REPO}/releases/latest.
export const UPDATE_API_URL = import.meta.env.VITE_UPDATE_API_URL || '';

// Backup no Google Drive (fotos de progresso e registro privado; veja "Backup no Google Drive" no
// README). O ID de cliente OAuth da Web identifica o app para o Google e não é um segredo: fica
// visível no código publicado. Vazio, o backup fica desligado no site e no app Android, e nada
// fala com o Google: o app funciona como antes, e os Ajustes dizem o que falta configurar.
//
// O valor padrão é o depois de `??`: para ligar o backup em todos os builds, ponha o ID ali
// (algo como "1234567890-abc123.apps.googleusercontent.com"). Nunca ponha aqui a "chave secreta
// do cliente": o app não usa nenhuma.
export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';

// Endereços do Google. Só mudam nos testes, que apontam para um servidor falso. O token de acesso
// do Drive só é enviado para dentro de DRIVE_API_URL (lib/drive-api.js confere antes de cada pedido).
export const DRIVE_API_URL = import.meta.env.VITE_DRIVE_API_URL || 'https://www.googleapis.com';
export const GOOGLE_GSI_URL = import.meta.env.VITE_GOOGLE_GSI_URL || 'https://accounts.google.com/gsi/client';
