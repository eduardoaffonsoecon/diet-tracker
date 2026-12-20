import { useState } from 'react';
import CalendarHeatmap from './CalendarHeatmap.jsx';
import HistoryView from './HistoryView.jsx';
import { PageTitle, Segmented } from './ui.jsx';

const MODES = [
  { value: 'list', label: 'Lista' },
  { value: 'calendar', label: 'Calendário' },
];

// Lembra a última visualização escolhida neste aparelho (só uma conveniência).
const MODE_KEY = 'diet-history-mode';

function readMode() {
  try {
    return localStorage.getItem(MODE_KEY) === 'calendar' ? 'calendar' : 'list';
  } catch {
    return 'list';
  }
}

// Aba Histórico: alterna entre a lista de registros (HistoryView) e o calendário do mês.
// As demais props seguem direto para a lista.
export default function HistoryTab({ entries, today, onEdit, ...listProps }) {
  const [mode, setMode] = useState(readMode);

  const changeMode = (next) => {
    setMode(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // Sem armazenamento (modo privado): a escolha vale só até sair da aba.
    }
  };

  const toolbar = (
    <div className="mb-4">
      <Segmented label="Visualização do histórico" options={MODES} value={mode} onChange={changeMode} />
    </div>
  );

  if (entries.length === 0 || mode === 'list') {
    return (
      <HistoryView
        {...listProps}
        entries={entries}
        today={today}
        onEdit={onEdit}
        toolbar={entries.length > 0 && toolbar}
      />
    );
  }

  return (
    <div className="motion-safe:animate-fade-up">
      <PageTitle
        title="Histórico"
        subtitle={`${entries.length} ${entries.length === 1 ? 'dia registrado' : 'dias registrados'}`}
      />
      {toolbar}
      <CalendarHeatmap entries={entries} today={today} onEdit={onEdit} />
    </div>
  );
}
