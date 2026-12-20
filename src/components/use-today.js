import { useEffect, useRef, useState } from 'react';
import { todayISO } from '../lib/dates.js';

// Data de hoje (AAAA-MM-DD) que acompanha a virada do dia com o app aberto: um timer até a
// meia-noite e, como o navegador atrasa timers em segundo plano, nova conferência quando o app
// volta a ficar visível ou recebe o foco. onChange(anterior, nova) é chamado na virada.
export function useToday(onChange) {
  const [today, setToday] = useState(todayISO);
  const current = useRef(today);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let timer;
    const check = () => {
      const next = todayISO();
      if (next === current.current) return;
      const previous = current.current;
      current.current = next;
      setToday(next);
      onChangeRef.current?.(previous, next);
    };
    const schedule = () => {
      clearTimeout(timer);
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      // Um segundo de folga: o timer pode disparar um pouco antes da meia-noite.
      timer = setTimeout(
        () => {
          check();
          schedule();
        },
        midnight - now + 1000,
      );
    };
    const recheck = () => {
      if (document.visibilityState === 'hidden') return;
      check();
      schedule();
    };

    schedule();
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('focus', recheck);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('focus', recheck);
    };
  }, []);

  return today;
}
