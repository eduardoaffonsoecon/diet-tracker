import { Download, FileSpreadsheet } from 'lucide-react';
import { useId, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { entriesToCSV } from '../../lib/csv.js';
import { formatDayMonth, todayISO } from '../../lib/dates.js';
import { exerciseName, hasExercise } from '../../lib/entries.js';
import { isNativeApp } from '../../native/index.js';
import { exportCSV, exportFailure } from '../data-export.js';
import DoctorSummaryCard from '../DoctorSummaryCard.jsx';
import { useSettings } from '../settings-context.js';
import { useHeart, useSteps } from '../steps-context.js';
import { BUTTON } from '../theme.js';
import { Card } from '../ui.jsx';
import { DisclosureRow } from './report-ui.jsx';

const PREVIEW_ROWS = 5;

// Os últimos registros do período, com as primeiras colunas do arquivo.
function CsvPreview({ entries }) {
  const last = entries.slice(-PREVIEW_ROWS).reverse();
  return (
    <div className="overflow-hidden rounded-2xl border border-white/6">
      {/* Rolável pelo teclado: a tabela é mais larga que a tela do celular. */}
      <div
        tabIndex={0}
        role="region"
        aria-label="Prévia do CSV"
        className="thin-scrollbar overflow-x-auto rounded-t-2xl outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold-300/85"
      >
        <table className="w-full text-left text-xs">
          <thead className="bg-white/5 text-zinc-400">
            <tr>
              {['Data', 'Dieta', 'Exercício', 'Min', 'Sono', 'Estudo', 'Livre'].map((h) => (
                <th key={h} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-zinc-300">
            {last.map((e) => (
              <tr key={e.id} className="border-t border-white/4">
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatDayMonth(e.date)}</td>
                <td className="px-3 py-2">{e.diet ? 'Sim' : 'Não'}</td>
                <td className="px-3 py-2">{hasExercise(e) ? exerciseName(e) : '–'}</td>
                <td className="px-3 py-2 tabular-nums">{hasExercise(e) ? e.exerciseMinutes : 0}</td>
                <td className="whitespace-nowrap px-3 py-2">{e.sleepCategory || '–'}</td>
                <td className="whitespace-nowrap px-3 py-2">{e.studied ? e.studyHours || 'Sim' : 'Não'}</td>
                <td className="px-3 py-2">{e.cheatMeal ? 'Sim' : 'Não'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {entries.length > last.length && (
        <p className="border-t border-white/4 px-3 py-2 text-[11px] text-zinc-400">
          Os {last.length} mais recentes de {entries.length}
        </p>
      )}
    </div>
  );
}

// Fim do Resumo: o que serve para levar os dados para fora do app, sem ocupar a tela de todo dia. O
// resumo para o médico não depende do período do topo; o CSV leva os registros dele, por isso some
// quando não há nenhum. O registro privado fica em outra aba (Longo prazo), longe daqui.
export default function TakeAwayCard({ entries, periodEntries, today, userId, notify }) {
  const titleId = useId();
  const { steps } = useSteps();
  const heart = useHeart();
  const { habits } = useSettings();
  const [csvOpen, setCsvOpen] = useState(false);
  const count = periodEntries.length;

  // No navegador, um download; no app Android, a folha de compartilhamento (a WebView não baixa).
  const sendCSV = async () => {
    try {
      await exportCSV(`dieta_${userId}_${todayISO()}.csv`, entriesToCSV(periodEntries, steps, heart, habits));
    } catch (error) {
      notify?.(exportFailure(error), 'error');
    }
  };

  return (
    <Card aria-labelledby={titleId} data-take-away className="pb-1.5">
      <h3 id={titleId} className="mb-1 font-bold text-zinc-100">
        Levar daqui
      </h3>
      <div className="divide-y divide-white/6">
        <DoctorSummaryCard entries={entries} today={today} notify={notify} />
        {count > 0 && (
          <DisclosureRow
            Icon={FileSpreadsheet}
            title="Exportar dados"
            hint={`CSV com ${count === 1 ? 'o registro' : `os ${count} registros`} do período`}
            open={csvOpen}
            onToggle={() => setCsvOpen(!csvOpen)}
          >
            {csvOpen && <CsvPreview entries={periodEntries} />}
            <button
              type="button"
              onClick={sendCSV}
              className={cx(
                'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-3 font-bold transition active:scale-[0.98] motion-reduce:transition-none',
                BUTTON.primary,
              )}
            >
              <Download size={18} strokeWidth={2.4} aria-hidden /> {isNativeApp() ? 'Exportar CSV' : 'Baixar CSV'}
            </button>
          </DisclosureRow>
        )}
      </div>
    </Card>
  );
}
