// Sons da câmera (WebAudio): um bipe suave a cada segundo da contagem, um mais agudo no último
// e o estalo do disparo. O AudioContext só pode ser criado depois de um toque: chame unlock()
// no clique do botão de disparo.
export function createCameraSounds({ AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext } = {}) {
  let context = null;

  const ensure = () => {
    if (!AudioContext) return null;
    try {
      context ??= new AudioContext();
      if (context.state === 'suspended') context.resume().catch(() => {});
      return context;
    } catch {
      return null;
    }
  };

  // Tom curto com ataque e queda suaves (sem estalos).
  const tone = (frequency, duration, volume) => {
    const audio = ensure();
    if (!audio) return;
    const start = audio.currentTime;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  };

  return {
    unlock: ensure,
    tick: () => tone(880, 0.11, 0.1),
    lastTick: () => tone(1320, 0.14, 0.14),
    // Disparo: dois tons bem curtos, como um obturador.
    shutter() {
      tone(1760, 0.05, 0.12);
      setTimeout(() => tone(1175, 0.07, 0.1), 60);
    },
    close() {
      context?.close?.().catch?.(() => {});
      context = null;
    },
  };
}
