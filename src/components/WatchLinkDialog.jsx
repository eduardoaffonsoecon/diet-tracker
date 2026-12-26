import { Check, CircleAlert, ExternalLink, Footprints, Minus, RefreshCw, Watch } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cx } from '../lib/cx.js';
import { linkAdvice, linkArrivals, linkRows } from '../lib/health-link.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { CORE_HEALTH_TYPES } from './health-data.js';
import { useSteps } from './steps-context.js';
import { BODY, BUTTON, HABITS, HEART } from './theme.js';
import { Spinner } from './ui.jsx';

const HABIT = {
  steps: { ...HABITS.exercise, Icon: Footprints },
  heart: HEART,
  sleep: HABITS.sleep,
  exercise: HABITS.exercise,
  weight: BODY,
};

const ACTIONS = {
  connect: { label: 'Permitir no Áureo', Icon: Check },
  aureoPermissions: { label: 'Abrir as permissões', Icon: ExternalLink },
  samsungPermissions: { label: 'Permissões do Samsung Health', Icon: ExternalLink },
  samsung: { label: 'Abrir o Samsung Health', Icon: ExternalLink },
  store: { label: 'Instalar o Samsung Health', Icon: ExternalLink },
  retry: { label: 'Conferir de novo', Icon: RefreshCw },
};

// Depois de voltar do Samsung Health, os dados levam um tempo para passar pelo Health Connect: o app confere
// logo e mais algumas vezes, sozinho.
const LOOK_AGAIN = [0, 4000, 10000, 20000, 40000];

function Row({ row }) {
  const { Icon } = HABIT[row.type];
  const on = row.state === 'ok' || row.state === 'old';
  return (
    <li data-link-row={row.type} data-state={row.state} className="flex items-center gap-3 py-2.5">
      <span
        className={cx(
          'grid h-9 w-9 shrink-0 place-items-center rounded-xl',
          on ? HABIT[row.type].badge : 'bg-white/6 text-zinc-400',
        )}
      >
        <Icon size={17} strokeWidth={2.2} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold leading-tight text-zinc-100">{row.name}</span>{' '}
        <span className="mt-0.5 block text-xs leading-snug tabular-nums text-zinc-400">{row.text}</span>
      </span>
      {row.state === 'ok' ? (
        <Check size={18} strokeWidth={3} className="shrink-0 text-gold-300" aria-hidden />
      ) : row.state === 'off' || row.state === 'failed' ? (
        <CircleAlert size={18} strokeWidth={2.2} className="shrink-0 text-rose-300" aria-hidden />
      ) : (
        <Minus size={18} strokeWidth={2.4} className="shrink-0 text-zinc-500" aria-hidden />
      )}
    </li>
  );
}

// "Ligação com o relógio": o que chegou de cada tipo e quando, onde o caminho parou (lib/health-link.js) e o
// botão que resolve. Abrir o Samsung Health é o que faz o relógio mandar o que guardou; na volta, o app lê de
// novo sozinho por alguns segundos.
export default function WatchLinkDialog({ onClose }) {
  const { readHealthLink, openSamsungHealth, openHealthSettings, connectHealth, connectHealthData, refresh, onResume } =
    useSteps();
  const [link, setLink] = useState(undefined); // undefined: ainda conferindo; null: não deu
  const [looking, setLooking] = useState(true);
  const [arrived, setArrived] = useState(null);
  const [refused, setRefused] = useState(false);
  const [failed, setFailed] = useState(false);
  const timers = useRef([]);
  const before = useRef(null); // a conferência com que as próximas são comparadas

  const look = useCallback(async () => {
    const [next] = await Promise.all([readHealthLink(), refresh()]);
    before.current ??= next;
    setArrived(linkArrivals(before.current, next));
    setLink(next);
  }, [readHealthLink, refresh]);

  const stop = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  // Confere nas esperas de `delays` (milissegundos), no lugar das que ainda faltavam.
  const schedule = useCallback(
    (delays) => {
      stop();
      timers.current = delays.map((delay, i) =>
        setTimeout(() => look().finally(() => i === delays.length - 1 && setLooking(false)), delay),
      );
    },
    [look, stop],
  );
  const lookFor = useCallback(
    (delays) => {
      setLooking(true);
      schedule(delays);
    },
    [schedule],
  );

  useEffect(() => {
    schedule([0]);
    const off = onResume(() => lookFor(LOOK_AGAIN));
    return () => {
      off();
      stop();
    };
  }, [lookFor, onResume, schedule, stop]);

  const act = async (action) => {
    setFailed(false);
    before.current = link ?? null;
    try {
      if (action === 'connect') {
        if (!link.types.steps.granted) await connectHealth();
        const next = await connectHealthData();
        setRefused(!next?.steps || CORE_HEALTH_TYPES.some((type) => !next[type]));
        lookFor([0]);
      } else if (action === 'retry') lookFor([0]);
      else if (action === 'aureoPermissions') setFailed(!(await openHealthSettings()));
      else if (action === 'samsungPermissions') setFailed(!(await openHealthSettings('samsung')));
      else setFailed(!(await openSamsungHealth()));
    } catch {
      setFailed(true);
    }
  };

  const advice = link === undefined ? null : linkAdvice(link, { refused });
  return (
    <ConfirmDialog
      open
      title="Ligação com o relógio"
      description="O último dado que chegou de cada tipo"
      Icon={Watch}
      cancelLabel="Fechar"
      onCancel={onClose}
    >
      <div data-watch-link className="space-y-4">
        {link && (
          <ul className="divide-y divide-white/6 rounded-2xl bg-white/4 px-3.5 py-1">
            {linkRows(link).map((row) => (
              <Row key={row.type} row={row} />
            ))}
          </ul>
        )}
        {advice && (
          <div
            data-link-advice={advice.key}
            className="rounded-2xl border border-gold-400/20 bg-gold-400/8 px-4 py-3.5"
          >
            <p className="font-bold leading-tight text-zinc-100">{advice.title}</p>
            <p className="mt-1.5 text-sm leading-snug text-zinc-300">{advice.text}</p>
          </div>
        )}
        <p role="status" className="flex min-h-5 items-center justify-center gap-2 text-center text-sm text-zinc-400">
          {arrived ? (
            <span className="font-semibold text-gold-200">Chegou agora: {arrived}</span>
          ) : looking ? (
            <>
              <Spinner size={14} /> Procurando dados novos…
            </>
          ) : failed ? (
            'Não foi possível abrir. Abra pelo celular e volte aqui.'
          ) : (
            'Quando você volta para cá, o app confere de novo sozinho.'
          )}
        </p>
        {advice && (
          <div className="space-y-2">
            {advice.actions.map((action, i) => {
              const { label, Icon } = ACTIONS[action];
              return (
                <button
                  key={action}
                  type="button"
                  data-autofocus={i === 0 || undefined}
                  onClick={() => act(action)}
                  className={cx(
                    'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-3 font-bold transition active:scale-[0.98] motion-reduce:transition-none',
                    i === 0 ? BUTTON.primary : BUTTON.secondary,
                  )}
                >
                  <Icon size={17} strokeWidth={2.4} aria-hidden /> {label}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </ConfirmDialog>
  );
}
