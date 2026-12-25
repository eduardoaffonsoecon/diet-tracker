import { ChevronRight, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { tap } from '../../lib/haptics.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import DrivePlace from '../DrivePlace.jsx';
import { RowIcon, RowText, pressableRow } from '../settings-ui.jsx';
import { mealStore, useMeals } from './meal-store.js';
import { describeUsage } from './meals-usage.js';

// Linha "Apagar fotos de refeições" dos Ajustes: apaga só o diário de refeições deste aparelho (as
// fotos de progresso continuam), depois de uma confirmação. Sem refeições, a linha não aparece.
export default function MealsClearRow() {
  const meals = useMeals();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const clear = async () => {
    setBusy(true);
    try {
      const removed = await mealStore.clear();
      tap();
      setMessage(`${removed} ${removed === 1 ? 'foto de refeição apagada' : 'fotos de refeições apagadas'}`);
    } catch {
      setMessage('Não foi possível apagar as fotos de refeições.');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  const count = meals.count;
  const what =
    count === 1
      ? 'A foto do diário de refeições será apagada'
      : `As ${count} fotos do diário de refeições serão apagadas`;

  return (
    <>
      {count > 0 && (
        <button type="button" onClick={() => setConfirming(true)} className={pressableRow} data-meals-clear>
          <RowIcon Icon={Trash2} className="bg-rose-400/10 text-rose-300 ring-1 ring-inset ring-rose-400/15" />
          <RowText title="Apagar fotos de refeições" hint={describeUsage(meals)} hintId="meals-usage" />
          <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
        </button>
      )}
      {/* Sempre montada, e fora do cartão (para não virar mais uma linha dele): anuncia o resultado
          depois que a linha some. */}
      {createPortal(
        <p aria-live="polite" aria-atomic="true" className="sr-only" data-meals-clear-status>
          {message}
        </p>,
        document.body,
      )}
      <ConfirmDialog
        open={confirming}
        title="Apagar as fotos de refeições?"
        description={
          <DrivePlace
            off={`${what} deste aparelho. As fotos de progresso continuam. Não dá para desfazer.`}
            on={`${what} deste aparelho e da cópia no seu Google Drive. As fotos de progresso continuam. Não dá para desfazer.`}
          />
        }
        Icon={Trash2}
        iconClass="bg-rose-400/15 text-rose-300"
        confirmLabel="Apagar"
        busyLabel="Apagando…"
        busy={busy}
        onConfirm={clear}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
