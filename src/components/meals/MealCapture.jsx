import { Camera, CameraOff, Images, RotateCcw, Smartphone, SwitchCamera, TriangleAlert, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { formatDayMonthLong, relativeDayLabel, todayISO } from '../../lib/dates.js';
import { tap } from '../../lib/haptics.js';
import { mealFromFile, mealFromVideo } from '../../lib/meals-image.js';
import { MEALS_PER_DAY, mealMoment } from '../../lib/meals.js';
import { isNativeApp } from '../../native/index.js';
import DrivePlace from '../DrivePlace.jsx';
import FullScreen from '../photos/FullScreen.jsx';
import { BUTTON } from '../theme.js';
import { Spinner } from '../ui.jsx';
import { mealStore } from './meal-store.js';

// Por que a câmera do app não abriu, e o que dizer à pessoa.
const PROBLEMS = {
  unsupported: 'Este navegador não abre a câmera dentro do app. Use uma das opções abaixo.',
  denied:
    'O app está sem permissão para usar a câmera. Libere a câmera para o Áureo nos ajustes do aparelho, ou use uma das opções abaixo.',
  missing: 'Nenhuma câmera foi encontrada neste aparelho. Escolha uma foto da galeria.',
  // No app Android, a câmera do sistema depende da mesma permissão: só a galeria funciona sem ela.
  deniedNative:
    'O app está sem permissão para usar a câmera. Libere em Ajustes do Android > Apps > Áureo > Permissões > Câmera, ou escolha uma foto da galeria.',
  busy: 'A câmera está em uso por outro app. Feche-o e tente de novo, ou use uma das opções abaixo.',
  failed: 'Não foi possível abrir a câmera. Tente de novo ou use uma das opções abaixo.',
};

const problemOf = (error) =>
  ({
    NotAllowedError: 'denied',
    SecurityError: 'denied',
    NotFoundError: 'missing',
    OverconstrainedError: 'missing',
    NotReadableError: 'busy',
    AbortError: 'busy',
  })[error?.name] ?? 'failed';

const cameraSupported = () =>
  typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';

const stopStream = (stream) => stream?.getTracks().forEach((track) => track.stop());

const roundButton =
  'grid h-12 w-12 place-items-center rounded-full border border-white/10 bg-white/8 text-zinc-100 transition-colors hover:bg-white/14 motion-reduce:transition-none';

const saveFailure = (failure) =>
  failure?.name === 'MealLimitError'
    ? `Este dia já tem ${MEALS_PER_DAY} fotos. Exclua uma para guardar outra.`
    : failure?.name === 'QuotaExceededError'
      ? 'Sem espaço no aparelho para guardar a foto. Libere espaço e tente de novo.'
      : failure?.name === 'PhotoImageError'
        ? failure.message
        : 'Não foi possível guardar a foto neste aparelho.';

// Botão que abre um seletor de arquivo: o <label> cobre um <input type="file"> escondido, então
// há um só controle para o teclado e o leitor de tela. `capture` abre direto a câmera do sistema.
function FileButton({ Icon, label, capture, onPick, className, disabled }) {
  return (
    <label
      className={cx(
        'relative flex h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl px-4 text-sm font-bold transition has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-gold-300/85 active:scale-[0.98] motion-reduce:transition-none',
        disabled && 'pointer-events-none opacity-50',
        className,
      )}
    >
      <input
        type="file"
        accept="image/*"
        capture={capture}
        disabled={disabled}
        onChange={onPick}
        className="sr-only"
        data-meal-input={capture ? 'camera' : 'gallery'}
      />
      <Icon size={18} strokeWidth={2.2} aria-hidden />
      {label}
    </label>
  );
}

// Cantos do quadro, como o visor de uma câmera.
function Corners() {
  const corner = 'absolute h-6 w-6 border-gold-300/80';
  return (
    <span aria-hidden className="pointer-events-none absolute inset-3">
      <span className={cx(corner, 'left-0 top-0 rounded-tl-xl border-l-2 border-t-2')} />
      <span className={cx(corner, 'right-0 top-0 rounded-tr-xl border-r-2 border-t-2')} />
      <span className={cx(corner, 'bottom-0 left-0 rounded-bl-xl border-b-2 border-l-2')} />
      <span className={cx(corner, 'bottom-0 right-0 rounded-br-xl border-b-2 border-r-2')} />
    </span>
  );
}

// Câmera do diário de refeições, em tela cheia: abre direto na câmera traseira e, no toque do
// disparo, a foto é guardada com a hora e a tela fecha. Sem revisão e sem formulário: o tipo vem da
// hora e, como a legenda, pode ser trocado depois, tocando na miniatura.
//
// Sem a câmera do app (navegador sem suporte, permissão negada), ficam a câmera do sistema e a
// galeria. A câmera é desligada quando o app vai para o segundo plano e ao fechar a tela.
export default function MealCapture({ request, onClose }) {
  const titleId = useId();
  const { date } = request;
  const [today] = useState(todayISO);
  const [problem, setProblem] = useState(() => (cameraSupported() ? null : 'unsupported'));
  const [facing, setFacing] = useState('environment');
  const [camera, setCamera] = useState({ ready: false, mirrored: false, canSwitch: false });
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  const [flash, setFlash] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const videoRef = useRef(null);
  const mirroredRef = useRef(false);
  const closedRef = useRef(false);
  const busyRef = useRef(false);

  // Permissão negada dentro do app Android: abrir a câmera do sistema pelo seletor de arquivo
  // exige a mesma permissão (o toque não faria nada), então sobra a galeria.
  const deniedInApp = problem === 'denied' && isNativeApp();
  const live = !problem;
  const wantCamera = live && visible;
  const dayText = relativeDayLabel(date, today) ?? formatDayMonthLong(date, today);

  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onVisibility);
    };
  }, []);

  // Liga a câmera enquanto a prévia está na tela; desliga ao sair.
  useEffect(() => {
    if (!wantCamera) return undefined;
    let cancelled = false;
    let stream = null;
    const video = videoRef.current;

    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } },
      })
      .then(async (result) => {
        if (cancelled) {
          stopStream(result);
          return;
        }
        stream = result;
        const [track] = stream.getVideoTracks();
        // Outro app tomou a câmera (ou ela foi desconectada): ficam as opções sem ela.
        track?.addEventListener('ended', () => {
          if (!cancelled) setProblem('busy');
        });
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }
        // Só a câmera frontal é espelhada, como um espelho; a traseira (e a webcam) mostra a cena.
        const actual = track?.getSettings?.().facingMode || facing;
        let inputs = 1;
        try {
          inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length;
        } catch {
          // Sem a lista de câmeras: fica sem o botão de trocar.
        }
        if (cancelled) return;
        mirroredRef.current = actual === 'user';
        setCamera({ ready: true, mirrored: mirroredRef.current, canSwitch: inputs > 1 });
      })
      .catch((failure) => {
        if (!cancelled) setProblem(problemOf(failure));
      });

    return () => {
      cancelled = true;
      stopStream(stream);
      if (video) video.srcObject = null;
      setCamera((current) => ({ ...current, ready: false }));
    };
  }, [wantCamera, facing]);

  useEffect(
    () => () => {
      closedRef.current = true;
    },
    [],
  );

  // Guarda a foto e fecha. `prepare` devolve a imagem pronta; `at`, a hora que vale para ela.
  const save = async (prepare, at) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const photo = await prepare();
      await mealStore.add(date, photo, { at });
      tap();
      if (!closedRef.current) onClose();
    } catch (failure) {
      if (!closedRef.current) setError(saveFailure(failure));
    } finally {
      busyRef.current = false;
      if (!closedRef.current) setBusy(false);
    }
  };

  const shoot = () => {
    const video = videoRef.current;
    if (!video || !camera.ready || busyRef.current) return;
    setFlash((n) => n + 1);
    save(() => mealFromVideo(video, { mirror: mirroredRef.current }));
  };

  const pickFile = (event) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = ''; // permite escolher o mesmo arquivo de novo
    if (!file) return;
    // Uma foto da galeria tirada naquele dia entra com a hora em que foi tirada.
    save(() => mealFromFile(file), mealMoment(date, { fileTime: file.lastModified }));
  };

  const retryCamera = () => {
    setError(null);
    setProblem(null);
  };

  const errorBox = error && (
    <p
      role="alert"
      className="mx-4 mb-2 flex items-start gap-2 rounded-2xl border border-rose-400/30 bg-surface-raised px-3 py-2.5 text-sm text-rose-200"
    >
      <TriangleAlert size={16} className="mt-0.5 shrink-0 text-rose-300" aria-hidden />
      {error}
    </p>
  );

  const place = (
    <DrivePlace
      off="A foto fica neste aparelho. O backup leva junto."
      on="A foto fica neste aparelho e no seu Google Drive."
    />
  );

  return (
    <FullScreen
      labelledBy={titleId}
      onClose={onClose}
      focusKey={live ? 'live' : 'options'}
      opener={request.opener}
      returnFocus={() =>
        document.querySelector('[data-meal-camera]:not([disabled])') ?? document.querySelector('main [data-page-title]')
      }
    >
      <div
        className="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col"
        data-meal-capture={live ? 'live' : 'options'}
      >
        <header className="flex items-center gap-2 px-3 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
          <button type="button" onClick={onClose} aria-label="Fechar" className={cx(roundButton, 'h-11 w-11 shrink-0')}>
            <X size={20} strokeWidth={2.4} aria-hidden />
          </button>
          <div className="min-w-0 flex-1 text-center">
            <h2 id={titleId} className="truncate text-base font-extrabold leading-tight tracking-tight text-zinc-50">
              Foto da refeição
            </h2>
            <p className="truncate text-xs text-zinc-400">{dayText}</p>
          </div>
          <span aria-hidden className="w-11 shrink-0" />
        </header>

        {live ? (
          <>
            <div className="relative min-h-0 flex-1" style={{ containerType: 'size' }}>
              <div className="absolute inset-0 grid place-items-center px-3">
                <div
                  data-camera={camera.ready ? 'ready' : 'starting'}
                  className="relative overflow-hidden rounded-[1.75rem] bg-zinc-950 ring-1 ring-gold-400/30"
                  style={{ width: 'min(100cqw - 1.5rem, 75cqh)', aspectRatio: '3 / 4' }}
                >
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    aria-label={`Prévia da câmera ${camera.mirrored ? 'frontal' : 'traseira'}`}
                    className={cx('absolute inset-0 h-full w-full object-cover', camera.mirrored && '-scale-x-100')}
                  />
                  <Corners />
                  {(!camera.ready || busy) && (
                    <p role="status" className="absolute inset-0 grid place-items-center text-sm text-zinc-300">
                      <span className="flex items-center gap-2 rounded-full bg-black/60 px-3 py-1.5">
                        <Spinner size={16} /> {busy ? 'Guardando…' : 'Abrindo a câmera…'}
                      </span>
                    </p>
                  )}
                  {/* Clarão do disparo (sem animação para quem prefere menos movimento). */}
                  {flash > 0 && (
                    <span
                      key={flash}
                      aria-hidden
                      className="pointer-events-none absolute inset-0 bg-white opacity-0 transition-opacity duration-500 starting:opacity-90 motion-reduce:hidden"
                    />
                  )}
                </div>
              </div>
            </div>

            {errorBox}

            <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
              <p className="mb-3 text-center text-xs leading-snug text-zinc-400">
                Um toque e a foto é guardada com a hora. {place}
              </p>
              <div className="grid grid-cols-3 items-center">
                <label
                  className={cx(
                    roundButton,
                    'relative cursor-pointer justify-self-start has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-gold-300/85',
                    busy && 'pointer-events-none opacity-40',
                  )}
                >
                  <input
                    type="file"
                    accept="image/*"
                    onChange={pickFile}
                    disabled={busy}
                    aria-label="Escolher da galeria"
                    data-meal-input="gallery"
                    className="sr-only"
                  />
                  <Images size={20} strokeWidth={2.2} aria-hidden />
                </label>

                <button
                  type="button"
                  data-autofocus
                  data-shutter
                  onClick={shoot}
                  aria-disabled={!camera.ready || busy}
                  aria-label="Fotografar"
                  className={cx(
                    'grid h-20 w-20 place-items-center justify-self-center rounded-full border-4 border-gold-300 transition active:scale-95 motion-reduce:transition-none',
                    (!camera.ready || busy) && 'opacity-50',
                  )}
                >
                  <span className={cx(BUTTON.primary, 'block h-[3.75rem] w-[3.75rem] rounded-full')} />
                </button>

                <div className="justify-self-end">
                  {camera.canSwitch && (
                    <button
                      type="button"
                      onClick={() => {
                        tap();
                        setFacing((current) => (current === 'user' ? 'environment' : 'user'));
                      }}
                      disabled={busy}
                      aria-label={camera.mirrored ? 'Usar a câmera traseira' : 'Usar a câmera frontal'}
                      className={cx(roundButton, busy && 'opacity-40')}
                    >
                      <SwitchCamera size={20} strokeWidth={2.2} aria-hidden />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-4 text-center">
              <span className="grid h-16 w-16 place-items-center rounded-3xl bg-orange-400/10 text-orange-400 ring-1 ring-inset ring-orange-400/20">
                <CameraOff size={28} strokeWidth={1.8} aria-hidden />
              </span>
              <p role="status" className="max-w-[20rem] text-sm leading-snug text-zinc-300">
                {PROBLEMS[deniedInApp ? 'deniedNative' : problem]}
              </p>
              <p className="max-w-[20rem] text-xs leading-snug text-zinc-400">{place}</p>
            </div>
            {errorBox}
            <div className="space-y-2 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2">
              {busy && (
                <p role="status" className="flex items-center justify-center gap-2 py-1 text-sm text-zinc-300">
                  <Spinner size={16} /> Guardando…
                </p>
              )}
              {!deniedInApp && (
                <FileButton
                  Icon={Smartphone}
                  label="Abrir a câmera do celular"
                  capture="environment"
                  onPick={pickFile}
                  disabled={busy}
                  className={BUTTON.primary}
                />
              )}
              <FileButton
                Icon={Images}
                label="Escolher da galeria"
                onPick={pickFile}
                disabled={busy}
                className={deniedInApp ? BUTTON.primary : BUTTON.secondary}
              />
              {problem !== 'unsupported' && problem !== 'missing' && (
                <button
                  type="button"
                  data-autofocus
                  onClick={retryCamera}
                  disabled={busy}
                  className={cx(
                    BUTTON.secondary,
                    'flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-semibold transition-colors disabled:opacity-40',
                  )}
                >
                  {problem === 'denied' ? (
                    <Camera size={18} strokeWidth={2.4} aria-hidden />
                  ) : (
                    <RotateCcw size={18} strokeWidth={2.4} aria-hidden />
                  )}
                  Tentar a câmera de novo
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </FullScreen>
  );
}
