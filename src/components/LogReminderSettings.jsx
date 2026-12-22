import { BellOff, BellRing, NotebookPen, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cx } from '../lib/cx.js';
import { toISODate } from '../lib/dates.js';
import { nextLogReminder } from '../lib/log-reminder.js';
import { describeReminder } from '../lib/walk.js';
import { GOLD_ICON, RowIcon, RowText, Section, TimeRow, rowClass } from './settings-ui.jsx';
import { useSteps } from './steps-context.js';
import { Card, Spinner, Switch } from './ui.jsx';

// Hora atual, renovada a cada 30 s: o "Próximo lembrete" muda sozinho quando o horário passa.
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

// Rodapé: o próximo lembrete ou o que impede que ele apareça.
function NextLogReminder({ reminder, weighInDay, now, loggedToday, isNative, notifications }) {
  let Icon = BellRing;
  let tone = 'bg-gold-400/6';
  let content;
  if (!reminder.enabled) {
    Icon = BellOff;
    tone = 'bg-white/3';
    content = <span className="text-zinc-400">Lembrete desligado</span>;
  } else if (isNative && (notifications === 'prompt' || notifications === 'denied')) {
    // Ligado no site: o celular agenda, mas sem permissão nada aparece.
    Icon = TriangleAlert;
    tone = 'bg-orange-400/8';
    content = (
      <span className="text-orange-200">
        O lembrete está ligado, mas as notificações não estão permitidas. Permita em Notificações, na seção Passos e
        caminhada.
      </span>
    );
  } else {
    const next = nextLogReminder(reminder, now, { loggedToday });
    const { label, spoken } = describeReminder(next, now);
    const skipped = next.getTime() !== nextLogReminder(reminder, now).getTime();
    content = (
      <span className="text-zinc-300">
        Próximo lembrete:{' '}
        <strong className="font-bold text-zinc-50">
          <span aria-hidden>{label}</span>
          <span className="sr-only">{spoken}</span>
        </strong>
        {next.getDay() === weighInDay && <span className="text-zinc-400"> · dia de pesagem</span>}
        {skipped && <span className="text-zinc-400"> · hoje já está registrado</span>}
        {!isNative && <span className="text-zinc-400"> · no app Android</span>}
      </span>
    );
  }
  return (
    <p className={cx('flex items-center gap-2.5 px-3.5 py-3 text-sm', tone)} aria-live="polite" data-next-log-reminder>
      <Icon size={16} strokeWidth={2.3} className="shrink-0 text-gold-300" aria-hidden />
      {content}
    </p>
  );
}

// Seção "Lembrete de registro" dos Ajustes: um aviso diário no horário escolhido ("Como foi seu
// dia? 📝"), que o app Android só mostra se o dia ainda não tiver registro. No dia da pesagem
// (settings.weighInDay, domingo por padrão) o aviso fala do peso. Fica em
// settings.logReminder, sincronizado parte por parte como o plano de caminhada.
export default function LogReminderSettings({ settings, onSettingsChange, entries, notify }) {
  const { isNative, logNotifications: notifications, requestLogNotifications: requestNotifications } = useSteps();
  const now = useNow();
  const [asking, setAsking] = useState(false);
  const reminder = settings.logReminder;
  const today = toISODate(now);
  const loggedToday = entries.some((entry) => entry.date === today);

  const save = (patch) => onSettingsChange({ logReminder: { ...reminder, ...patch } });

  // No app Android, o lembrete só liga depois de as notificações serem permitidas.
  const toggle = async (on) => {
    if (!on || !isNative) return save({ enabled: on });
    if (asking) return undefined;
    setAsking(true);
    try {
      const status = notifications === 'granted' ? 'granted' : await requestNotifications();
      if (status === 'prompt' || status === 'denied') {
        notify('Permita as notificações para receber o lembrete de registro', 'warning');
        return undefined;
      }
      return save({ enabled: true });
    } finally {
      setAsking(false);
    }
  };

  return (
    <Section title="Lembrete de registro">
      <Card className="divide-y divide-white/6 overflow-hidden p-0!" data-log-reminder>
        <label className={cx(rowClass, 'cursor-pointer')}>
          <RowIcon Icon={NotebookPen} className={reminder.enabled ? 'bg-gold-400/15 text-gold-300' : GOLD_ICON} />
          <RowText
            title="Lembrar de registrar o dia"
            hint={
              reminder.enabled
                ? `Todo dia às ${reminder.time}, se o dia ainda não tiver registro`
                : 'Um aviso à noite, só nos dias ainda sem registro'
            }
          />
          {asking ? (
            <span className="grid h-8 w-14 shrink-0 place-items-center">
              <Spinner size={18} className="text-gold-300" />
            </span>
          ) : (
            <Switch label="Lembrar de registrar o dia" checked={reminder.enabled} onChange={toggle} />
          )}
        </label>

        <TimeRow value={reminder.time} iconClass={GOLD_ICON} onChange={(time) => save({ time })} />

        <NextLogReminder
          reminder={reminder}
          now={now}
          weighInDay={settings.weighInDay ?? 0}
          loggedToday={loggedToday}
          isNative={isNative}
          notifications={notifications}
        />
      </Card>
    </Section>
  );
}
