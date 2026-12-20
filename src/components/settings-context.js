import { createContext, useContext } from 'react';
import { DEFAULT_SETTINGS } from '../lib/settings.js';

// Ajustes (metas) disponíveis para qualquer componente, sem passar props por EntryForm e afins.
// App.jsx fornece o valor; sem provedor, valem os padrões (o comportamento de antes dos ajustes).
export const SettingsContext = createContext(DEFAULT_SETTINGS);

export const useSettings = () => useContext(SettingsContext);
