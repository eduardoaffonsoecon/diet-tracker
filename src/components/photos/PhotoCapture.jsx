import {
  Camera,
  CameraOff,
  Check,
  CircleHelp,
  Ghost,
  Images,
  RotateCcw,
  Smartphone,
  Square,
  SwitchCamera,
  Timer,
  TriangleAlert,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { formatDayMonthLong, relativeDayLabel, todayISO } from '../../lib/dates.js';
import { tap } from '../../lib/haptics.js';
import { photoFromFile, photoFromVideo } from '../../lib/photo-image.js';
import { POSE_LABELS, POSE_PHRASES, ghostDate } from '../../lib/photos.js';
import { isNativeApp } from '../../native/index.js';
import { BUTTON } from '../theme.js';
import DrivePlace from '../DrivePlace.jsx';
import { Segmented, Spinner } from '../ui.jsx';
import { createCameraSounds } from './camera-sounds.js';
import { readCapturePrefs, saveCapturePrefs } from './capture-prefs.js';
import FullScreen from './FullScreen.jsx';
import { photoOverlays } from './overlays.js';
import { photoStore, usePhotoURL, usePhotos } from './photo-store.js';
import { POSE_HINTS } from './pose-copy.js';
import PoseFigure from './PoseFigure.jsx';
import { PhotoTips, PoseGuide } from './PoseGuide.jsx';

const TIMERS = [
  { value: 0, label: 'Sem' },
  { value: 3, label: '3 s' },
  { value: 10, label: '10 s' },
];

// Por que a câmera do app não abriu, e o que dizer à pessoa.
const PROBLEMS = {
  unsupported: 'Este navegador não abre a câmera dentro do app. Use uma das opções abaixo.',
  denied:
    'O app está sem permissão para usar a câmera. Libere a câmera para o Diet Tracker nos ajustes do aparelho, ou use uma das opções abaixo.',
  missing: 'Nenhuma câmera foi encontrada neste aparelho. Escolha uma foto da galeria.',
  // No app Android, a câmera do sistema depende da mesma permissão: só a galeria funciona sem ela.
  deniedNative:
    'O app está sem permissão para usar a câmera. Libere em Ajustes do Android > Apps > Diet Tracker > Permissões > Câmera, ou escolha uma foto da galeria.',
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

function TopBar({ title, subtitle, titleId, onClose, children }) {
  return (
    <header className="flex items-center gap-2 px-3 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
      <button type="button" onClick={onClose} aria-label="Fechar" className={cx(roundButton, 'h-11 w-11 shrink-0')}>
        <X size={20} strokeWidth={2.4} aria-hidden />
      </button>
      <div className="min-w-0 flex-1 text-center">
        <h2 id={titleId} className="truncate text-base font-extrabold leading-tight tracking-tight text-zinc-50">
          {title}
        </h2>
        <p className="truncate text-xs text-zinc-400">{subtitle}</p>
      </div>
      <div className="flex w-11 shrink-0 justify-end">{children}</div>
    </header>
  );
}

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
        data-photo-input={capture ? 'camera' : 'gallery'}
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

// Câmera das fotos de progresso, em tela cheia.
//
// Etapas: 'intro' (poses, dicas e as opções sem a câmera do app: câmera do celular ou galeria),
// 'live' (prévia com a silhueta por cima, temporizador e disparo), 'review' (usar ou refazer) e
// 'next' (depois da foto de frente, oferece a de lado).
//
// A foto é gravada na hora em que a pessoa toca em "Usar foto", no acervo deste aparelho. A câmera é
// desligada ao sair da prévia, quando o app vai para o segundo plano e ao fechar a tela.
export default function PhotoCapture({ request, suspended = false, onClose }) {
  const titleId = useId();
  const { date } = request;
  const [today] = useState(todayISO);
  const photos = usePhotos();
  const [prefs, setPrefs] = useState(readCapturePrefs);
  const [pose, setPose] = useState(request.pose);
  const [problem, setProblem] = useState(() => (cameraSupported() ? null : 'unsupported'));
  const [step, setStep] = useState(() => (cameraSupported() && readCapturePrefs().guideSeen ? 'live' : 'intro'));
  const [facing, setFacing] = useState('user');
  const [camera, setCamera] = useState({ ready: false, mirrored: true, canSwitch: false });
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  const [count, setCount] = useState(null);
  const [flash, setFlash] = useState(0);
  const [shot, setShot] = useState(null); // { full, thumb, width, height, url, source }
  const [busy, setBusy] = useState(null); // 'processing' | 'saving'
  const [error, setError] = useState(null);

  const videoRef = useRef(null);
  const mirroredRef = useRef(true);
  const countdownRef = useRef(null);
  const shotUrlRef = useRef(null);
  const soundsRef = useRef(null);
  const soundOnRef = useRef(prefs.sound);
  const closedRef = useRef(false);

  const day = photos.byDate.get(date);
  const ghostFrom = ghostDate(photos.days, date, pose);
  const ghostMeta = ghostFrom ? photos.byDate.get(ghostFrom)?.[pose] : null;
  const ghostOn = prefs.ghost && Boolean(ghostMeta);
  const ghostUrl = usePhotoURL(ghostMeta, 'full', ghostOn && step === 'live');

  // Permissão negada dentro do app Android: abrir a câmera do sistema pelo seletor de arquivo
  // exige a mesma permissão (o toque não faria nada), então sobra a galeria.
  const deniedInApp = problem === 'denied' && isNativeApp();
  const wantCamera = !problem && visible && (step === 'live' || (step === 'review' && shot?.source === 'camera'));
  const counting = count !== null;
  const dayText = relativeDayLabel(date, today) ?? formatDayMonthLong(date, today);

  const updatePrefs = (patch) => {
    soundOnRef.current = patch.sound ?? soundOnRef.current;
    setPrefs(saveCapturePrefs(patch));
  };

  const sounds = () => {
    if (!soundOnRef.current) return null;
    soundsRef.current ??= createCameraSounds();
    return soundsRef.current;
  };

  const stopCountdown = () => {
    clearInterval(countdownRef.current);
    countdownRef.current = null;
    setCount(null);
  };

  const replaceShot = (next) => {
    if (shotUrlRef.current) URL.revokeObjectURL(shotUrlRef.current);
    shotUrlRef.current = next ? URL.createObjectURL(next.full) : null;
    setShot(next && { ...next, url: shotUrlRef.current });
  };

  // Segundo plano: a câmera desliga (o efeito abaixo) e a contagem é cancelada.
  useEffect(() => {
    const onVisibility = () => {
      const shown = document.visibilityState !== 'hidden';
      setVisible(shown);
      if (!shown) {
        clearInterval(countdownRef.current);
        countdownRef.current = null;
        setCount(null);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onVisibility);
    };
  }, []);

  // Liga a câmera enquanto a prévia (ou a revisão de uma foto dela) está na tela; desliga ao sair.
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
        // Outro app tomou a câmera (ou ela foi desconectada): volta para as opções sem ela.
        track?.addEventListener('ended', () => {
          if (cancelled) return;
          setProblem('busy');
          setStep((current) => (current === 'live' ? 'intro' : current));
        });
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }
        // Câmera traseira não é espelhada; a frontal (e a webcam, sem facingMode) é, como um espelho.
        const actual = track?.getSettings?.().facingMode || facing;
        let inputs = 1;
        try {
          inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length;
        } catch {
          // Sem a lista de câmeras: fica sem o botão de trocar.
        }
        if (cancelled) return;
        mirroredRef.current = actual !== 'environment';
        setCamera({ ready: true, mirrored: mirroredRef.current, canSwitch: inputs > 1 });
      })
      .catch((failure) => {
        if (cancelled) return;
        setProblem(problemOf(failure));
        setStep('intro');
      });

    return () => {
      cancelled = true;
      stopStream(stream);
      if (video) video.srcObject = null;
      setCamera((current) => ({ ...current, ready: false }));
    };
  }, [wantCamera, facing]);

  // Ao fechar a tela: para a contagem, solta a prévia da foto e o áudio.
  useEffect(
    () => () => {
      closedRef.current = true;
      clearInterval(countdownRef.current);
      if (shotUrlRef.current) URL.revokeObjectURL(shotUrlRef.current);
      soundsRef.current?.close();
    },
    [],
  );

  const shoot = async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      const photo = await photoFromVideo(video, { mirror: mirroredRef.current });
      if (closedRef.current) return;
      sounds()?.shutter();
      tap();
      setFlash((n) => n + 1);
      setError(null);
      replaceShot({ ...photo, source: 'camera' });
      setStep('review');
    } catch (failure) {
      setError(failure?.name === 'PhotoImageError' ? failure.message : 'Não foi possível tirar a foto. Tente de novo.');
    }
  };

  const pressShutter = () => {
    if (counting) {
      stopCountdown();
      return;
    }
    if (!camera.ready || busy) return;
    sounds()?.unlock();
    if (prefs.timer === 0) {
      shoot();
      return;
    }
    let left = prefs.timer;
    setCount(left);
    sounds()?.tick();
    countdownRef.current = setInterval(() => {
      left -= 1;
      if (left > 0) {
        setCount(left);
        if (left === 1) sounds()?.lastTick();
        else sounds()?.tick();
        return;
      }
      stopCountdown();
      shoot();
    }, 1000);
  };

  const pickFile = async (event) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = ''; // permite escolher o mesmo arquivo de novo
    if (!file) return;
    setError(null);
    setBusy('processing');
    try {
      const photo = await photoFromFile(file);
      if (closedRef.current) return;
      replaceShot({ ...photo, source: 'file' });
      setStep('review');
    } catch (failure) {
      setError(failure?.name === 'PhotoImageError' ? failure.message : 'Não foi possível abrir esta imagem.');
    } finally {
      setBusy(null);
    }
  };

  const openCamera = () => {
    updatePrefs({ guideSeen: true });
    setProblem(null);
    setError(null);
    setStep('live');
  };

  // Para onde voltar a fotografar: a prévia da câmera, ou as opções sem ela (a câmera do app não
  // abriu, ou a pessoa ainda não passou pelo guia porque veio pela galeria).
  const shootingStep = () => (problem || !prefs.guideSeen ? 'intro' : 'live');

  const retake = () => {
    replaceShot(null);
    setError(null);
    setStep(shootingStep());
  };

  const usePhoto = async () => {
    if (!shot || busy) return;
    setBusy('saving');
    setError(null);
    try {
      await photoStore.put(date, pose, {
        full: shot.full,
        thumb: shot.thumb,
        width: shot.width,
        height: shot.height,
        takenAt: new Date().toISOString(),
      });
      tap();
      const sideMissing = pose === 'front' && !day?.side;
      replaceShot(null);
      if (sideMissing) setStep('next');
      else onClose();
    } catch (failure) {
      setError(
        failure?.name === 'QuotaExceededError'
          ? 'Sem espaço no aparelho para guardar a foto. Libere espaço e tente de novo.'
          : 'Não foi possível guardar a foto neste aparelho.',
      );
    } finally {
      setBusy(null);
    }
  };

  const goToSide = () => {
    setPose('side');
    setError(null);
    setStep(shootingStep());
  };

  const title = `Foto ${POSE_PHRASES[pose]}`;
  const errorBox = error && (
    <p
      role="alert"
      className="mx-4 mb-2 flex items-start gap-2 rounded-2xl border border-rose-400/30 bg-surface-raised px-3 py-2.5 text-sm text-rose-200"
    >
      <TriangleAlert size={16} className="mt-0.5 shrink-0 text-rose-300" aria-hidden />
      {error}
    </p>
  );

  return (
    <FullScreen
      labelledBy={titleId}
      onClose={onClose}
      onEscape={counting ? stopCountdown : undefined}
      suspended={suspended}
      focusKey={step}
      opener={request.opener}
      returnFocus={() =>
        document.querySelector(`[data-photo-slot="${request.pose}"]:not([disabled])`) ??
        document.querySelector(`[data-photo-key="${date}|${request.pose}"]`) ??
        document.querySelector('main [data-page-title]')
      }
    >
      <div className="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col" data-capture-step={step}>
        <TopBar title={title} subtitle={dayText} titleId={titleId} onClose={onClose}>
          {step === 'live' && (
            <button
              type="button"
              onClick={() => photoOverlays.openGuide({ pose })}
              aria-label="Poses e dicas"
              className={cx(roundButton, 'h-11 w-11')}
            >
              <CircleHelp size={20} strokeWidth={2.2} aria-hidden />
            </button>
          )}
        </TopBar>

        {step === 'intro' && (
          <>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-3 pt-1">
              {problem && (
                <p
                  role="status"
                  className="flex items-start gap-2.5 rounded-2xl border border-orange-400/25 bg-orange-400/8 px-3 py-2.5 text-sm leading-snug text-orange-100"
                >
                  <CameraOff size={17} strokeWidth={2.2} className="mt-0.5 shrink-0 text-orange-400" aria-hidden />
                  {PROBLEMS[deniedInApp ? 'deniedNative' : problem]}
                </p>
              )}
              <PoseGuide active={pose} compact />
              <PhotoTips />
            </div>
            {errorBox}
            <div className="space-y-2 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2">
              {busy === 'processing' && (
                <p role="status" className="flex items-center justify-center gap-2 py-1 text-sm text-zinc-300">
                  <Spinner size={16} /> Preparando a foto…
                </p>
              )}
              {problem !== 'unsupported' && problem !== 'missing' && (
                <button
                  type="button"
                  data-autofocus
                  onClick={openCamera}
                  className={cx(
                    problem ? BUTTON.secondary : BUTTON.primary,
                    'flex h-12 w-full items-center justify-center gap-2 rounded-2xl font-bold transition active:scale-[0.98] motion-reduce:transition-none',
                  )}
                >
                  {problem ? (
                    <RotateCcw size={18} strokeWidth={2.4} aria-hidden />
                  ) : (
                    <Camera size={18} strokeWidth={2.4} aria-hidden />
                  )}
                  {problem ? 'Tentar a câmera de novo' : 'Abrir a câmera'}
                </button>
              )}
              <div className={cx('grid gap-2', problem ? 'grid-cols-1' : 'grid-cols-2')}>
                {!deniedInApp && (
                  <FileButton
                    Icon={Smartphone}
                    label={problem ? 'Abrir a câmera do celular' : 'App de câmera'}
                    capture="user"
                    onPick={pickFile}
                    disabled={Boolean(busy)}
                    className={problem ? BUTTON.primary : BUTTON.secondary}
                  />
                )}
                <FileButton
                  Icon={Images}
                  label={problem ? 'Escolher da galeria' : 'Galeria'}
                  onPick={pickFile}
                  disabled={Boolean(busy)}
                  className={deniedInApp ? BUTTON.primary : BUTTON.secondary}
                />
              </div>
            </div>
          </>
        )}

        {(step === 'live' || step === 'review') && (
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
                    className={cx(
                      'absolute inset-0 h-full w-full object-cover',
                      camera.mirrored && '-scale-x-100',
                      step === 'review' && 'invisible',
                    )}
                  />
                  {step === 'live' && (
                    <>
                      {ghostUrl && (
                        <img
                          src={ghostUrl}
                          alt=""
                          data-ghost
                          className="pointer-events-none absolute inset-0 h-full w-full object-contain opacity-40"
                        />
                      )}
                      {/* Silhueta da pose: a pessoa se alinha a ela. */}
                      <div
                        aria-hidden
                        data-pose-overlay={pose}
                        className="pointer-events-none absolute inset-x-0 bottom-[3%] top-[4%] grid place-items-center drop-shadow-[0_0_3px_rgba(0,0,0,0.9)]"
                      >
                        <PoseFigure pose={pose} fill={0.1} rim={1.5} />
                      </div>
                      <Corners />
                      {!camera.ready && (
                        <p role="status" className="absolute inset-0 grid place-items-center text-sm text-zinc-300">
                          <span className="flex items-center gap-2 rounded-full bg-black/60 px-3 py-1.5">
                            <Spinner size={16} /> Abrindo a câmera…
                          </span>
                        </p>
                      )}
                      {counting && (
                        <span
                          key={count}
                          aria-hidden
                          data-countdown
                          className="pointer-events-none absolute inset-0 grid place-items-center text-[9rem] font-extrabold leading-none tabular-nums text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.75)] motion-safe:animate-pop"
                        >
                          {count}
                        </span>
                      )}
                      {ghostOn && !counting && (
                        <span
                          aria-hidden
                          className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-black/65 px-3 py-1 text-xs font-semibold text-zinc-100"
                        >
                          <Ghost size={13} strokeWidth={2.4} className="text-gold-300" />
                          {formatDayMonthLong(ghostFrom, today)}
                        </span>
                      )}
                    </>
                  )}
                  {step === 'review' && shot && (
                    <img
                      src={shot.url}
                      alt={`Foto ${POSE_PHRASES[pose]} que acabou de ser tirada`}
                      data-review
                      className="absolute inset-0 h-full w-full object-contain"
                    />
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

            <p className="sr-only" role="status" aria-live="assertive" aria-atomic="true">
              {counting ? count : ''}
            </p>
            {errorBox}

            {step === 'live' ? (
              <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
                <p className="mb-3 text-center text-xs leading-snug text-zinc-400">{POSE_HINTS[pose]}</p>
                <div className="flex items-center gap-2">
                  <Timer size={18} strokeWidth={2.2} className="shrink-0 text-gold-300" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <Segmented
                      label="Temporizador"
                      options={TIMERS}
                      value={prefs.timer}
                      onChange={(timer) => {
                        tap();
                        updatePrefs({ timer });
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    aria-pressed={ghostOn}
                    aria-disabled={!ghostMeta}
                    title={ghostMeta ? undefined : `Ainda não há outra foto ${POSE_PHRASES[pose]} para alinhar`}
                    onClick={() => {
                      if (!ghostMeta) return;
                      tap();
                      updatePrefs({ ghost: !prefs.ghost });
                    }}
                    className={cx(
                      'flex h-11 shrink-0 items-center gap-1.5 rounded-2xl px-3 text-sm font-semibold transition-colors motion-reduce:transition-none',
                      ghostOn ? 'bg-gold-100 text-zinc-950' : 'bg-white/5 text-zinc-300 hover:bg-white/9',
                      !ghostMeta && 'opacity-45',
                    )}
                  >
                    <Ghost size={17} strokeWidth={2.2} aria-hidden />
                    Fantasma
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-3 items-center">
                  <div className="flex items-center gap-2 justify-self-start">
                    <label
                      className={cx(
                        roundButton,
                        'relative cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-gold-300/85',
                        (counting || busy) && 'pointer-events-none opacity-40',
                      )}
                    >
                      <input
                        type="file"
                        accept="image/*"
                        onChange={pickFile}
                        disabled={counting || Boolean(busy)}
                        aria-label="Escolher da galeria"
                        data-photo-input="gallery"
                        className="sr-only"
                      />
                      <Images size={20} strokeWidth={2.2} aria-hidden />
                    </label>
                    <button
                      type="button"
                      aria-pressed={prefs.sound}
                      aria-label="Som da contagem"
                      onClick={() => {
                        tap();
                        updatePrefs({ sound: !prefs.sound });
                      }}
                      className={cx(roundButton, !prefs.sound && 'text-zinc-400')}
                    >
                      {prefs.sound ? (
                        <Volume2 size={20} strokeWidth={2.2} aria-hidden />
                      ) : (
                        <VolumeX size={20} strokeWidth={2.2} aria-hidden />
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    data-autofocus
                    data-shutter
                    onClick={pressShutter}
                    aria-disabled={!camera.ready && !counting}
                    aria-label={
                      counting
                        ? 'Cancelar a contagem'
                        : prefs.timer
                          ? `Tirar foto em ${prefs.timer} segundos`
                          : 'Tirar foto'
                    }
                    className={cx(
                      'grid h-20 w-20 place-items-center justify-self-center rounded-full border-4 transition active:scale-95 motion-reduce:transition-none',
                      counting ? 'border-rose-300/80' : 'border-gold-300',
                      !camera.ready && !counting && 'opacity-50',
                    )}
                  >
                    {counting ? (
                      <span className="grid h-14 w-14 place-items-center rounded-full bg-rose-400 text-zinc-950">
                        <Square size={22} strokeWidth={2.6} fill="currentColor" aria-hidden />
                      </span>
                    ) : (
                      <span
                        className={cx(BUTTON.primary, 'grid h-[3.75rem] w-[3.75rem] place-items-center rounded-full')}
                      >
                        {prefs.timer > 0 && (
                          <span className="text-sm font-extrabold tabular-nums">{prefs.timer} s</span>
                        )}
                      </span>
                    )}
                  </button>

                  <div className="justify-self-end">
                    {camera.canSwitch && (
                      <button
                        type="button"
                        onClick={() => {
                          tap();
                          setFacing((current) => (current === 'user' ? 'environment' : 'user'));
                        }}
                        disabled={counting}
                        aria-label={camera.mirrored ? 'Usar a câmera traseira' : 'Usar a câmera frontal'}
                        className={cx(roundButton, counting && 'opacity-40')}
                      >
                        <SwitchCamera size={20} strokeWidth={2.2} aria-hidden />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
                <p className="mb-3 text-center text-sm text-zinc-300">
                  Corpo inteiro no quadro, da cabeça aos pés?{' '}
                  <DrivePlace
                    off="A foto fica neste aparelho."
                    on="A foto fica neste aparelho e no seu Google Drive."
                  />
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={retake}
                    disabled={Boolean(busy)}
                    className={cx(
                      BUTTON.secondary,
                      'flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl font-semibold transition-colors disabled:opacity-40',
                    )}
                  >
                    <RotateCcw size={17} strokeWidth={2.4} aria-hidden />
                    {shot?.source === 'file' ? 'Escolher outra' : 'Tirar outra'}
                  </button>
                  <button
                    type="button"
                    data-autofocus
                    onClick={usePhoto}
                    aria-disabled={Boolean(busy)}
                    className={cx(
                      BUTTON.primary,
                      'flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl font-bold transition active:scale-[0.98] motion-reduce:transition-none',
                      busy && 'opacity-80',
                    )}
                  >
                    {busy ? <Spinner size={18} /> : <Check size={18} strokeWidth={2.6} aria-hidden />}
                    {busy ? 'Guardando…' : 'Usar foto'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {step === 'next' && (
          <div className="flex min-h-0 flex-1 flex-col px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full bg-gold-400/15 text-gold-300 ring-1 ring-inset ring-gold-400/25 motion-safe:animate-pop">
                <Check size={28} strokeWidth={2.6} aria-hidden />
              </span>
              <p role="status" className="mt-3 text-lg font-extrabold tracking-tight text-zinc-50">
                Foto de frente guardada
              </p>
              <p className="mt-1 text-sm text-zinc-400">Falta a de lado para completar o dia.</p>
              <div className="relative mt-5 grid h-48 min-h-0 w-full shrink place-items-center">
                <span
                  aria-hidden
                  className="absolute bottom-0 left-1/2 h-4 w-24 -translate-x-1/2 rounded-[50%] bg-gold-400/20 blur-md"
                />
                <PoseFigure pose="side" className="relative" />
              </div>
              <p className="mt-3 max-w-[18rem] text-xs leading-snug text-zinc-400">
                <span className="font-semibold text-zinc-200">{POSE_LABELS.side}:</span> {POSE_HINTS.side}
              </p>
            </div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className={cx(BUTTON.secondary, 'h-12 flex-1 rounded-2xl font-semibold transition-colors')}
              >
                Agora não
              </button>
              <button
                type="button"
                data-autofocus
                onClick={goToSide}
                className={cx(
                  BUTTON.primary,
                  'flex h-12 flex-[1.4] items-center justify-center gap-2 rounded-2xl font-bold transition active:scale-[0.98] motion-reduce:transition-none',
                )}
              >
                <Camera size={18} strokeWidth={2.4} aria-hidden />
                Tirar a de lado
              </button>
            </div>
          </div>
        )}
      </div>
    </FullScreen>
  );
}
