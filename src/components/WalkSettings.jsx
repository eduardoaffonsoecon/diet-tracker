import { BellRing, Download, Footprints, HeartPulse, Smartphone, Target, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { cx } from '../lib/cx.js';
import { toISODate } from '../lib/dates.js';
import { SETTINGS_FIELDS } from '../lib/settings.js';
import { describeHealthTypes } from '../lib/health.js';
import { formatSteps, stepsOf } from '../lib/steps.js';
import { WALK_WEEKDAYS, describeDays, describeReminder, nextReminder } from '../lib/walk.js';
import { hasExtraHealth } from './health-data.js';
import HealthDataRow from './HealthDataRow.jsx';
import { LearnMore, RowAction, RowIcon, RowText, Section, TimeRow, rowClass } from './settings-ui.jsx';
import Stepper from './Stepper.jsx';
import { useSteps } from './steps-context.js';
import { BUTTON, HABITS } from './theme.js';
import { Card, Spinner, Switch } from './ui.jsx';

const APK_URL = 'https://github.com/eduardoaffonsoecon/diet-tracker/releases/latest/download/diet-tracker.apk';

const STEPS = HABITS.exercise;
const SKY_SWITCH = 'bg-sky-400';

// Hora atual, renovada a cada 30 s: o "Próximo lembrete" muda sozinho quando o horário passa.
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// Uma linha da situação do celular: o estado, com um ponto colorido, e o botão que resolve o que falta.
// `status`: { hint, ok, action: { label, spoken, primary, run } }.
function StatusRow({ name, Icon, title, status }) {
  const { health } = useSteps();
  const [busy, setBusy] = useState(false);
  const { hint, ok, action } = status;

  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await action.run();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={rowClass} data-status-row={name}>
      <RowIcon Icon={Icon} className={ok ? STEPS.badge : 'bg-white/6 text-zinc-300'} />
      <RowText
        title={title}
        hint={
          <span className="flex items-start gap-1.5">
            {/* O ponto acompanha a primeira linha, mesmo quando a frase quebra em duas ou três. */}
            {health !== 'checking' && (
              <span
                aria-hidden
                className={cx('mt-[0.42em] h-1.5 w-1.5 shrink-0 rounded-full', ok ? 'bg-sky-300' : 'bg-orange-400')}
              />
            )}
            {hint}
          </span>
        }
      />
      {action && (
        <RowAction primary={action.primary} busy={busy} label={action.spoken} onClick={run}>
          {action.label}
        </RowAction>
      )}
    </div>
  );
}

// Leitura de passos pelo Health Connect (só no app Android).
function HealthStatusRow() {
  const { health, healthPermissions, connectHealth, openHealthSettings } = useSteps();
  const [refused, setRefused] = useState(false);

  // Depois de duas recusas o Android não mostra mais o pedido: o botão passa a abrir o Health Connect.
  const grantHealth = async () => {
    if ((await connectHealth()) === 'needs_permission') setRefused(true);
  };

  const status = {
    checking: { hint: 'Verificando…' },
    granted: {
      // Com sono, exercício, peso ou batimentos também permitidos, a lista dos tipos conectados.
      hint: `Conectado · ${hasExtraHealth(healthPermissions) ? describeHealthTypes(healthPermissions) : 'passos lidos pelo Health Connect'}`,
      ok: true,
      action: { label: 'Permissões', run: openHealthSettings, spoken: 'Permissões no Health Connect' },
    },
    needs_permission: refused
      ? {
          hint: 'Permita em Health Connect → Permissões de apps',
          action: { label: 'Abrir ajustes', run: openHealthSettings, primary: true, spoken: 'Abrir o Health Connect' },
        }
      : {
          hint: 'Sem permissão para ler os passos',
          action: { label: 'Conceder', run: grantHealth, primary: true, spoken: 'Conceder leitura de passos' },
        },
    not_installed: {
      hint: 'Instale o Health Connect para ler os passos',
      action: { label: 'Instalar', run: openHealthSettings, primary: true, spoken: 'Instalar o Health Connect' },
    },
    needs_update: {
      hint: 'Atualize o Health Connect para ler os passos',
      action: { label: 'Atualizar', run: openHealthSettings, primary: true, spoken: 'Atualizar o Health Connect' },
    },
    unavailable: { hint: 'Este celular não oferece o Health Connect' },
  }[health] ?? { hint: 'Indisponível' };

  return <StatusRow name="health" Icon={HeartPulse} title="Samsung Health" status={status} />;
}

// Notificações do celular, de que os lembretes dependem (só no app Android). Negadas de vez, o
// pedido abre os ajustes de notificação do app (src/native/index.js).
export function NotificationStatus() {
  const { isNative, health, notifications, requestNotifications } = useSteps();
  if (!isNative) return null;
  const status =
    health === 'checking'
      ? { hint: 'Verificando…' }
      : ({
          granted: { hint: 'Permitidas · os lembretes podem aparecer', ok: true },
          prompt: {
            hint: 'Ainda não permitidas',
            action: { label: 'Permitir', run: requestNotifications, primary: true, spoken: 'Permitir notificações' },
          },
          denied: {
            hint: 'Bloqueadas: os lembretes não aparecem',
            action: {
              label: 'Abrir ajustes',
              run: requestNotifications,
              primary: true,
              spoken: 'Abrir os ajustes de notificação',
            },
          },
        }[notifications] ?? { hint: 'Indisponíveis neste celular' });

  return (
    <>
      <Card className="overflow-hidden p-0!">
        <StatusRow name="notifications" Icon={BellRing} title="Notificações" status={status} />
      </Card>
      <LearnMore Icon={BellRing} summary="Lembrete atrasado ou sumindo?">
        Nos ajustes do Android, permita <strong className="font-semibold text-zinc-300">Alarmes e lembretes</strong> ao
        Áureo e deixe-o fora de <strong className="font-semibold text-zinc-300">Apps em suspensão profunda</strong>{' '}
        (Samsung).
      </LearnMore>
    </>
  );
}

// No site: convite para instalar o app Android, onde ficam os passos e os lembretes.
function InstallCard() {
  const titleId = useId();
  return (
    <Card highlight aria-labelledby={titleId} className="relative overflow-hidden" data-install-card>
      <span
        aria-hidden
        className="pointer-events-none absolute -right-14 -top-16 h-44 w-44 rounded-full bg-sky-400/10 blur-3xl"
      />
      <div className="relative flex items-start gap-3.5">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-sky-400/12 text-sky-300 ring-1 ring-inset ring-sky-300/20">
          <Smartphone size={22} strokeWidth={2.2} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h4 id={titleId} className="font-bold leading-tight text-zinc-100">
            Instale o app Android
          </h4>
          <p className="mt-1 text-sm leading-snug text-zinc-400">
            Os passos do Samsung Health e os lembretes funcionam nele, com a meta e o plano salvos aqui.
          </p>
        </div>
      </div>
      <a
        href={APK_URL}
        className={cx(
          BUTTON.primary,
          'relative mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-bold transition active:scale-[0.98] motion-reduce:transition-none',
        )}
      >
        <Download size={18} strokeWidth={2.4} aria-hidden />
        Baixar o app Android
      </a>
      <p className="relative mt-2.5 text-center text-xs text-zinc-400">
        Na primeira vez, o Android pede para permitir a instalação
      </p>
    </Card>
  );
}

function DaysRow({ days, today, onChange }) {
  const labelId = useId();
  const toggle = (day) =>
    onChange(days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b));
  return (
    <div className="px-3.5 py-3.5">
      <p id={labelId} className="mb-2.5 flex items-baseline justify-between gap-2">
        <span className="font-semibold leading-tight text-zinc-100">Dias de caminhada</span>
        <span className="text-xs text-zinc-400">
          {days.length ? `${days.length} ${days.length === 1 ? 'dia' : 'dias'} por semana` : 'Nenhum dia'}
        </span>
      </p>
      <div role="group" aria-labelledby={labelId} className="grid grid-cols-7 gap-1.5">
        {WALK_WEEKDAYS.map(({ day, initial, name }) => {
          const selected = days.includes(day);
          return (
            <button
              key={day}
              type="button"
              aria-pressed={selected}
              onClick={() => toggle(day)}
              className={cx(
                'relative grid h-11 place-items-center rounded-2xl text-sm font-extrabold transition-all duration-150 active:scale-95 motion-reduce:transition-none',
                selected
                  ? cx(STEPS.solid, 'shadow-lg shadow-sky-500/20')
                  : 'bg-white/5 text-zinc-300 ring-1 ring-inset ring-white/8 hover:bg-white/9',
              )}
            >
              <span aria-hidden>{initial}</span>
              <span className="sr-only">{name}</span>
              {day === today && (
                <span
                  aria-hidden
                  className={cx('absolute bottom-1 h-1 w-1 rounded-full', selected ? 'bg-zinc-950/60' : 'bg-sky-300')}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Linha de rodapé do plano: o próximo lembrete ou o que falta para ele existir.
function NextReminder({ plan, now, skipToday, isNative, notifications }) {
  let Icon = BellRing;
  let tone = 'bg-sky-400/6';
  let content;
  if (plan.days.length === 0) {
    Icon = TriangleAlert;
    tone = 'bg-orange-400/8';
    content = <span className="text-orange-200">Escolha pelo menos um dia para receber o lembrete</span>;
  } else if (isNative && (notifications === 'prompt' || notifications === 'denied')) {
    // O lembrete pode ter sido ligado no site: o celular agenda, mas sem permissão nada aparece.
    Icon = TriangleAlert;
    tone = 'bg-orange-400/8';
    content = (
      <span className="text-orange-200">
        O lembrete está ligado, mas as notificações não estão permitidas. Permita em Notificações, logo abaixo.
      </span>
    );
  } else {
    const next = nextReminder(plan, now, { skipToday }) ?? nextReminder(plan, now);
    const regular = skipToday && nextReminder(plan, now);
    const { label, spoken } = describeReminder(next, now);
    content = (
      <span className="text-zinc-300">
        Próximo lembrete:{' '}
        <strong className="font-bold text-zinc-50">
          <span aria-hidden>{label}</span>
          <span className="sr-only">{spoken}</span>
        </strong>
        {regular && regular.getTime() !== next.getTime() && (
          <span className="text-zinc-400"> · hoje a meta já foi batida</span>
        )}
        {!isNative && <span className="text-zinc-400"> · no app Android</span>}
      </span>
    );
  }
  return (
    <p className={cx('flex items-center gap-2.5 px-3.5 py-3 text-sm', tone)} aria-live="polite" data-next-reminder>
      <Icon size={16} strokeWidth={2.3} className="shrink-0 text-sky-300" aria-hidden />
      {content}
    </p>
  );
}

// Seção "Passos" dos Ajustes: a meta diária e, no app Android, a situação do Samsung Health; no site,
// o convite para instalar o app.
export function StepsSettings({ settings, onSettingsChange }) {
  const { isNative } = useSteps();
  const { min, max, step } = SETTINGS_FIELDS.stepGoal;
  return (
    <Section title="Passos">
      <div className="space-y-3">
        <Card className="divide-y divide-white/6 overflow-hidden p-0!">
          <div className={rowClass}>
            <RowIcon Icon={Footprints} className={STEPS.badge} />
            <RowText title="Meta diária" hint="Passos por dia" />
            <Stepper
              label="Meta de passos por dia"
              value={settings.stepGoal}
              min={min}
              max={max}
              step={step}
              format={formatSteps}
              valueClass="w-16"
              accentClass={STEPS.light}
              onChange={(next) => onSettingsChange({ stepGoal: next })}
            />
          </div>
          {isNative && <HealthStatusRow />}
          {/* Sono, exercício e peso: logo abaixo do Samsung Health. */}
          <HealthDataRow />
        </Card>
        {!isNative && <InstallCard />}
      </div>
    </Section>
  );
}

// Lembrete de caminhada: ligado, mostra o plano (dias, horário e "só se eu ainda não bati a meta") e
// o próximo aviso.
export default function WalkSettings({ settings, onSettingsChange, notify }) {
  const { steps, isNative, notifications, schedule, requestNotifications } = useSteps();
  const now = useNow();
  const [asking, setAsking] = useState(false);
  const plan = settings.walkPlan;
  const goal = settings.stepGoal;

  const savePlan = (patch) => onSettingsChange({ walkPlan: { ...plan, ...patch } });

  // No app Android, o lembrete só liga depois de as notificações serem permitidas.
  const toggleReminder = async (on) => {
    if (!on || !isNative) return savePlan({ enabled: on });
    if (asking) return undefined;
    setAsking(true);
    try {
      const status = notifications === 'granted' ? 'granted' : await requestNotifications();
      if (status === 'prompt' || status === 'denied') {
        notify('Permita as notificações para receber o lembrete de caminhada', 'warning');
        return undefined;
      }
      return savePlan({ enabled: true });
    } finally {
      setAsking(false);
    }
  };

  // Sem a leitura em segundo plano, o app Android avisa mesmo com a meta batida (schedule.conditional).
  const alwaysRings = isNative && plan.enabled && plan.onlyIfBelowGoal && schedule?.conditional === false;
  const todaySteps = stepsOf(steps, toISODate(now)) ?? 0;
  const skipToday = plan.onlyIfBelowGoal && todaySteps >= goal && !alwaysRings;
  const summary = plan.days.length ? `${capitalize(describeDays(plan.days))}, às ${plan.time}` : 'Nenhum dia escolhido';

  return (
    <Card
      role="group"
      aria-label="Lembrete de caminhada"
      className="divide-y divide-white/6 overflow-hidden p-0!"
      data-walk-plan
    >
      <label className={cx(rowClass, 'cursor-pointer')}>
        <RowIcon Icon={BellRing} className={plan.enabled ? STEPS.badge : 'bg-white/6 text-zinc-300'} />
        <RowText
          title="Lembrete de caminhada"
          hint={plan.enabled ? summary : 'Nos dias e no horário que você escolher'}
        />
        {asking ? (
          <span className="grid h-8 w-14 shrink-0 place-items-center">
            <Spinner size={18} className="text-sky-300" />
          </span>
        ) : (
          <Switch
            label="Lembrete de caminhada"
            checked={plan.enabled}
            onChange={toggleReminder}
            activeClass={SKY_SWITCH}
          />
        )}
      </label>

      {plan.enabled && (
        <>
          <DaysRow days={plan.days} today={now.getDay()} onChange={(days) => savePlan({ days })} />

          <TimeRow value={plan.time} iconClass={STEPS.badge} onChange={(time) => savePlan({ time })} />

          <label className={cx(rowClass, 'cursor-pointer')}>
            <RowIcon Icon={Target} className={STEPS.badge} />
            <RowText
              title="Só se eu ainda não bati a meta"
              hint={
                alwaysRings ? (
                  <span className="text-orange-300">
                    Sem a leitura em segundo plano do Health Connect, o lembrete sempre aparece
                  </span>
                ) : (
                  `Não avisa nos dias com ${formatSteps(goal)} passos ou mais`
                )
              }
            />
            <Switch
              label="Só se eu ainda não bati a meta"
              checked={plan.onlyIfBelowGoal}
              onChange={(on) => savePlan({ onlyIfBelowGoal: on })}
              activeClass={SKY_SWITCH}
            />
          </label>

          <NextReminder plan={plan} now={now} skipToday={skipToday} isNative={isNative} notifications={notifications} />
        </>
      )}
    </Card>
  );
}
