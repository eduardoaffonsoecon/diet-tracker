import { Lock } from 'lucide-react';
import { useId, useState } from 'react';
import { cx } from '../lib/cx.js';
import { privateLog } from '../lib/private-log.js';
import DrivePlace from './DrivePlace.jsx';
import { DEFAULT_PRIVATE_LABEL, privatePrefs } from '../lib/private-prefs.js';
import { IconPicker, LabelInput, MarkBadge } from './private-ui.jsx';
import { PRIVATE_TONE } from './private-theme.js';
import { BUTTON } from './theme.js';
import { Card, Switch } from './ui.jsx';
import { usePrivateLog, usePrivatePrefs } from './use-private-log.js';

// Pergunta feita uma vez só, no primeiro uso do cartão: o nome e o ícone do registro.
// Fica dentro do <form> do Registrar, então não é um formulário: Enter no campo salva o nome
// (sem enviar o registro do dia) e os botões são type="button".
function NamePrompt({ prefs }) {
  const fieldId = useId();
  const hintId = useId();
  const [label, setLabel] = useState(prefs.label === DEFAULT_PRIVATE_LABEL ? '' : prefs.label);
  const [icon, setIcon] = useState(prefs.icon);

  const save = () => privatePrefs.rename(label, icon);

  return (
    <div
      role="group"
      aria-labelledby={`${fieldId}-label`}
      data-private-naming
      className="mt-4 rounded-2xl bg-white/4 p-3 motion-safe:animate-fade-up"
    >
      <label id={`${fieldId}-label`} htmlFor={fieldId} className="block text-sm font-bold text-zinc-100">
        Que nome você quer dar a este registro?
      </label>
      <p id={hintId} className="mt-0.5 text-xs leading-snug text-zinc-400">
        <DrivePlace
          off="O nome também fica neste aparelho, fora do banco de dados."
          on="O nome fica neste aparelho e na cópia do seu Google Drive."
        />{' '}
        Dá para mudar depois em Ajustes.
      </p>
      <LabelInput
        id={fieldId}
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault(); // não envia o formulário do dia
          save();
        }}
        placeholder={DEFAULT_PRIVATE_LABEL}
        aria-describedby={hintId}
        className="mt-3"
      />
      <IconPicker value={icon} onChange={setIcon} className="mt-3" />
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={save}
          className={cx('h-11 flex-1 rounded-2xl text-sm font-bold transition active:scale-[0.98]', BUTTON.primary)}
        >
          Salvar nome
        </button>
        <button
          type="button"
          onClick={() => privatePrefs.dismissNaming()}
          className={cx('h-11 rounded-2xl px-4 text-sm font-semibold transition-colors', BUTTON.secondary)}
        >
          Agora não
        </button>
      </div>
    </div>
  );
}

// Cartão "Registro privado" do Registrar: marca o dia escolhido num registro que fica neste
// aparelho (o backup leva junto), com o nome e o ícone que a pessoa escolheu ("Privado", enquanto
// não escolhe).
// Grava na hora, sem passar pelo formulário: não depende do Salvar nem deixa alterações pendentes.
// Vale para hoje e para dias passados; em dias futuros o cartão não aparece.
// A vibração ao alternar vem do <main> (tapOnToggle, em App.jsx), como nos outros interruptores.
export default function PrivateDayCard({ date, today }) {
  const titleId = useId();
  const prefs = usePrivatePrefs();
  const log = usePrivateLog();
  const [used, setUsed] = useState(false);

  if (!prefs.enabled || !date || date > today) return null;
  const marked = log.has(date);
  // Primeiro uso: o registro ainda não tem nome e a pessoa acabou de marcar (ou já marcou) um dia.
  const asking = !prefs.named && (used || log.dates.length > 0);

  const toggle = (on) => {
    privateLog.set(date, on, { today });
    setUsed(true);
  };

  return (
    <Card aria-labelledby={titleId} data-private-card className="print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
        <h3 id={titleId} className="flex items-center gap-1.5 font-bold leading-tight text-zinc-100">
          <Lock size={15} strokeWidth={2.4} className="text-zinc-400" aria-hidden />
          Registro privado
        </h3>
        <p className="text-xs text-zinc-400">
          <DrivePlace
            off="Fica neste aparelho, fora do banco de dados. O backup leva junto."
            on="Fica neste aparelho e no seu Google Drive."
          />
        </p>
      </div>

      <div className="mt-3 flex items-center gap-3">
        <MarkBadge icon={prefs.icon} filled={marked} />
        <div className="min-w-0 flex-1">
          <p data-private-label className="truncate font-bold leading-tight text-zinc-100">
            {prefs.label}
          </p>
          <p className={cx('text-sm', marked ? PRIVATE_TONE.text : 'text-zinc-400')}>
            {marked ? 'Marcado neste dia' : 'Não marcado'}
          </p>
        </div>
        <Switch label={prefs.label} checked={marked} onChange={toggle} activeClass={PRIVATE_TONE.toggle} />
      </div>

      {asking && <NamePrompt prefs={prefs} />}

      {!privateLog.persistent() && (
        <p role="status" className="mt-3 rounded-xl bg-white/4 px-3 py-2 text-xs leading-snug text-zinc-300">
          Este navegador não deixou gravar no aparelho. A marcação vale só enquanto o app estiver aberto.
        </p>
      )}
    </Card>
  );
}
