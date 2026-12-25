import { Copy, Share2, Stethoscope } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cx } from '../lib/cx.js';
import { DOCTOR_PERIODS, buildDoctorSummary, formatDoctorSummary } from '../lib/doctor-summary.js';
import { sharePlatform } from '../lib/share-platform.js';
import { shareText } from '../lib/share.js';
import { DisclosureRow } from './report/report-ui.jsx';
import { useHeart, useSleep, useSteps } from './steps-context.js';
import { BUTTON } from './theme.js';
import { Segmented } from './ui.jsx';

// Resumo para o médico, no cartão "Levar daqui" do relatório: 3, 6 ou 12 meses em números, na tela e
// como texto para compartilhar (ou copiar, no navegador). As contas e o que fica de fora estão em
// lib/doctor-summary.js. Vem recolhido e não segue o período escolhido no topo.
export default function DoctorSummaryCard({ entries, today, notify = () => {} }) {
  const { steps } = useSteps();
  const heart = useHeart();
  const sleep = useSleep();
  const [open, setOpen] = useState(false);
  const [months, setMonths] = useState(3);
  const [busy, setBusy] = useState(false);
  const native = sharePlatform.isNative();
  const summary = useMemo(
    () => (open ? buildDoctorSummary({ entries, steps, heart, sleep, today, months }) : null),
    [open, entries, steps, heart, sleep, today, months],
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
    <DisclosureRow
      data-doctor-summary
      Icon={Stethoscope}
      title="Resumo para o médico"
      hint="Só os números, para levar à consulta"
      open={open}
      onToggle={() => setOpen(!open)}
    >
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
    </DisclosureRow>
  );
}
