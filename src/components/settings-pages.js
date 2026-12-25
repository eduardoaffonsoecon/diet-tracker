import { createContext } from 'react';

// As páginas de Ajustes, na ordem do menu: o id é o nome que openSettings recebe (App.jsx), e o
// título aparece no menu, no alto da página e no título do documento.
export const SETTINGS_PAGES = {
  conta: 'Conta',
  metas: 'Metas e peso',
  passos: 'Passos e lembretes',
  aparencia: 'Aparência',
  seguranca: 'Segurança e privacidade',
  backup: 'Backup e fotos',
  sobre: 'Sobre',
};

// O título da página aberta (SettingsView.jsx), para a seção de mesmo nome não repeti-lo
// (settings-ui.jsx).
export const SettingsPageContext = createContext(null);
