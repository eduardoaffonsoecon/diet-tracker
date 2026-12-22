// De quem são os dados guardados neste aparelho: o UID da primeira conta que entrou aqui.
//
// Sair da conta não apaga nada do aparelho (registros em cache, fotos, registro privado). Sem esta
// marca, qualquer conta criada na tela de login abriria tudo isso. Outra conta só entra se o banco
// a aceitar (components/OwnerGate.jsx): quem manda são as regras publicadas pelo dono.
export const OWNER_KEY = 'diet-owner-uid';

export function readOwner(storage = globalThis.localStorage) {
  try {
    return storage.getItem(OWNER_KEY) || null;
  } catch {
    return null;
  }
}

export function claimDevice(uid, storage = globalThis.localStorage) {
  try {
    storage.setItem(OWNER_KEY, uid);
  } catch {
    // Sem armazenamento, também não há dados guardados para proteger.
  }
}
