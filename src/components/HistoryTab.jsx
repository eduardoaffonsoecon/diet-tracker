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
// O título e o seletor ficam sempre no mesmo lugar da árvore: trocar de visualização
// não remonta o seletor, e o foco continua no botão tocado. As demais props seguem para a lista.
export default function HistoryTab({ entries, today, onEdit, ...listProps }) {
  const [mode, setMode] = useState(readMode);
  // Só anima a troca de visualização; ao abrir a aba, a página inteira já entra animada.
  const [switched, setSwitched] = useState(false);
  const showCalendar = entries.length > 0 && mode === 'calendar';

  const changeMode = (next) => {
    setMode(next);
    setSwitched(true);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // Sem armazenamento (modo privado): a escolha vale só até sair da aba.
    }
  };

  return (
    <div className="motion-safe:animate-fade-up">
      <PageTitle
        title="Histórico"
        subtitle={
          entries.length > 0 && `${entries.length} ${entries.length === 1 ? 'dia registrado' : 'dias registrados'}`
        }
      />
      {entries.length > 0 && (
        <div className="mb-4">
          <Segmented label="Visualização do histórico" options={MODES} value={mode} onChange={changeMode} />
        </div>
      )}
      <div key={showCalendar ? 'calendar' : 'list'} className={switched ? 'motion-safe:animate-fade-up' : undefined}>
        {showCalendar ? (
          <CalendarHeatmap entries={entries} today={today} onEdit={onEdit} />
        ) : (
          <HistoryView {...listProps} entries={entries} today={today} onEdit={onEdit} />
        )}
      </div>
    </div>
  );
}
