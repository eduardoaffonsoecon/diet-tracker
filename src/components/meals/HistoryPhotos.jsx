import { lazy, Suspense, useState } from 'react';
import { usePhotos } from '../photos/photo-store.js';
import { Segmented } from '../ui.jsx';
import { useMeals } from './meal-store.js';

// Cada linha do tempo só é baixada quando a pessoa a abre.
const PhotosTimeline = lazy(() => import('../photos/PhotosTimeline.jsx'));
const MealsTimeline = lazy(() => import('./MealsTimeline.jsx'));

const KINDS = [
  { value: 'body', label: 'Corpo' },
  { value: 'meals', label: 'Refeições' },
];

// Lembra o último lado escolhido neste aparelho (só uma conveniência).
const KIND_KEY = 'diet-history-photos';

function readKind() {
  try {
    const stored = localStorage.getItem(KIND_KEY);
    return KINDS.some((kind) => kind.value === stored) ? stored : null;
  } catch {
    return null;
  }
}

// Visualização "Fotos" do Histórico: as fotos de progresso (Corpo) ou o diário de refeições.
// Sem escolha anterior, abre no lado que tem fotos.
export default function HistoryPhotos({ today }) {
  const photos = usePhotos();
  const meals = useMeals();
  const [chosen, setChosen] = useState(readKind);
  const kind = chosen ?? (photos.count === 0 && meals.count > 0 ? 'meals' : 'body');

  const change = (next) => {
    setChosen(next);
    try {
      localStorage.setItem(KIND_KEY, next);
    } catch {
      // Sem armazenamento (modo privado): a escolha vale só até sair da tela.
    }
  };

  return (
    <div className="space-y-4" data-history-photos={kind}>
      <Segmented label="Quais fotos" options={KINDS} value={kind} onChange={change} />
      <Suspense fallback={null}>
        {kind === 'meals' ? <MealsTimeline today={today} /> : <PhotosTimeline today={today} />}
      </Suspense>
    </div>
  );
}
