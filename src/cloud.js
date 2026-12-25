// Login e banco do app: uma instância de cada, dividida por toda a interface.
//
// `auth` é o login (lib/auth.js); sem chave de API (config.js) ele fica desligado (auth.enabled
// falso) e o app funciona sem autenticação, como antes. `cloud` é o cliente do banco
// (lib/database.js), o único que monta os endereços do Firebase e que põe o token do login neles;
// os stores de App.jsx usam este mesmo cliente.
import { FIREBASE_API_KEY, FIREBASE_AUTH_URL, FIREBASE_DATABASE_URL, FIREBASE_TOKEN_URL, USER_ID } from './config.js';
import { createAuth } from './lib/auth.js';
import { createBankCheck } from './lib/bank-check.js';
import { createDatabase } from './lib/database.js';

export const auth = createAuth({ apiKey: FIREBASE_API_KEY, authUrl: FIREBASE_AUTH_URL, tokenUrl: FIREBASE_TOKEN_URL });

export const cloud = createDatabase({ baseUrl: FIREBASE_DATABASE_URL, userId: USER_ID, auth });

// O banco está aberto ou protegido? A última resposta fica guardada no aparelho (lib/bank-check.js).
export const bankCheck = createBankCheck({ probe: cloud.checkOpen });
