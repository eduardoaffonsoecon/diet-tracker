import { lazy, Suspense, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { mealOverlays } from './meal-overlays.js';
import MealUndo from './MealUndo.jsx';

// As telas cheias só são baixadas quando a pessoa abre a primeira.
const MealCapture = lazy(() => import('./MealCapture.jsx'));
const MealViewer = lazy(() => import('./MealViewer.jsx'));

// Câmera e visualizador do diário de refeições, por cima do app inteiro, e o aviso de "Desfazer"
// de uma exclusão. Montado uma vez em main.jsx, ao lado do <App />; quem abre e fecha é
// meal-overlays.js.
export default function MealOverlays() {
  const { capture, viewer, undo } = useSyncExternalStore(mealOverlays.subscribe, mealOverlays.getSnapshot);
  return (
    <>
      {viewer && (
        <Suspense fallback={null}>
          <MealViewer key={viewer.id} request={viewer} onClose={mealOverlays.closeViewer} />
        </Suspense>
      )}
      {capture && (
        <Suspense fallback={null}>
          <MealCapture key={capture.id} request={capture} onClose={mealOverlays.closeCapture} />
        </Suspense>
      )}
      {/* Com o visualizador aberto, o aviso fica dentro dele (ao alcance do teclado). Fechado o
          visualizador (a última foto foi excluída), flutua acima da navegação e do botão Salvar. */}
      {undo &&
        !viewer &&
        createPortal(
          <div
            data-meal-undo-stack
            className="pointer-events-none fixed inset-x-0 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-2 [@media(max-height:700px)]:bottom-[calc(8rem+env(safe-area-inset-bottom))] [@media(max-height:32rem)]:bottom-[calc(4.75rem+env(safe-area-inset-bottom))]"
          >
            <MealUndo undo={undo} className="pointer-events-auto" />
          </div>,
          document.body,
        )}
      {/* Sempre montada: quem anuncia a exclusão é esta região, não o aviso que aparece e some. É uma
          região viva sem o papel "status": o do app continua sendo o único da tela (App.jsx). */}
      <p aria-live="polite" aria-atomic="true" className="sr-only" data-meal-announcer>
        {undo ? <span key={undo.id}>{undo.spoken}. Desfazer disponível</span> : null}
      </p>
    </>
  );
}
