import { lazy, Suspense, useSyncExternalStore } from 'react';
import { photoOverlays } from './overlays.js';

// As telas cheias só são baixadas quando a pessoa abre a primeira.
const PhotoCapture = lazy(() => import('./PhotoCapture.jsx'));
const PhotoViewer = lazy(() => import('./PhotoViewer.jsx'));
const PoseGuideSheet = lazy(() => import('./PoseGuide.jsx'));

// Câmera, visualizador e guia das poses, por cima do app inteiro. Montado uma vez em main.jsx,
// ao lado do <App />; quem abre e fecha é overlays.js.
export default function PhotoOverlays() {
  const { capture, viewer, guide } = useSyncExternalStore(photoOverlays.subscribe, photoOverlays.getSnapshot);
  return (
    <Suspense fallback={null}>
      {viewer && <PhotoViewer key={viewer.id} request={viewer} onClose={photoOverlays.closeViewer} />}
      {capture && (
        <PhotoCapture
          key={capture.id}
          request={capture}
          suspended={Boolean(guide)}
          onClose={photoOverlays.closeCapture}
        />
      )}
      {guide && <PoseGuideSheet key={guide.id} pose={guide.pose} onClose={photoOverlays.closeGuide} />}
    </Suspense>
  );
}
