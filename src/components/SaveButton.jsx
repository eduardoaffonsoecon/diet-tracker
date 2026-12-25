import { Check } from 'lucide-react';
import { useState } from 'react';
import { cx } from '../lib/cx.js';
import { BUTTON } from './theme.js';
import { Spinner } from './ui.jsx';

// Mesmo visual de disabled:bg-none disabled:bg-zinc-800…, mas o botão continua focável (aria-disabled).
const blockedButton = 'bg-zinc-800 text-zinc-500 shadow-none';

// Botão de salvar do formulário (EntryForm.jsx), na barra fixa acima da navegação.
// `blocked`: não salva agora (erro, nada para salvar ou salvando), mas continua focável.
// `dirty`: há o que salvar; sem isso, o botão descansa em "Tudo salvo".
// `justSaved`: o formulário acabou de ser montado depois de um salvamento. O botão comemora: fica
// dourado com um visto que se desenha, por um instante, e então dá lugar a "Tudo salvo". É só
// desenho por cima: o registro já foi gravado e o botão continua tocável o tempo todo.
export default function SaveButton({ blocked, error, saving, dirty, updating, justSaved }) {
  // Só a montagem logo depois de salvar comemora; voltar a "Tudo salvo" desfazendo uma edição, não.
  const [celebrating, setCelebrating] = useState(justSaved && !dirty);
  if (celebrating && dirty) setCelebrating(false);

  return (
    <button
      type="submit"
      data-save-button
      aria-disabled={blocked}
      aria-describedby={error ? 'entry-form-error' : undefined}
      className={cx(
        'relative flex h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl text-base font-bold transition-all duration-150 motion-reduce:transition-none [@media(max-height:700px)]:h-12',
        !blocked && 'active:scale-[0.98]',
        error && !saving
          ? blockedButton
          : dirty || saving
            ? BUTTON.primary
            : 'bg-surface-raised/95 text-gold-300 ring-1 ring-inset ring-gold-400/20 backdrop-blur-sm',
      )}
    >
      {saving ? (
        <>
          <Spinner /> Salvando…
        </>
      ) : !dirty ? (
        <>
          {celebrating && (
            <span
              aria-hidden
              data-save-seal
              className={cx(
                BUTTON.primary,
                'absolute inset-0 grid place-items-center motion-safe:animate-seal-out motion-reduce:hidden',
              )}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-7 w-7"
              >
                <path
                  d="M5 12.5 9.5 17 19 7.5"
                  pathLength="1"
                  strokeDasharray="1"
                  style={{ '--dash': 1 }}
                  className="motion-safe:animate-check-draw"
                />
              </svg>
            </span>
          )}
          <span className={cx('flex items-center gap-2', celebrating && 'motion-safe:animate-seal-in')}>
            <Check size={20} strokeWidth={2.6} aria-hidden /> Tudo salvo
          </span>
        </>
      ) : updating ? (
        'Atualizar registro'
      ) : (
        'Salvar registro'
      )}
    </button>
  );
}
