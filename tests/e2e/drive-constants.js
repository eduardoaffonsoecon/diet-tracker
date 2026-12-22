// Valores do backup no Google Drive nos testes de ponta a ponta, divididos entre o servidor falso
// (mock-firebase.js, com o Drive de mock-drive.js), o build com o backup ligado
// (playwright.config.js) e os testes (drive*.spec.js). Nenhum teste fala com o Google de verdade.

// ID de cliente OAuth do build de teste. O Google Identity Services falso recusa qualquer outro.
export const CLIENT_ID = 'cliente-de-teste.apps.googleusercontent.com';

// O escopo que o app pede: só a pasta oculta do app.
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

// Caminhos dentro do servidor falso: a API do Drive (no lugar de https://www.googleapis.com), o
// script do Google Identity Services (no lugar de https://accounts.google.com/gsi/client) e o
// pedido de token que esse script (e o app Android simulado) faz.
export const DRIVE_PATH = '/google-drive';
export const GSI_PATH = '/google-gsi/client';
export const GSI_TOKEN_PATH = '/google-gsi/token';
