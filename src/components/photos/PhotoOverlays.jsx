import { lazy, Suspense, useSyncExternalStore } from 'react';
import { photoOverlays } from './overlays.js';

// As telas cheias só são baixadas quando a pessoa abre a primeira.
const PhotoCapture = lazy(() => import('./PhotoCapture.jsx'));
const PhotoViewer = lazy(() => import('./PhotoViewer.jsx'));
const PoseGuideSheet = lazy(() => import('./PoseGuide.jsx'));

// Câmera, visualizador e guia das poses, por cima do app inteiro. Montado uma vez em main.jsx,
// ao lado do <App />; quem abre e fecha é overlays.js.
//
// Cada tela tem o seu Suspense: enquanto o guia é baixado, a câmera que já está aberta por baixo
// não pode ser escondida (ela perderia o foco, e o guia não saberia para onde devolvê-lo).
export default function PhotoOverlays() {
  const { capture, viewer, guide } = useSyncExternalStore(photoOverlays.subscribe, photoOverlays.getSnapshot);
  return (
    <>
      {viewer && (
        <Suspense fallback={null}>
          <PhotoViewer key={viewer.id} request={viewer} onClose={photoOverlays.closeViewer} />
        </Suspense>
      )}
      {capture && (
        <Suspense fallback={null}>
          <PhotoCapture
            key={capture.id}
            request={capture}
            suspended={Boolean(guide)}
            onClose={photoOverlays.closeCapture}
          />
        </Suspense>
      )}
      {guide && (
        <Suspense fallback={null}>
          <PoseGuideSheet key={guide.id} pose={guide.pose} opener={guide.opener} onClose={photoOverlays.closeGuide} />
        </Suspense>
      )}
    </>
  );
}
