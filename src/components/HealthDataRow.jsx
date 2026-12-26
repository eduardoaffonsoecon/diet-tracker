import { Check, ChevronRight, ClipboardCheck } from 'lucide-react';
import { Suspense, lazy, useId, useState } from 'react';
import { cx } from '../lib/cx.js';
import { CORE_HEALTH_TYPES, EXTRA_HEALTH_TYPES, hasExtraHealth } from './health-data.js';
import { RowAction, RowIcon, rowClass } from './settings-ui.jsx';
import { useSteps } from './steps-context.js';
import { BODY, HABITS, HEART } from './theme.js';

const WatchLinkDialog = lazy(() => import('./WatchLinkDialog.jsx'));

const TYPES = {
  sleep: { habit: HABITS.sleep, name: 'Sono' },
  exercise: { habit: HABITS.exercise, name: 'Exercício' },
  weight: { habit: BODY, name: 'Peso' },
  heart: { habit: HEART, name: 'Batimentos' },
};

// Linha "Dados do relógio" na situação do celular (Ajustes, só no app Android): mostra quais dados do
// Samsung Health (sono, exercício, batimentos e, opcional, peso) o app pode ler e oferece conectar os
// que faltam. O pedido é incremental: só esses tipos, só quando a pessoa toca no botão; os passos
// continuam funcionando sozinhos. O botão some quando sono, exercício e batimentos estão conectados
// (sem peso também: quem não tem balança nunca é cobrado). Se o pedido não mudar nada (o Android para
// de mostrá-lo depois de duas recusas), o botão passa a abrir o Health Connect. "Conferir a ligação" abre a
// tela que diz o que chegou de cada tipo e onde parou (WatchLinkDialog.jsx).
export default function HealthDataRow() {
  const { isNative, health, healthPermissions, connectHealthData, openHealthSettings } = useSteps();
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);
  const [checking, setChecking] = useState(false);
  if (!isNative || !healthPermissions) return null;
  if (health !== 'granted' && !hasExtraHealth(healthPermissions)) return null;

  const missing = CORE_HEALTH_TYPES.filter((type) => !healthPermissions[type]);
  const none = missing.length === CORE_HEALTH_TYPES.length;

  const connect = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (refused) {
        await openHealthSettings();
        return;
      }
      const next = await connectHealthData();
      const still = CORE_HEALTH_TYPES.filter((type) => !next?.[type]).length;
      setRefused(still > 0 && still === missing.length);
    } finally {
      setBusy(false);
    }
  };

  const hint = !missing.length
    ? 'Usados no Registrar e no Relatório'
    : refused
      ? 'Permita em Health Connect → Permissões de apps'
      : none
        ? 'Sono, exercício e batimentos, pelo Samsung Health'
        : 'Conecte o que falta';

  return (
    <div className={cx(rowClass, 'items-start')} data-status-row="health-data">
      <RowIcon
        Icon={ClipboardCheck}
        className={missing.length ? 'bg-white/6 text-zinc-300' : 'bg-gold-400/15 text-gold-300'}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2.5">
          <p className="min-w-0 flex-1">
            <span id={titleId} className="block font-semibold leading-tight text-zinc-100">
              Dados do relógio
            </span>
            <span className="mt-0.5 block text-xs leading-snug text-zinc-400">{hint}</span>
          </p>
          {missing.length > 0 && (
            <RowAction
              primary={none || refused}
              busy={busy}
              label={refused ? 'Abrir o Health Connect' : 'Conectar mais dados do Samsung Health'}
              onClick={connect}
            >
              {refused ? 'Abrir ajustes' : 'Conectar'}
            </RowAction>
          )}
        </div>
        <ul aria-labelledby={titleId} className="mt-2.5 flex flex-wrap gap-1.5">
          {EXTRA_HEALTH_TYPES.map((type) => {
            const { habit, name } = TYPES[type];
            const on = healthPermissions[type];
            return (
              <li
                key={type}
                className={cx(
                  'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold',
                  on
                    ? cx(habit.badge, 'ring-1 ring-inset ring-white/10')
                    : 'text-zinc-400 ring-1 ring-inset ring-white/10',
                )}
              >
                {on ? (
                  <Check size={13} strokeWidth={3} aria-hidden />
                ) : (
                  <habit.Icon size={13} strokeWidth={2.4} aria-hidden />
                )}
                {name}
                {!on && type === 'weight' && <span className="font-semibold"> · opcional</span>}
                <span className="sr-only">{on ? ': conectado' : ': não conectado'}</span>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          onClick={() => setChecking(true)}
          aria-haspopup="dialog"
          className="-mb-2 -ml-2 mt-1 flex min-h-11 items-center gap-1 rounded-xl px-2 text-sm font-bold text-gold-200 hover:bg-white/5"
        >
          Conferir a ligação <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
        </button>
        {checking && (
          <Suspense fallback={null}>
            <WatchLinkDialog onClose={() => setChecking(false)} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
