import { useCallback, useEffect, useState } from 'react';
import { auth, cloud } from '../cloud.js';
import { isAccessDenied } from '../lib/database.js';
import { claimDevice, readOwner } from '../lib/device-owner.js';
import { cx } from '../lib/cx.js';
import AppMark from './AppMark.jsx';
import { BUTTON } from './theme.js';
import { Card, Spinner } from './ui.jsx';

const NOT_THE_OWNER = {
  code: 'NOT_THE_OWNER',
  message: 'Esta conta não tem acesso aos dados deste aparelho. Entre com a conta de sempre.',
};

// Os dados guardados no aparelho são de quem entrou aqui primeiro (lib/device-owner.js). Quando entra
// outra conta, nada do app aparece até o banco dizer que ela tem acesso; recusada, volta ao login.
// Montado de novo a cada conta (a `key` é o UID, em AuthGate).
export default function OwnerGate({ uid, children }) {
  const [step, setStep] = useState(() => {
    const owner = readOwner();
    return owner === null || owner === uid ? 'open' : 'checking';
  });

  const check = useCallback(
    () =>
      cloud.request(['settings'], { json: true }).then(
        () => setStep('open'),
        (error) => (isAccessDenied(error) ? auth.signOut(NOT_THE_OWNER) : setStep('failed')),
      ),
    [],
  );

  useEffect(() => {
    if (step === 'open') claimDevice(uid);
    else if (step === 'checking') check();
  }, [step, uid, check]);

  if (step === 'open') return children;
  const failed = step === 'failed';
  return (
    <main data-owner-gate className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-5 p-4">
      <AppMark className="h-16 w-16" />
      <Card className="w-full text-center">
        <h1 className="text-lg font-bold text-zinc-50">
          {failed ? 'Não deu para conferir a conta' : 'Conferindo a conta'}
        </h1>
        <p role="status" className="mt-1 text-sm leading-snug text-zinc-300">
          {failed
            ? 'Este aparelho tem dados de outra conta. Conecte-se à internet para confirmar o acesso.'
            : 'Este aparelho tem dados de outra conta. Um instante…'}
        </p>
        {failed ? (
          <div className="mt-4 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => setStep('checking')}
              className={cx(BUTTON.primary, 'h-11 rounded-2xl px-4 text-sm font-bold')}
            >
              Tentar de novo
            </button>
            <button
              type="button"
              onClick={() => auth.signOut()}
              className={cx(BUTTON.secondary, 'h-11 rounded-2xl px-4 text-sm font-bold')}
            >
              Sair
            </button>
          </div>
        ) : (
          <span className="mt-4 flex justify-center text-gold-300">
            <Spinner />
          </span>
        )}
      </Card>
    </main>
  );
}
