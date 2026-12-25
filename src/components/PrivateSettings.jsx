import { EyeOff, Lock } from 'lucide-react';
import { useId, useState } from 'react';
import { cx } from '../lib/cx.js';
import DrivePlace from './DrivePlace.jsx';
import { PRIVATE_LABEL_MAX, normalizeLabel, privatePrefs } from '../lib/private-prefs.js';
import { IconPicker, LabelInput } from './private-ui.jsx';
import { GOLD_ICON, LearnMore, RowIcon, RowText, rowClass } from './settings-ui.jsx';
import { Card, Switch } from './ui.jsx';
import { usePrivatePrefs } from './use-private-log.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Nome do registro: grava ao sair do campo (ou com Enter). Vazio volta para "Privado".
function NameField({ label }) {
  const fieldId = useId();
  const hintId = useId();
  const [draft, setDraft] = useState(label);

  const commit = () => {
    if (normalizeLabel(draft) === label) return setDraft(label);
    setDraft(privatePrefs.rename(draft).label);
  };

  return (
    <div>
      <label htmlFor={fieldId} className="block font-semibold leading-tight text-zinc-100">
        Nome do registro
      </label>
      <p id={hintId} className="mt-0.5 text-xs leading-snug text-zinc-400">
        Até {PRIVATE_LABEL_MAX} caracteres
      </p>
      <LabelInput
        id={fieldId}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        aria-describedby={hintId}
        className="mt-2.5"
      />
    </div>
  );
}

// Registro privado, nos Ajustes: liga e desliga, dá nome e ícone a ele e esconde os números do
// relatório. Tudo aqui fica neste aparelho (lib/private-prefs.js): não entra nos ajustes
// sincronizados.
export default function PrivateSettings() {
  const iconLabelId = useId();
  const prefs = usePrivatePrefs();

  return (
    <div>
      <Card data-private-settings className="divide-y divide-white/6 overflow-hidden p-0!">
        {/* O rótulo cobre a linha inteira: tocar em qualquer ponto alterna o switch. */}
        <label className={cx(rowClass, 'cursor-pointer')}>
          <RowIcon Icon={Lock} className={GOLD_ICON} />
          <RowText
            title="Registro privado"
            hint={prefs.enabled ? 'No Registrar, no relatório e no calendário' : 'Os dias marcados continuam guardados'}
          />
          <Switch
            label="Registro privado"
            checked={prefs.enabled}
            onChange={(enabled) => privatePrefs.set({ enabled })}
          />
        </label>

        {prefs.enabled && (
          <>
            <div className="space-y-4 px-3.5 py-3.5">
              <NameField key={prefs.label} label={prefs.label} />
              <div>
                <p id={iconLabelId} className="font-semibold leading-tight text-zinc-100">
                  Ícone
                </p>
                <IconPicker
                  label="Ícone do registro"
                  value={prefs.icon}
                  onChange={(icon) => privatePrefs.setIcon(icon)}
                  className="mt-2.5"
                />
              </div>
            </div>

            <label className={cx(rowClass, 'cursor-pointer')}>
              <RowIcon Icon={EyeOff} className={GOLD_ICON} />
              <RowText title="Ocultar números no relatório" hint="Só aparecem ao tocar em Mostrar" />
              <Switch
                label="Ocultar números no relatório"
                checked={prefs.hideNumbers}
                onChange={(hideNumbers) => privatePrefs.set({ hideNumbers })}
              />
            </label>
          </>
        )}
      </Card>
      <LearnMore
        Icon={Lock}
        className="mt-1"
        summary={
          <DrivePlace
            off="Fica só neste aparelho e se perde sem backup."
            on="Fica neste aparelho e na cópia do seu Google Drive."
          />
        }
      >
        Os dias marcados, o nome e o ícone ficam fora do banco de dados e não entram no resumo compartilhado nem no CSV.
        O backup completo leva junto.
      </LearnMore>
    </div>
  );
}

// Linha da prévia de "Importar backup": o que o arquivo muda no registro privado deste aparelho.
// `plan` vem de usePrivateImport (use-private-log.js). Entre o arquivo e o aparelho, vale o mais
// novo de cada dia: um dia desmarcado depois, em outro aparelho, é desmarcado aqui também.
export function PrivateImportNote({ plan, className }) {
  if (plan.total === 0 && !plan.pending) return null;
  const changes = [
    plan.newDays > 0 && plural(plan.newDays, 'dia novo entra', 'dias novos entram'),
    plan.removedDays > 0 && plural(plan.removedDays, 'dia é desmarcado', 'dias são desmarcados'),
  ].filter(Boolean);
  const days = changes.length
    ? `${changes.join(' e ')} neste aparelho.`
    : plan.total > 0
      ? `${plural(plan.total, 'dia', 'dias')} no arquivo; nada muda neste aparelho.`
      : null;
  const identity =
    plan.rename && plan.icon
      ? `O nome "${plan.label}" e o ícone vêm junto.`
      : plan.rename
        ? `O nome "${plan.label}" vem junto.`
        : plan.icon
          ? 'O ícone vem junto.'
          : null;
  return (
    <p
      data-private-import
      className={cx('flex gap-2 rounded-2xl bg-white/5 px-3 py-2.5 text-xs leading-snug text-zinc-200', className)}
    >
      <Lock size={16} className="mt-px shrink-0 text-zinc-400" aria-hidden />
      <span>Registro privado: {[days, identity].filter(Boolean).join(' ')}</span>
    </p>
  );
}
