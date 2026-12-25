import { useState } from 'react';
import { useSteps } from './steps-context.js';

// Liga e desliga o lembrete de registro: o mesmo caminho para o interruptor dos Ajustes e para os
// primeiros passos. No app Android, só liga depois de as notificações serem permitidas.
// toggle devolve true quando a mudança valeu; `asking`: o pedido do Android está na tela.
export function useLogReminderToggle({ reminder, onSettingsChange, notify }) {
  const { isNative, logNotifications, requestLogNotifications } = useSteps();
  const [asking, setAsking] = useState(false);

  const save = (enabled) => {
    onSettingsChange({ logReminder: { ...reminder, enabled } });
    return true;
  };

  const toggle = async (on) => {
    if (!on || !isNative) return save(on);
    if (asking) return false;
    setAsking(true);
    try {
      const status = logNotifications === 'granted' ? 'granted' : await requestLogNotifications();
      if (status === 'prompt' || status === 'denied') {
        notify('Permita as notificações para receber o lembrete de registro', 'warning');
        return false;
      }
      return save(true);
    } finally {
      setAsking(false);
    }
  };

  return { asking, toggle };
}
