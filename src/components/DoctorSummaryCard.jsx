import { Copy, Share2, Stethoscope } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { cx } from '../lib/cx.js';
import { DOCTOR_PERIODS, buildDoctorSummary, formatDoctorSummary } from '../lib/doctor-summary.js';
import { sharePlatform } from '../lib/share-platform.js';
import { shareText } from '../lib/share.js';
import { useHeart, useSteps } from './steps-context.js';
import { BUTTON } from './theme.js';
import { Card, Segmented } from './ui.jsx';

// Resumo para o médico no relatório: 3, 6 ou 12 meses em números, na tela e como texto para
// compartilhar (ou copiar, no navegador). As contas e o que fica de fora estão em
// lib/doctor-summary.js. Vem recolhido e não segue o período escolhido no topo.
export default function DoctorSummaryCard({ entries, today, notify = () => {} }) {
  const titleId = useId();
  const panelId = useId();
  const { steps } = useSteps();
  const heart = useHeart();
  const [open, setOpen] = useState(false);
  const [months, setMonths] = useState(3);
  const [busy, setBusy] = useState(false);
  const native = sharePlatform.isNative();
  const summary = useMemo(
    () => (open ? buildDoctorSummary({ entries, steps, heart, today, months }) : null),
    [open, entries, steps, heart, today, months],
  );

  const send = async () => {
    if (busy || !summary) return;
    setBusy(true);
    try {
      const text = formatDoctorSummary(summary);
      const outcome = await shareText({ text, title: 'Resumo para consulta' }, sharePlatform);
      if (outcome === 'copied') notify('Resumo copiado');
      else if (outcome === 'shared') notify('Resumo compartilhado');
    } catch {
      notify(native ? 'Não foi possível compartilhar o resumo' : 'Não foi possível copiar o resumo', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card aria-labelledby={titleId} data-doctor-summary>
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gold-400/15 text-gold-300">
          <Stethoscope size={20} strokeWidth={2.2} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="font-bold leading-tight text-zinc-100">
            Resumo para o médico
          </h3>
          <p className="mt-0.5 text-sm text-zinc-400">Só os números, para levar à consulta</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={open ? 'Fechar o resumo para o médico' : 'Ver o resumo para o médico'}
          className={cx('h-11 shrink-0 rounded-2xl px-4 text-sm font-semibold', BUTTON.secondary)}
        >
          {open ? 'Fechar' : 'Ver'}
        </button>
      </div>

      <div id={panelId} hidden={!open} className="mt-4 space-y-4">
        <Segmented label="Período do resumo" options={DOCTOR_PERIODS} value={months} onChange={setMonths} />
        {open && !summary && <p className="text-sm text-zinc-400">Sem registros neste período.</p>}
        {summary && (
          <>
            <p className="text-xs text-zinc-400">
              {summary.recorded} de {summary.days} dias com registro
            </p>
            <dl className="space-y-3 text-sm">
              {summary.sections.map(({ title, lines }) => (
                <div key={title}>
                  <dt className="font-bold text-gold-200">{title}</dt>
                  {lines.map((line) => (
                    <dd key={line} className="mt-0.5 leading-snug tabular-nums text-zinc-300">
                      {line}
                    </dd>
                  ))}
                </div>
              ))}
            </dl>
            <button
              type="button"
              onClick={send}
              aria-disabled={busy || undefined}
              className={cx(
                'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-3 font-bold transition active:scale-[0.98] motion-reduce:transition-none',
                BUTTON.primary,
              )}
            >
              {native ? <Share2 size={18} strokeWidth={2.4} aria-hidden /> : <Copy size={18} aria-hidden />}
              {native ? 'Compartilhar texto' : 'Copiar texto'}
            </button>
            <p className="text-xs leading-relaxed text-zinc-400">
              Ficam de fora as anotações, a descrição das refeições, as fotos e tudo o que está só neste aparelho.
            </p>
          </>
        )}
      </div>
    </Card>
  );
}
