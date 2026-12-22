import {
  ChevronRight,
  Cloud,
  CloudAlert,
  CloudCheck,
  CloudOff,
  CloudUpload,
  ExternalLink,
  Images,
  RefreshCw,
  Trash2,
  Unplug,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { DRIVE_CONFIGURED, driveBackup, prepareDriveAuth } from '../drive.js';
import { cx } from '../lib/cx.js';
import {
  connectFailureText,
  describeDriveStatus,
  describeErase,
  describeRemote,
  eraseFailureText,
} from '../lib/drive-status.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { GOLD_ICON, RowAction, RowIcon, RowText, Section, pressableRow, rowClass } from './settings-ui.jsx';
import { Card, Spinner } from './ui.jsx';
import { useDriveBackup, useNow } from './use-drive-backup.js';

const README_URL = 'https://github.com/eduardoaffonsoecon/diet-tracker#backup-no-google-drive';

const COVERED = 'Fotos de progresso e registro privado';

// A cor do texto e o ícone da linha de situação, por tom (lib/drive-status.js).
const TONES = {
  ok: { Icon: CloudCheck, text: 'text-gold-300', icon: GOLD_ICON },
  busy: { Icon: CloudUpload, text: 'text-zinc-300', icon: GOLD_ICON },
  wait: { Icon: CloudOff, text: 'text-zinc-400', icon: GOLD_ICON },
  warn: {
    Icon: CloudAlert,
    text: 'text-orange-300',
    icon: 'bg-orange-400/12 text-orange-400 ring-1 ring-inset ring-orange-400/20',
  },
  error: {
    Icon: CloudAlert,
    text: 'text-rose-300',
    icon: 'bg-rose-400/12 text-rose-300 ring-1 ring-inset ring-rose-400/20',
  },
};

// Sem ID de cliente (config.js): o backup ainda não existe neste app. Diz o que falta.
function DriveOffCard() {
  const titleId = useId();
  return (
    <Section title="Backup no Google Drive">
      <Card data-drive-off aria-labelledby={titleId} className="flex items-start gap-3">
        <RowIcon Icon={CloudOff} className="bg-orange-400/12 text-orange-400 ring-1 ring-inset ring-orange-400/20" />
        <div className="min-w-0 flex-1">
          <h4 id={titleId} className="font-semibold leading-tight text-zinc-100">
            Backup automático desligado
          </h4>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            O app já sabe guardar as fotos de progresso e o registro privado no seu Google Drive, mas o backup está
            desligado: falta configurar o projeto no Google Cloud e pôr o ID de cliente no app. Até lá, nada é enviado
            ao Google e tudo continua só neste aparelho.
          </p>
          <a
            href={README_URL}
            target="_blank"
            rel="noreferrer"
            className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-gold-300 transition-colors motion-reduce:transition-none hover:text-gold-200"
          >
            Ver o passo a passo
            <ExternalLink size={14} strokeWidth={2.4} aria-hidden />
            <span className="sr-only">(abre em outra janela)</span>
          </a>
        </div>
      </Card>
    </Section>
  );
}

// A situação do backup: o texto muda sozinho e é anunciado com calma (role="status").
function StatusText({ described, id }) {
  return (
    <span
      id={id}
      role="status"
      aria-live="polite"
      data-drive-status
      className={cx('mt-0.5 block text-xs leading-snug', TONES[described.tone].text)}
    >
      {described.text}
    </span>
  );
}

// Linha da seção "Fotos de progresso": a situação do backup, para quem olha as fotos.
export function DrivePhotosHint() {
  const status = useDriveBackup();
  const now = useNow(status.connected);
  if (!DRIVE_CONFIGURED || !status.connected) return null;
  const described = describeDriveStatus(status, now);
  const tone = TONES[described.tone];
  return (
    <div className={rowClass} data-photos-drive-hint>
      <RowIcon Icon={tone.Icon} className={tone.icon} />
      <RowText title="Backup no Google Drive" hint={described.text} />
    </div>
  );
}

// Escolha do que fazer com a cópia do Drive ao desconectar.
function CopyChoice({ value, onChange, remote }) {
  const name = useId();
  const options = [
    {
      id: 'keep',
      title: 'Manter a cópia no Drive',
      hint: 'As fotos e o registro continuam lá e voltam quando você conectar de novo, aqui ou em outro celular.',
    },
    {
      id: 'erase',
      title: 'Apagar a cópia do Drive',
      hint: `Apaga do Drive ${describeErase(remote)}. O que está neste aparelho continua aqui.`,
    },
  ];
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-zinc-200">O que fazer com a cópia que está no Drive?</legend>
      <div className="space-y-2">
        {options.map((option) => (
          <label
            key={option.id}
            className={cx(
              'flex cursor-pointer items-start gap-3 rounded-2xl border px-3 py-2.5 transition-colors motion-reduce:transition-none',
              'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-gold-300/85',
              value === option.id ? 'border-gold-400/40 bg-gold-400/8' : 'border-white/8 bg-white/3',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={value === option.id}
              onChange={() => onChange(option.id)}
              className="mt-1 h-4 w-4 shrink-0 accent-gold-400"
            />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-zinc-100">{option.title}</span>
              <span className="mt-0.5 block text-xs leading-snug text-zinc-400">{option.hint}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// Seção "Backup no Google Drive" dos Ajustes: conectar, a situação em palavras simples, o que é
// guardado, sincronizar agora e desconectar (mantendo ou apagando a cópia do Drive).
export default function DriveBackupSection({ notify }) {
  const status = useDriveBackup();
  const now = useNow(status.connected);
  const statusId = useId();
  const [failure, setFailure] = useState(null);
  // null (fechado) | 'choose' (manter ou apagar) | 'confirm-erase' (a confirmação de apagar)
  const [dialog, setDialog] = useState(null);
  const [choice, setChoice] = useState('keep');

  // No navegador, o script do Google precisa estar carregado antes do toque (a janela dele é um
  // pop-up). Só em builds com o backup configurado, e só com esta seção na tela.
  useEffect(() => {
    if (DRIVE_CONFIGURED) prepareDriveAuth();
  }, []);

  if (!DRIVE_CONFIGURED) return <DriveOffCard />;

  const described = describeDriveStatus(status, now);
  const tone = TONES[described.tone];
  const working = Boolean(status.busy) || status.state === 'syncing';
  const remote = describeRemote(status.remote);

  const connect = async () => {
    setFailure(null);
    const result = await driveBackup.connect();
    if (!result.ok) setFailure(connectFailureText(result.code));
  };

  const syncNow = () => {
    setFailure(null);
    driveBackup.syncNow();
  };

  const openDisconnect = () => {
    setFailure(null);
    setChoice('keep');
    setDialog('choose');
  };

  const disconnect = async (erase) => {
    const result = await driveBackup.disconnect({ erase });
    setDialog(null);
    if (result.ok) {
      notify?.(erase ? 'Backup desligado e cópia do Drive apagada' : 'Backup no Drive desligado neste aparelho');
    } else {
      setFailure(erase ? eraseFailureText(result) : 'Não deu para desconectar agora. Tente de novo.');
    }
  };

  const confirmChoice = () => {
    if (choice === 'erase') setDialog('confirm-erase');
    else disconnect(false);
  };

  const alert = failure && (
    <p
      role="alert"
      data-drive-error
      className="mt-2 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-200 motion-safe:animate-fade-up"
    >
      {failure}
    </p>
  );

  if (!status.connected) {
    const connecting = status.busy === 'connecting';
    return (
      <Section title="Backup no Google Drive">
        <Card className="overflow-hidden p-0!" data-drive-backup data-drive-state="off">
          <div className={rowClass}>
            <RowIcon Icon={Cloud} className={GOLD_ICON} />
            <RowText title="Google Drive" hint={`${COVERED}, guardados sozinhos no seu Drive`} />
            <RowAction primary busy={connecting} onClick={connect} label="Conectar ao Google Drive">
              {connecting ? 'Conectando…' : 'Conectar'}
            </RowAction>
          </div>
        </Card>
        {alert}
        <p className="mt-2 px-1 text-xs leading-snug text-zinc-400">
          A cópia fica numa pasta oculta do app no seu Google Drive, que só este app enxerga. O app não vê seus outros
          arquivos. A sincronização acontece com o app aberto.
        </p>
      </Section>
    );
  }

  const reconnect = described.action === 'reconnect';
  const statusRow = (
    <>
      <RowIcon Icon={tone.Icon} className={tone.icon} />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold leading-tight text-zinc-100">Google Drive</span>
        <StatusText described={described} id={statusId} />
      </span>
      {working ? (
        <Spinner size={18} className="shrink-0 text-gold-300" />
      ) : (
        reconnect && <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
      )}
    </>
  );

  return (
    <Section title="Backup no Google Drive">
      <Card className="divide-y divide-white/6 overflow-hidden p-0!" data-drive-backup data-drive-state={status.state}>
        {reconnect ? (
          <button type="button" onClick={syncNow} className={pressableRow} data-drive-reconnect>
            {statusRow}
          </button>
        ) : (
          <div className={rowClass}>{statusRow}</div>
        )}

        <div className={rowClass}>
          <RowIcon Icon={Images} className={GOLD_ICON} />
          <RowText title="O que é guardado" hint={remote ? `${COVERED}. No Drive agora: ${remote}.` : COVERED} />
        </div>

        <button
          type="button"
          onClick={working ? undefined : syncNow}
          aria-disabled={working}
          aria-describedby={statusId}
          className={cx(pressableRow, working && 'opacity-60')}
          data-drive-sync
        >
          <RowIcon Icon={RefreshCw} className={GOLD_ICON} />
          <RowText title="Sincronizar agora" hint="Envia o que mudou aqui e busca o que mudou em outro aparelho" />
          <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
        </button>

        <button
          type="button"
          onClick={status.busy ? undefined : openDisconnect}
          aria-disabled={Boolean(status.busy)}
          className={cx(pressableRow, status.busy && 'opacity-60')}
          data-drive-disconnect
        >
          <RowIcon Icon={Unplug} className={GOLD_ICON} />
          <RowText title="Desconectar" hint="Para de sincronizar neste aparelho. Nada daqui é apagado" />
          <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
        </button>
      </Card>
      {alert}
      <p className="mt-2 px-1 text-xs leading-snug text-zinc-400">
        A cópia fica numa pasta oculta do app no seu Google Drive, que só este app enxerga. A sincronização acontece com
        o app aberto. Num celular novo, conecte a mesma conta e tudo volta.
      </p>

      <ConfirmDialog
        open={dialog === 'choose'}
        Icon={Unplug}
        iconClass={GOLD_ICON}
        title="Desconectar do Google Drive"
        description="Este aparelho para de enviar e de buscar mudanças. As fotos e o registro que estão aqui continuam aqui."
        confirmLabel={choice === 'erase' ? 'Continuar' : 'Desconectar'}
        busyLabel="Desconectando…"
        busy={status.busy === 'disconnecting'}
        onConfirm={confirmChoice}
        onCancel={() => setDialog(null)}
      >
        <CopyChoice value={choice} onChange={setChoice} remote={status.remote} />
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'confirm-erase'}
        Icon={Trash2}
        iconClass="bg-rose-400/15 text-rose-300"
        title="Apagar a cópia do Drive?"
        description={`Serão apagados do seu Google Drive: ${describeErase(status.remote)}. Não dá para desfazer. Nada é apagado deste aparelho. Se outro aparelho também estiver conectado, desconecte-o antes: ele enviaria tudo de novo.`}
        confirmLabel="Apagar e desconectar"
        busyLabel="Apagando…"
        busy={status.busy === 'erasing'}
        onConfirm={() => disconnect(true)}
        onCancel={() => setDialog(null)}
      />
    </Section>
  );
}
