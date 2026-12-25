import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/plus-jakarta-sans';
import App from './App.jsx';
import { startAppLock } from './app-lock.js';
import AppLock from './components/AppLock.jsx';
import AuthGate from './components/AuthGate.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import MealOverlays from './components/meals/MealOverlays.jsx';
import PhotoOverlays from './components/photos/PhotoOverlays.jsx';
import { startDriveBackup } from './drive.js';
import { themeControl } from './theme-mode.js';
import './index.css';

themeControl.start();
startAppLock();
// Backup no Google Drive: sem ID de cliente configurado (config.js), não faz nada.
startDriveBackup();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {/* Bloqueio do app (só no Android): vem antes de tudo, inclusive do login e da tela de erro. */}
    <AppLock>
      <ErrorBoundary>
        <AuthGate>
          <App />
          {/* Câmera e visualizador das fotos de progresso, por cima do app (components/photos). */}
          <PhotoOverlays />
          {/* Câmera e visualizador do diário de refeições (components/meals). */}
          <MealOverlays />
        </AuthGate>
      </ErrorBoundary>
    </AppLock>
  </React.StrictMode>,
);
