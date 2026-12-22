import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/plus-jakarta-sans';
import App from './App.jsx';
import AuthGate from './components/AuthGate.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import PhotoOverlays from './components/photos/PhotoOverlays.jsx';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <AuthGate>
        <App />
        {/* Câmera e visualizador das fotos de progresso, por cima do app (components/photos). */}
        <PhotoOverlays />
      </AuthGate>
    </ErrorBoundary>
  </React.StrictMode>,
);
