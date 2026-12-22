// Valores do login nos testes de ponta a ponta, divididos entre o Firebase falso
// (mock-firebase.js), o build com login (playwright.config.js) e os testes (auth*.spec.js).

// Chave de API do build de teste. O servidor falso recusa qualquer outra.
export const API_KEY = 'chave-de-teste';

// Conta que já existe no Firebase Authentication falso. As regras do banco trancado
// (POST /__lock) liberam o UID dela, a menos que o teste peça outro.
export const ACCOUNT = { email: 'eduardo@exemplo.com', password: 'senha-de-teste-1', uid: 'uidEduardo0001' };

// Caminhos dos serviços de login dentro do servidor falso.
export const AUTH_PATH = '/identitytoolkit/v1';
export const TOKEN_PATH = '/securetoken/v1/token';
