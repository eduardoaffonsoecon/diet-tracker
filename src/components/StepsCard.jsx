import { Check, Download, ExternalLink, Footprints, HeartPulse, RefreshCw } from 'lucide-react';
import { Suspense, lazy, useId, useState } from 'react';
import { cx } from '../lib/cx.js';
import { addDays } from '../lib/dates.js';
import { linkDoubt } from '../lib/health-link.js';
import { STEPS_SOURCE, STEPS_SYNC_DAYS, formatSteps, updatedLabel } from '../lib/steps.js';
import CountUp from './CountUp.jsx';
import HeartLine from './HeartLine.jsx';
import { useSettings } from './settings-context.js';
import { useSteps } from './steps-context.js';
import { BUTTON, HABITS } from './theme.js';
import { ActivityRings, Card, Spinner } from './ui.jsx';

const WatchLinkDialog = lazy(() => import('./WatchLinkDialog.jsx'));

const STEPS = HABITS.exercise;

const latest = (...stamps) => stamps.filter(Boolean).sort().at(-1) ?? null;

// Convite para ligar o Samsung Health (só no app Android, sem permissão de leitura dos passos).
// Health Connect ausente ou desatualizado: o botão leva à Play Store. Se o pedido de permissão
// não mudar nada (o Android para de mostrá-lo depois de duas recusas), o botão passa a abrir as
// permissões do app no próprio Health Connect.
function ConnectCard({ health, goal }) {
  const { connectHealth, openHealthSettings } = useSteps();
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);
  const store = health === 'not_installed' || health === 'needs_update';
  const settingsRoute = store || refused;

  const act = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (settingsRoute) await openHealthSettings();
      else if ((await connectHealth()) === 'needs_permission') setRefused(true);
    } finally {
      setBusy(false);
    }
  };

  const label =
    {
      not_installed: 'Instalar o Health Connect',
      needs_update: 'Atualizar o Health Connect',
    }[health] ?? (refused ? 'Abrir o Health Connect' : 'Conectar Samsung Health');
  const Icon = store ? Download : refused ? ExternalLink : HeartPulse;

  return (
    <Card highlight aria-labelledby={titleId} className="relative overflow-hidden">
      <span
        aria-hidden
        className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-sky-400/10 blur-3xl"
      />
      <div className="relative flex items-start gap-3.5">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-sky-400/12 text-sky-300 ring-1 ring-inset ring-sky-300/20">
          <Footprints size={22} strokeWidth={2.2} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="font-bold leading-tight text-zinc-100">
            Seus passos, todo dia
          </h3>
          <p className="mt-1 text-sm leading-snug text-zinc-400">
            {health === 'not_installed'
              ? 'O Samsung Health envia os passos ao Health Connect, que ainda não está instalado neste celular.'
              : health === 'needs_update'
                ? 'O Samsung Health envia os passos ao Health Connect, que precisa ser atualizado.'
                : refused
                  ? 'O Android não mostrou o pedido? Permita a leitura de passos em Health Connect → Permissões de apps → Áureo.'
                  : `Conecte o Samsung Health para ver os passos de cada dia e acompanhar a meta de ${formatSteps(goal)}.`}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={act}
        aria-disabled={busy}
        className={cx(
          BUTTON.primary,
          'relative mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-bold transition active:scale-[0.98] motion-reduce:transition-none',
        )}
      >
        {busy ? <Spinner size={18} /> : <Icon size={18} strokeWidth={2.4} aria-hidden />}
        {label}
      </button>
      <p className="relative mt-2.5 text-center text-xs text-zinc-400">
        Só leitura de passos · dá para revogar quando quiser
      </p>
    </Card>
  );
}

// Linha discreta quando não há passos para o dia (o resto do formulário continua igual).
function StepsHint({ children }) {
  return (
    <p className="flex items-center gap-2.5 rounded-2xl border border-white/6 bg-surface/70 px-3.5 py-2.5 text-sm text-zinc-400">
      <Footprints size={16} strokeWidth={2.2} className="shrink-0 text-sky-300" aria-hidden />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

// Passos do dia escolhido na aba Registrar: anel de progresso até a meta, total, "Meta atingida",
// e, em uma linha, a fonte (Samsung Health, pelo Health Connect) e a hora da última atualização.
// - App Android sem permissão: convite para conectar o Samsung Health.
// - Site sem nenhum passo sincronizado: não aparece; com passos em outros dias, só uma linha discreta.
export default function StepsCard({ date, today }) {
  const { steps, heart, checkedAt, isNative, health, healthPermissions, hasSteps, refresh } = useSteps();
  const { stepGoal: goal } = useSettings();
  const titleId = useId();
  const [syncing, setSyncing] = useState(false);
  const [checking, setChecking] = useState(false);
  const readAgain = () => {
    if (syncing) return;
    setSyncing(true);
    refresh().finally(() => setSyncing(false));
  };
  const day = steps[date];
  const inWindow = date > addDays(today, -STEPS_SYNC_DAYS) && date <= today;

  if (isNative && ['needs_permission', 'not_installed', 'needs_update'].includes(health)) {
    return <ConnectCard health={health} goal={goal} />;
  }
  // No app Android com permissão, hoje sempre aparece (mesmo com 0 passos até agora).
  const count = day?.count ?? (isNative && health === 'granted' && date === today ? 0 : null);
  if (count === null) {
    if (!hasSteps && !isNative) return null;
    if (isNative && health === 'checking') return null;
    const hint = (
      <StepsHint>
        {isNative
          ? 'Nenhum passo registrado neste dia.'
          : date === today
            ? 'Os passos de hoje aparecem quando o app Android sincronizar.'
            : 'Sem passos sincronizados para este dia.'}
      </StepsHint>
    );
    // Um dia sem passos ainda pode ter batimentos.
    return heart[date] ? (
      <div className="space-y-1.5">
        {hint}
        <div className="px-3.5">
          <HeartLine date={date} today={today} />
        </div>
      </div>
    ) : (
      hint
    );
  }

  const reached = count >= goal;
  const progress = Math.min(count / goal, 1);
  const percent = Math.round((count / goal) * 100);
  const stamp = updatedLabel(latest(day?.updatedAt, isNative && inWindow ? checkedAt : null), today);
  // Nada chegou hoje: em vez de deixar a pessoa sem saber por quê, oferece a conferência.
  const doubt =
    isNative && health === 'granted' && healthPermissions && date === today
      ? linkDoubt({ steps, heart, heartAllowed: healthPermissions.heart, today })
      : null;
  const source = !day || day.source === STEPS_SOURCE ? 'Samsung Health' : 'Passos sincronizados';

  return (
    <Card
      aria-labelledby={titleId}
      data-steps-card
      className={cx('relative overflow-hidden', reached && 'border-sky-300/20')}
    >
      {/* Brilho azul quando a meta é batida. */}
      <span
        aria-hidden
        className={cx(
          'pointer-events-none absolute -left-10 -top-14 h-44 w-44 rounded-full blur-3xl transition-opacity duration-300 motion-reduce:transition-none',
          reached ? 'bg-sky-400/14 opacity-100' : 'bg-sky-400/8 opacity-60',
        )}
      />
      <div className="relative flex items-center gap-4">
        <div className="relative shrink-0">
          <ActivityRings
            size={80}
            stroke={8}
            rings={[{ key: 'steps', value: progress, color: STEPS.hex, gradient: STEPS.gradient }]}
          />
          <span aria-hidden className="absolute inset-0 grid place-items-center">
            {reached ? (
              <Check size={26} strokeWidth={3} className="text-sky-300 motion-safe:animate-pop" />
            ) : (
              <Footprints size={24} strokeWidth={2.1} className="text-sky-300" />
            )}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 id={titleId} className="text-[11px] font-bold uppercase tracking-widest text-zinc-400">
              Passos
            </h3>
            {reached && (
              <span
                className={cx(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold',
                  STEPS.badge,
                  'ring-1 ring-inset ring-sky-300/25',
                )}
              >
                <Check size={12} strokeWidth={3} aria-hidden /> Meta atingida
              </span>
            )}
          </div>
          <p className="mt-1 text-[2rem] font-extrabold leading-none tracking-tight tabular-nums text-zinc-50">
            <CountUp value={Math.round(count)} id={`steps:${date}`} />
            <span className="ml-1.5 text-base font-bold tracking-normal text-gold-200/70">passos</span>
          </p>
          <p className="mt-2 text-sm leading-snug text-zinc-400">
            {reached ? (
              <>
                Meta de {formatSteps(goal)}
                {count > goal && <span className={STEPS.light}> · +{formatSteps(count - goal)}</span>}
              </>
            ) : (
              <>
                <span className="font-semibold text-zinc-200">{percent}%</span> da meta · faltam{' '}
                <span className={cx('font-semibold', STEPS.light)}>{formatSteps(goal - count)}</span>
              </>
            )}
          </p>
          <HeartLine date={date} today={today} />
        </div>
      </div>
      {/* De onde vêm os passos e de quando são, em uma linha. */}
      <div className="relative mt-2.5 flex min-h-6 items-center gap-1.5 text-xs leading-snug text-zinc-400">
        <HeartPulse size={14} strokeWidth={2.2} className="shrink-0 text-sky-300" aria-hidden />
        <p className="min-w-0 flex-1 tabular-nums max-[359px]:text-[11px]">
          {source}
          {stamp && ` · ${stamp[0].toLowerCase()}${stamp.slice(1)}`}
        </p>
        {isNative && (
          <button
            type="button"
            onClick={readAgain}
            aria-disabled={syncing}
            aria-label="Ler os passos de novo"
            className="-my-3 -mr-2.5 grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/6 hover:text-zinc-100"
          >
            <RefreshCw size={16} strokeWidth={2.4} aria-hidden className={cx(syncing && 'motion-safe:animate-spin')} />
          </button>
        )}
      </div>
      {doubt && (
        <button
          type="button"
          onClick={() => setChecking(true)}
          aria-haspopup="dialog"
          data-link-doubt
          className="relative -mx-2 -mb-2 mt-1 flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-left text-xs text-zinc-300 hover:bg-white/5"
        >
          {doubt} <span className="font-bold text-gold-200">Conferir a ligação</span>
        </button>
      )}
      {checking && (
        <Suspense fallback={null}>
          <WatchLinkDialog onClose={() => setChecking(false)} />
        </Suspense>
      )}
    </Card>
  );
}
