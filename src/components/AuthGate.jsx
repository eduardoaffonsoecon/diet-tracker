import { useEffect, useSyncExternalStore } from 'react';
import { auth } from '../cloud.js';
import { setCloudAuth } from '../native/index.js';
import LoginScreen from './LoginScreen.jsx';
import OwnerGate from './OwnerGate.jsx';

// Porta de entrada do app. Com o login ligado (há chave de API) e ninguém conectado, mostra a
// tela de login no lugar do app; os dados guardados no aparelho continuam lá, só ficam escondidos.
// Com o login desligado, o app abre direto, como sempre.
//
// Também mantém o app Android informado da sessão (setCloudAuth), ao abrir e a cada mudança, para
// que o código nativo consiga falar com o banco com o app fechado.
export default function AuthGate({ children }) {
  const state = useSyncExternalStore(auth.subscribe, auth.state);

  useEffect(() => {
    if (!auth.enabled) return undefined;
    const sync = () => setCloudAuth(auth.nativeSession());
    sync();
    return auth.subscribe(sync);
  }, []);

  if (!auth.enabled) return children;
  if (!state.user) return <LoginScreen auth={auth} notice={state.notice} />;
  // Outra conta: o app é montado de novo, do zero, e só depois de o banco aceitar essa conta.
  return (
    <OwnerGate key={state.user.uid} uid={state.user.uid}>
      {children}
    </OwnerGate>
  );
}
