import { cx } from '../lib/cx.js';

// Blocos em grafite, um tom acima dos cartões.
const block = 'bg-surface-raised motion-safe:animate-pulse';

// Silhueta da tela enquanto os dados (ou uma aba carregada sob demanda) chegam.
// `strip`: faixa da semana com 7 pílulas, como na aba Registrar; sem ela, um título no lugar.
// O texto fica só para leitores de tela; a silhueta é decorativa.
export default function Skeleton({ label, strip = false }) {
  return (
    <div aria-busy="true" className="space-y-3">
      <p className="sr-only">{label}</p>
      {strip ? (
        <div aria-hidden className="rounded-3xl border border-white/6 bg-surface p-4">
          <div className={cx('mb-3 h-5 w-36 rounded-full', block)} />
          <div className="flex justify-between gap-1.5">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className={cx('h-14 w-11 min-w-0 rounded-2xl', block)} />
            ))}
          </div>
        </div>
      ) : (
        <div aria-hidden className="space-y-2 pb-1">
          <div className={cx('h-7 w-40 rounded-xl', block)} />
          <div className={cx('h-4 w-56 rounded-lg', block)} />
        </div>
      )}
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} aria-hidden className={cx('h-28 rounded-3xl', block)} />
      ))}
    </div>
  );
}
