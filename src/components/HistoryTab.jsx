import { lazy, Suspense, useState } from 'react';
import CalendarHeatmap from './CalendarHeatmap.jsx';
import HistoryView from './HistoryView.jsx';
import { useMeals } from './meals/meal-store.js';
import { usePhotos } from './photos/photo-store.js';
import { PageTitle, Segmented } from './ui.jsx';

// As fotos (de progresso e das refeições) só são baixadas quando a pessoa abre "Fotos".
const HistoryPhotos = lazy(() => import('./meals/HistoryPhotos.jsx'));

const MODES = [
  { value: 'list', label: 'Lista' },
  { value: 'calendar', label: 'Calendário' },
  { value: 'photos', label: 'Fotos' },
];

// Lembra a última visualização escolhida neste aparelho (só uma conveniência).
const MODE_KEY = 'diet-history-mode';

function readMode() {
  try {
    const stored = localStorage.getItem(MODE_KEY);
    return MODES.some((mode) => mode.value === stored) ? stored : 'list';
  } catch {
    return 'list';
  }
}

// Aba Histórico: alterna entre a lista de registros (HistoryView), o calendário do mês e as fotos
// de progresso e das refeições (que ficam só neste aparelho e não dependem de haver registros).
// O título e o seletor ficam sempre no mesmo lugar da árvore: trocar de visualização
// não remonta o seletor, e o foco continua no botão tocado. As demais props seguem para a lista.
export default function HistoryTab({ entries, today, onEdit, ...listProps }) {
  const [mode, setMode] = useState(readMode);
  // Só anima a troca de visualização; ao abrir a aba, a página inteira já entra animada.
  const [switched, setSwitched] = useState(false);
  // "Editar" mostra as lixeiras da lista: excluir é raro, e uma lixeira por linha só faz barulho.
  const [editing, setEditing] = useState(false);
  const photos = usePhotos();
  const meals = useMeals();
  const view = mode === 'photos' ? 'photos' : entries.length > 0 && mode === 'calendar' ? 'calendar' : 'list';
  // Sem registros, o seletor só aparece se houver fotos para ver (ou se a pessoa já está nelas).
  const showModes = entries.length > 0 || photos.count > 0 || meals.count > 0 || mode === 'photos';

  const changeMode = (next) => {
    setMode(next);
    setEditing(false);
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
        right={
          view === 'list' &&
          entries.length > 0 && (
            <button
              type="button"
              onClick={() => setEditing((on) => !on)}
              className="-mr-2 flex min-h-11 items-center rounded-xl px-3 text-sm font-bold text-gold-300 transition-colors hover:bg-white/6"
            >
              {editing ? 'Concluir' : 'Editar'}
              <span className="sr-only">{editing ? ' a edição' : ' a lista'}</span>
            </button>
          )
        }
      />
      {showModes && (
        <div className="mb-4">
          <Segmented label="Visualização do histórico" options={MODES} value={mode} onChange={changeMode} />
        </div>
      )}
      <div key={view} className={switched ? 'motion-safe:animate-fade-up' : undefined}>
        {view === 'photos' ? (
          <Suspense fallback={null}>
            <HistoryPhotos today={today} />
          </Suspense>
        ) : view === 'calendar' ? (
          <CalendarHeatmap entries={entries} today={today} onEdit={onEdit} />
        ) : (
          <HistoryView {...listProps} entries={entries} today={today} onEdit={onEdit} editing={editing} />
        )}
      </div>
    </div>
  );
}
