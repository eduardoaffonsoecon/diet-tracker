// Autorização do Google Drive no app Android: a parte pura da ponte (sem o Capacitor), usada por
// authorizeDrive em ./index.js.
//
// O token de acesso não volta no resultado do plugin: no app de depuração o Capacitor escreve o
// resultado de cada chamada no console do WebView, e um token ali ficaria no log do aparelho. Em
// vez disso, a interface abre um "canal" de uso único (uma função com nome sorteado em window), o
// app Android entrega o token chamando essa função, e o resultado do plugin traz só o status.

export const DRIVE_AUTH_STATUSES = [
  'granted',
  'needs_consent',
  'cancelled',
  'denied',
  'unavailable',
  'offline',
  'misconfigured',
  'error',
];

// O nome que o app Android aceita para o canal (DriveAuthLogic.kt confere o mesmo formato).
export const TOKEN_CHANNEL_PATTERN = /^__dietDriveToken_[0-9a-f]{32}$/;

const randomHex = () => {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

// Abre o canal em `win`. { name, take(), close() }: `take` devolve o token entregue (uma vez só)
// e `close` remove a função de window.
export function openTokenChannel(win, random = randomHex) {
  const name = `__dietDriveToken_${random()}`;
  let token = null;
  Object.defineProperty(win, name, {
    configurable: true,
    enumerable: false,
    writable: false,
    value: (value) => {
      if (typeof value === 'string' && value) token = value;
    },
  });
  return {
    name,
    take() {
      const taken = token;
      token = null;
      return taken;
    },
    close() {
      token = null;
      delete win[name];
    },
  };
}

// O resultado de authorizeDrive: { status, accessToken }. O token só acompanha 'granted'; um
// 'granted' sem token (o canal não recebeu nada) vira 'error'.
export function normalizeDriveAuth(status, token) {
  const known = DRIVE_AUTH_STATUSES.includes(status) ? status : 'error';
  if (known !== 'granted') return { status: known, accessToken: null };
  return typeof token === 'string' && token
    ? { status: 'granted', accessToken: token }
    : { status: 'error', accessToken: null };
}
