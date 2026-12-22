import { CircleAlert, EyeOff, Fingerprint, ShieldCheck, TimerReset, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { appLock } from '../app-lock.js';
import { RELOCK_DELAYS, describeLockFailure } from '../lib/app-lock.js';
import { cx } from '../lib/cx.js';
import { onAppResume } from '../native/index.js';
import { GOLD_ICON, RowIcon, RowText, Section, rowClass } from './settings-ui.jsx';
import { Card, Switch } from './ui.jsx';

const LOCK_LABEL = 'Bloquear o app';
const RECENTS_LABEL = 'Ocultar nos apps recentes';

// Seção "Segurança" dos Ajustes, só no app Android: bloquear o app com a digital, o rosto ou o
// bloqueio de tela do celular (regras em lib/app-lock.js; a tela de bloqueio é AppLock.jsx).
// As opções ficam só neste aparelho. No navegador a seção não existe.
export default function SecuritySettings({ notify, lock = appLock }) {
  const state = useSyncExternalStore(lock.subscribe, lock.getState);
  const [problem, setProblem] = useState(null);
  const reasonId = useId();
  const relockLabelId = useId();
  const relockName = useId();

  // A situação do aparelho pode mudar fora do app (a pessoa cria ou remove o bloqueio de tela nas
  // configurações do Android): confere ao abrir os Ajustes e sempre que o app volta para a tela.
  useEffect(() => {
    if (!state.supported) return undefined;
    lock.refreshDevice();
    return onAppResume(() => lock.refreshDevice());
  }, [lock, state.supported]);

  if (!state.supported) return null;

  const noScreenLock = state.device?.available === false && state.device.reason === 'no_screen_lock';
  const unsupported = state.device?.available === false && state.device.reason === 'unsupported';
  const blocked = !state.enabled && (noScreenLock || unsupported);

  // Ligar e desligar pedem, cada um, uma confirmação no aviso do sistema.
  const toggle = async (on) => {
    setProblem(null);
    const result = await lock.setEnabled(on);
    if (result.ok) {
      notify?.(on ? 'Bloqueio ativado: o app pede a confirmação ao abrir' : 'Bloqueio do app desativado');
      return;
    }
    // Cancelar não é erro: o interruptor só continua como estava.
    if (result.result === 'cancelled' || result.reason === 'no_screen_lock') return;
    setProblem(`Não foi possível ${on ? 'ativar' : 'desativar'} o bloqueio. ${describeLockFailure(result)}`);
  };

  return (
    <Section title="Segurança">
      <Card className="divide-y divide-white/6 overflow-hidden p-0!" data-security-settings>
        <label className={cx(rowClass, !blocked && 'cursor-pointer')}>
          <RowIcon Icon={Fingerprint} className={state.enabled ? 'bg-gold-400/15 text-gold-300' : GOLD_ICON} />
          <RowText
            title={LOCK_LABEL}
            hint={
              state.enabled
                ? 'Pede a digital, o rosto ou o bloqueio de tela do celular'
                : 'Com a digital, o rosto ou o bloqueio de tela do celular'
            }
          />
          <Switch
            label={LOCK_LABEL}
            checked={state.enabled}
            onChange={toggle}
            disabled={blocked}
            describedBy={blocked ? reasonId : undefined}
          />
        </label>

        {blocked && (
          <p id={reasonId} className="flex gap-2.5 bg-orange-400/8 px-3.5 py-3 text-sm leading-snug text-orange-200">
            <TriangleAlert size={16} strokeWidth={2.3} className="mt-0.5 shrink-0 text-orange-300" aria-hidden />
            {noScreenLock ? (
              <span>
                Este celular está sem bloqueio de tela. Crie um PIN, um padrão ou uma senha nas configurações do Android
                (Segurança → Bloqueio de tela) e volte aqui para ativar.
              </span>
            ) : (
              <span>Este aparelho não oferece a confirmação por digital ou bloqueio de tela.</span>
            )}
          </p>
        )}

        {state.enabled && (
          <div className="px-3.5 py-3.5">
            <div className="mb-3 flex items-center gap-2.5">
              <RowIcon Icon={TimerReset} className={GOLD_ICON} />
              <RowText id={relockLabelId} title="Bloquear de novo" hint="Depois de ficar fora do app por este tempo" />
            </div>
            {/* Botões de rádio nativos (um só marcado; as setas do teclado trocam) com cara de controle segmentado. */}
            <div role="radiogroup" aria-labelledby={relockLabelId} className="flex flex-wrap gap-1.5">
              {RELOCK_DELAYS.map((delay) => {
                const checked = delay.value === state.relock;
                return (
                  <label
                    key={delay.value}
                    className={cx(
                      'relative grid h-11 min-w-fit flex-1 cursor-pointer place-items-center whitespace-nowrap rounded-2xl px-2.5 text-sm font-bold transition-all duration-150 active:scale-[0.97] motion-reduce:transition-none',
                      'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-gold-300/85',
                      'forced-colors:border forced-colors:border-[ButtonText]',
                      checked
                        ? 'bg-gold-100 text-zinc-950 shadow-sm shadow-black/40 forced-colors:outline-3 forced-colors:-outline-offset-3 forced-colors:outline-[Highlight]'
                        : 'bg-white/5 text-zinc-300 ring-1 ring-inset ring-white/8 hover:bg-white/9',
                    )}
                  >
                    <input
                      type="radio"
                      name={relockName}
                      value={delay.value}
                      checked={checked}
                      onChange={() => lock.setRelock(delay.value)}
                      className="sr-only"
                    />
                    {delay.label}
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {state.enabled && (
          <label className={cx(rowClass, 'cursor-pointer')}>
            <RowIcon Icon={EyeOff} className={GOLD_ICON} />
            <RowText
              title={RECENTS_LABEL}
              hint="Esconde o conteúdo na lista de apps recentes e bloqueia capturas de tela"
            />
            <Switch label={RECENTS_LABEL} checked={state.hideInRecents} onChange={lock.setHideInRecents} />
          </label>
        )}

        {problem && (
          <p role="alert" className="flex gap-2.5 bg-rose-500/10 px-3.5 py-3 text-sm leading-snug text-rose-200">
            <CircleAlert size={16} strokeWidth={2.3} className="mt-0.5 shrink-0 text-rose-300" aria-hidden />
            <span>{problem}</span>
          </p>
        )}

        <p className="flex gap-2.5 bg-white/3 px-3.5 py-3 text-xs leading-snug text-zinc-400">
          <ShieldCheck size={15} strokeWidth={2.2} className="mt-px shrink-0 text-gold-300" aria-hidden />
          <span>
            Quem confere é o Android: o app nunca vê nem guarda a sua digital. Estas opções valem só neste aparelho.
          </span>
        </p>
      </Card>
    </Section>
  );
}
