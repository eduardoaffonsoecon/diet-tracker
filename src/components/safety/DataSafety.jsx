import { ChevronRight, Cloud, CloudAlert, CloudCheck, CloudUpload, Images, Smartphone } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { CLOUD_TITLE, DEVICE_TITLE } from '../../lib/data-safety.js';
import { connectFailureText } from '../../lib/drive-status.js';
import { GOLD_ICON, RowAction, RowIcon, RowText, Section, pressableRow } from '../settings-ui.jsx';
import { Card } from '../ui.jsx';
import SwitchPhoneSheet from './SwitchPhoneSheet.jsx';

// A cor de cada situação: calma quando está tudo guardado, laranja quando falta uma cópia, rosa
// quando algo parou. O texto diz o mesmo que a cor.
const TONES = {
  calm: { text: 'text-zinc-400', icon: GOLD_ICON },
  good: { text: 'text-gold-300', icon: GOLD_ICON },
  warn: { text: 'text-orange-300', icon: 'bg-orange-400/12 text-orange-400 ring-1 ring-inset ring-orange-400/20' },
  error: { text: 'text-rose-300', icon: 'bg-rose-400/12 text-rose-300 ring-1 ring-inset ring-rose-400/20' },
};
const CLOUD_ICONS = { calm: Cloud, good: CloudCheck, warn: CloudUpload, error: CloudAlert };

// Uma linha do painel: de que dados fala, onde estão, o complemento e os botões que resolvem.
function SafetyRow({ id, Icon, title, state, actions = [] }) {
  const titleId = useId();
  const tone = TONES[state.tone];
  return (
    <li
      data-safety-row={id}
      data-tone={state.tone}
      aria-labelledby={titleId}
      className="flex items-start gap-2.5 px-3.5 py-3"
    >
      <RowIcon Icon={Icon} className={tone.icon} />
      <div className="min-w-0 flex-1">
        <p id={titleId} className="text-xs font-semibold leading-snug text-zinc-400">
          {title}
        </p>
        <div role="status" aria-live="polite">
          <p data-safety-place className="mt-0.5 font-semibold leading-tight text-zinc-100">
            {state.text}
          </p>
          {state.detail && (
            <p data-safety-detail className={cx('mt-0.5 text-xs leading-snug', tone.text)}>
              {state.detail}
            </p>
          )}
        </div>
        {actions.length > 0 && <div className="mt-2.5 flex flex-wrap gap-2">{actions}</div>}
      </div>
    </li>
  );
}

// O estado mais recente, para quem espera por ele fora da renderização: a sincronização devolve o
// resultado por props, e "Preparar a troca" precisa lê-lo depois de pedir.
function useLatest(value) {
  const latest = useRef(value);
  const waiters = useRef([]);
  useEffect(() => {
    latest.current = value;
    for (const wake of waiters.current.splice(0)) wake();
  });
  const nextRender = (timeoutMs) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      waiters.current.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  // O estado depois da próxima renderização em que `done(estado)` valer (ou depois do prazo).
  return async (done, timeoutMs = 10_000) => {
    const deadline = Date.now() + timeoutMs;
    await nextRender(300);
    while (!done(latest.current) && Date.now() < deadline) await nextRender(250);
    return latest.current;
  };
}

// "Seus dados": onde está cada grupo de dados, em duas linhas, e a porta para a troca de celular.
// No topo de Ajustes → Backup e fotos.
//   safety                        de useDataSafety (os textos e a situação)
//   status, pendingCount, held    a sincronização dos registros, como o App a mostra
//   days                          quantos dias têm registro
//   onSync, onOpenPage, notify    do App: sincronizar, abrir uma página de Ajustes, mostrar um aviso
//   drive                         o estado do backup no Drive; driveActions: as ações dele, ou null
//   runBackup(onProgress)         faz o backup completo (useFullBackupRun)
//   loginOn, email                o login do app e a conta que está aberta
export default function DataSafety({
  safety,
  status,
  pendingCount,
  held,
  days,
  onSync,
  onOpenPage,
  notify,
  drive,
  driveActions,
  runBackup,
  loginOn,
  email,
}) {
  const { cloud, device } = safety;
  const [sheet, setSheet] = useState(false);
  const [backing, setBacking] = useState(false);
  const [failure, setFailure] = useState(null);
  const until = useLatest({ status, pendingCount, held, days, hasData: safety.hasData, ready: safety.ready });

  const backup = async () => {
    setFailure(null);
    setBacking(true);
    const result = await runBackup();
    setBacking(false);
    if (!result.ok) setFailure(result.message);
    else if (result.shared) {
      notify?.(
        `Backup completo guardado: ${result.photos === 1 ? '1 foto' : `${result.photos} fotos`} (${result.size})`,
      );
    }
  };

  const connect = async () => {
    setFailure(null);
    const result = await driveActions.connect();
    if (!result.ok) setFailure(connectFailureText(result.code));
  };

  const syncDrive = () => {
    setFailure(null);
    return driveActions.syncNow();
  };

  // O estado depois de uma sincronização pedida daqui: espera a tela receber o resultado.
  const readState = async () => {
    const settled = await until((state) => state.status !== 'syncing' && state.ready);
    return { ...settled, loginOn, drive: driveActions ? driveActions.status() : null };
  };

  const driveBusy = Boolean(drive?.busy) || drive?.state === 'syncing';
  const DEVICE_ACTIONS = {
    backup: (
      <RowAction key="backup" primary busy={backing} onClick={backup}>
        {backing ? 'Preparando…' : 'Fazer backup agora'}
      </RowAction>
    ),
    connect: (
      <RowAction key="connect" busy={drive?.busy === 'connecting'} onClick={connect}>
        Conectar o Drive
      </RowAction>
    ),
    reconnect: (
      <RowAction key="reconnect" primary busy={driveBusy} onClick={syncDrive}>
        Reconectar
      </RowAction>
    ),
    retry: (
      <RowAction key="retry" primary busy={driveBusy} onClick={syncDrive}>
        Sincronizar agora
      </RowAction>
    ),
  };
  const deviceActions = device.actions
    .filter((action) => driveActions || action === 'backup')
    .map((action) => DEVICE_ACTIONS[action]);
  const cloudActions = [
    cloud.action === 'sync' && (
      <RowAction key="sync" primary onClick={onSync}>
        Enviar agora
      </RowAction>
    ),
    cloud.action === 'account' && (
      <RowAction key="account" onClick={() => onOpenPage('conta')}>
        Abrir Conta
      </RowAction>
    ),
  ].filter(Boolean);

  return (
    <Section title="Seus dados">
      <Card className="overflow-hidden p-0!" data-safety>
        <ul role="list" className="divide-y divide-white/6">
          <SafetyRow
            id="cloud"
            Icon={CLOUD_ICONS[cloud.tone]}
            title={CLOUD_TITLE}
            state={cloud}
            actions={cloudActions}
          />
          <SafetyRow id="device" Icon={Images} title={DEVICE_TITLE} state={device} actions={deviceActions} />
          <li>
            <button type="button" onClick={() => setSheet(true)} data-switch-phone className={pressableRow}>
              <RowIcon Icon={Smartphone} className={GOLD_ICON} />
              <RowText title="Trocar de celular" hint="Confere tudo aqui e mostra o que fazer no novo" />
              <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
            </button>
          </li>
        </ul>
      </Card>
      {failure && (
        <p
          role="alert"
          data-safety-error
          className="mt-2 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-200 motion-safe:animate-fade-up"
        >
          {failure}
        </p>
      )}
      {/* Montada só enquanto aberta: cada abertura começa do zero. */}
      {sheet && (
        <SwitchPhoneSheet
          onClose={() => setSheet(false)}
          onSync={onSync}
          readState={readState}
          syncDrive={driveActions ? driveActions.syncNow : null}
          runBackup={runBackup}
          loginOn={loginOn}
          email={email}
          driveConnected={Boolean(drive?.connected)}
          nothingToBring={safety.ready && !safety.hasData}
        />
      )}
    </Section>
  );
}
