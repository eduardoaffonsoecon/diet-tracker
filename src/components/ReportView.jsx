import { useMemo } from 'react';
import { RANGE_OPTIONS } from '../lib/constants.js';
import { todayISO } from '../lib/dates.js';
import { filterByRange } from '../lib/stats.js';
import { hasWeight } from '../lib/weight.js';
import BodyTab from './report/BodyTab.jsx';
import DaysTab from './report/DaysTab.jsx';
import EmptyReport from './report/EmptyReport.jsx';
import LongTermTab from './report/LongTermTab.jsx';
import { useReportChoice } from './report/report-choice.js';
import ReportTabs from './report/ReportTabs.jsx';
import SummaryTab from './report/SummaryTab.jsx';
import ShareReport from './ShareReport.jsx';
import { useHeart } from './steps-context.js';
import { PageTitle, Segmented } from './ui.jsx';

// Aba Relatório, dividida em abas internas. O período e o botão Compartilhar (que usa o mesmo
// período) só aparecem nas abas em que o período muda alguma coisa.
export default function ReportView({ entries, today = todayISO(), userId, onRegister, onSettingsChange, notify }) {
  const [tab, setTab] = useReportChoice('tab');
  const [range, setRange] = useReportChoice('range');
  const periodEntries = useMemo(() => filterByRange(entries, range, today), [entries, range, today]);
  const weighed = useMemo(() => entries.some(hasWeight), [entries]);
  const heart = useHeart();
  const measuredHeart = Object.keys(heart).length > 0;

  if (entries.length === 0) {
    return (
      <div className="motion-safe:animate-fade-up">
        <PageTitle title="Relatório" />
        <EmptyReport onRegister={onRegister} />
      </div>
    );
  }

  const usesPeriod = { summary: true, days: true, body: weighed || measuredHeart, long: false }[tab];
  const shared = { entries, periodEntries, range, today };
  const tabs = [
    { id: 'summary', label: 'Resumo', content: <SummaryTab {...shared} userId={userId} notify={notify} /> },
    { id: 'days', label: 'Dia a dia', content: <DaysTab {...shared} /> },
    { id: 'body', label: 'Corpo', content: <BodyTab {...shared} onSettingsChange={onSettingsChange} /> },
    { id: 'long', label: 'Longo prazo', content: <LongTermTab entries={entries} today={today} /> },
  ];

  return (
    <div>
      <PageTitle
        title="Relatório"
        subtitle={`${usesPeriod ? `${periodEntries.length} de ` : ''}${entries.length} ${entries.length === 1 ? 'registro' : 'registros'}`}
        right={
          usesPeriod &&
          periodEntries.length > 0 && <ShareReport entries={entries} range={range} today={today} notify={notify} />
        }
      />
      <ReportTabs label="Partes do relatório" tabs={tabs} value={tab} onChange={setTab}>
        {usesPeriod && <Segmented label="Período" options={RANGE_OPTIONS} value={range} onChange={setRange} />}
      </ReportTabs>
    </div>
  );
}
