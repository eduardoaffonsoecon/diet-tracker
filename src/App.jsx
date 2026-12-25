import {
  BarChart3,
  CircleAlert,
  CircleCheck,
  CircleX,
  CloudAlert,
  CloudCheck,
  CloudOff,
  CloudUpload,
  History,
  Info,
  PlusCircle,
  RefreshCw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { cloud } from './cloud.js';
import { FIREBASE_DATABASE_URL, USER_ID } from './config.js';
import AccessBanner from './components/AccessBanner.jsx';
import HeldBanner from './components/HeldBanner.jsx';
import AppUpdateCard from './components/AppUpdateCard.jsx';
import { arrive } from './components/arrive.js';
import { pushBackHandler } from './components/back-stack.js';
import BackupReminder from './components/BackupReminder.jsx';
import BrandGlyph from './components/BrandGlyph.jsx';
import { useDriveCovered } from './components/use-drive-backup.js';
import EntryForm from './components/EntryForm.jsx';
import FirstStepsCard from './components/FirstStepsCard.jsx';
import HistoryTab from './components/HistoryTab.jsx';
import LockOffer from './components/LockOffer.jsx';
import WelcomeBack from './components/safety/WelcomeBack.jsx';
import Skeleton from './components/Skeleton.jsx';
import UpdatePrompt from './components/UpdatePrompt.jsx';
import WeekStrip from './components/WeekStrip.jsx';
import WeekSummaryCard from './components/WeekSummaryCard.jsx';
import { useAppShortcuts } from './components/app-shortcuts.js';
import { useLogReminderSync } from './components/log-reminder-sync.js';
import { SettingsContext } from './components/settings-context.js';
import { SETTINGS_PAGES } from './components/settings-pages.js';
import { StepsContext, useStepsSync } from './components/steps-context.js';
import { usePhotos } from './components/photos/photo-store.js';
import { useToday } from './components/use-today.js';
import { useWidgetSync } from './components/widget-sync.js';
import { Card, EmptyState, PageTitle, Spinner } from './components/ui.jsx';
import { useFirstStepsCheck } from './first-steps.js';
import { arrivalSide } from './lib/arrival.js';
import { APP_NAME } from './lib/brand.js';
import { cx } from './lib/cx.js';
import { formatDayMonth, formatFull, todayISO } from './lib/dates.js';
import { haptic, tap, tapOnToggle } from './lib/haptics.js';
import { createHeartStore, planHeartImport } from './lib/heart.js';
import { createSleepStore, planSleepImport } from './lib/sleep.js';
import { photoReminderDate } from './lib/photo-schedule.js';
import { createSettingsStore } from './lib/settings.js';
import { dietStreak } from './lib/stats.js';
import { createStepsStore } from './lib/steps.js';
import { createEntryStore, sortByDate } from './lib/storage.js';
import * as native from './native/index.js';

// O relatório carrega o Recharts, que é pesado: só baixa quando a aba é aberta.
const ReportView = lazy(() => import('./components/ReportView.jsx'));
const SettingsView = lazy(() => import('./components/SettingsView.jsx'));

// Os três stores falam com o banco pelo mesmo cliente (cloud.js), que põe o token do login nas
// requisições quando o login está ligado.
const store = createEntryStore({ db: cloud });
const settingsStore = createSettingsStore({ db: cloud });
// Passos (Samsung Health, pelo app Android): caminho próprio, fora da fila dos registros.
const stepsStore = createStepsStore({ db: cloud });
const heartStore = createHeartStore({ db: cloud }); // batimentos do relógio, como os passos
const sleepStore = createSleepStore({ db: cloud }); // e o sono dele

// Aviso com ação (ex.: "Desfazer"): fica mais tempo, com uma barra que mostra o tempo restante.
const UNDO_TOAST_MS = 9000;
// Erro (ex.: gravação recusada pelo servidor): mais tempo para ler que um aviso comum.
const ERROR_TOAST_MS = 8000;
const TOAST_MS = 3200;

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Gravação recusada pelo servidor (4xx): reenviar daria o mesmo erro, então a alteração sai da
// fila e a pessoa fica sabendo. Ex.: "Não foi possível salvar o registro de 12/10: …".
function rejectionMessage(rejected) {
  if (rejected.length > 1) return `Não foi possível gravar ${rejected.length} alterações: o servidor recusou os dados`;
  const [{ type, date }] = rejected;
  const day = date ? ` de ${formatDayMonth(date)}` : '';
  return type === 'delete'
    ? `Não foi possível excluir o registro${day}: o servidor recusou a exclusão`
    : `Não foi possível salvar o registro${day}: o servidor recusou os dados`;
}

// Alteração guardada no aparelho mas ainda não enviada. Com o login ligado, o motivo pode ser o
// banco negando o acesso à conta (`denied`), e não a falta de conexão.
const DENIED = 'o banco recusou o acesso';

// Registros e ajustes, em paralelo.
const loadAll = () => Promise.all([store.load(), settingsStore.load()]);

const TABS = [
  { id: 'input', label: 'Registrar', Icon: PlusCircle },
  { id: 'history', label: 'Histórico', Icon: History },
  { id: 'report', label: 'Relatório', Icon: BarChart3 },
];

const PAGE_TITLES = { input: 'Registrar', history: 'Histórico', report: 'Relatório', settings: 'Ajustes' };

// Depois de salvar, o formulário é montado de novo: por este tempo, nada dentro dele repete a
// animação de entrada (data-settling, em index.css).
const SETTLE_MS = 600;

// Marca, só deste aparelho, de que os dados já vieram da nuvem alguma vez. Sem ela (e sem cópia
// local com registros), abrir offline mostra "Sem conexão" em vez de "Nenhum registro ainda".
const SYNCED_ONCE_KEY = 'diet-synced-once';

function loadedBefore() {
  try {
    if (localStorage.getItem(SYNCED_ONCE_KEY)) return true;
    const cached = localStorage.getItem('diet-entries');
    return cached !== null && cached !== '[]';
  } catch {
    return true;
  }
}

function markLoaded() {
  try {
    localStorage.setItem(SYNCED_ONCE_KEY, '1');
  } catch {
    // Sem armazenamento: vale só para esta sessão.
  }
}

// Parte da tela livre das barras fixas (cabeçalho, abas do relatório, barra de salvar, navegação e avisos).
function unobscuredArea() {
  let top = 0;
  let bottom = window.innerHeight;
  const header = document.querySelector('header');
  if (header && getComputedStyle(header).position !== 'static') top = header.getBoundingClientRect().bottom;
  // As abas só cobrem alguma coisa quando estão grudadas no cabeçalho.
  const tabs = document.querySelector('[data-report-tabs]')?.getBoundingClientRect();
  if (tabs && top > 0 && tabs.top <= top) top = Math.max(top, tabs.bottom);
  for (const el of document.querySelectorAll('nav, [data-save-bar], [data-toast-stack] > *')) {
    const rect = el.getBoundingClientRect();
    const position = getComputedStyle(el).position;
    if (rect.height > 0 && position !== 'static' && rect.top > window.innerHeight / 2)
      bottom = Math.min(bottom, rect.top);
  }
  return { top, bottom };
}

// Rede de segurança do WCAG 2.4.11 (além do scroll-padding do index.css): se o elemento focado
// pelo teclado ficou atrás de uma barra fixa, rola até ele ficar no meio da tela.
function revealFocused(event) {
  const el = event.target;
  if (!(el instanceof HTMLElement) || !el.matches(':focus-visible')) return;
  if (el.closest('header, nav, [data-report-tabs], [data-save-bar], [data-toast-stack], [role="dialog"]')) return;
  requestAnimationFrame(() => {
    if (document.activeElement !== el) return;
    // Campo escondido (sr-only) dentro de um rótulo: o que importa é o rótulo.
    const target = el.classList.contains('sr-only') ? (el.closest('label') ?? el) : el;
    const rect = target.getBoundingClientRect();
    const { top, bottom } = unobscuredArea();
    if (rect.top < top || rect.bottom > bottom) target.scrollIntoView({ block: 'center' });
  });
}

// Título (h2) da tela atual; recebe o foco ao trocar de aba.
const pageTitle = () => document.querySelector('main [data-page-title]');
// Linha do menu de Ajustes que abre a página (components/SettingsMenu.jsx).
const settingsRow = (page) => document.querySelector(`main [data-settings-row="${page}"]`);

// Foca o elemento assim que ele existir (as abas carregadas sob demanda mostram a silhueta antes).
// Devolve a função que cancela a espera.
function focusWhenReady(find, onFocused, timeout = 4000) {
  const attempt = () => {
    const el = find();
    if (!el?.isConnected) return false;
    el.focus({ preventScroll: true });
    onFocused?.(el);
    return true;
  };
  if (attempt()) return () => {};
  const observer = new MutationObserver(() => attempt() && stop());
  const timer = setTimeout(stop, timeout);
  function stop() {
    observer.disconnect();
    clearTimeout(timer);
  }
  observer.observe(document.body, { childList: true, subtree: true });
  return stop;
}

// Sincronizado mostra só o ícone; pendente e offline mostram também um texto curto
// (abaixo de 400px, só o ícone com um ponto laranja).
const SYNC_BADGES = {
  syncing: { label: 'Sincronizando', short: null, className: 'text-zinc-300', Icon: null },
  synced: { label: 'Sincronizado', short: null, className: 'text-gold-300', Icon: CloudCheck },
  pending: { label: 'Envio pendente', short: 'Pendente', className: 'text-orange-400', Icon: CloudUpload },
  offline: { label: 'Offline', short: 'Offline', className: 'text-zinc-400', Icon: CloudOff },
  // Login ligado e o banco recusando a conta: as alterações ficam na fila (veja AccessBanner).
  denied: { label: 'Acesso negado pelo banco', short: 'Negado', className: 'text-rose-300', Icon: CloudAlert },
};

const syncLabel = (status, pending) =>
  status === 'pending' && pending > 1 ? `${pending} envios pendentes` : SYNC_BADGES[status].label;

// Texto anunciado (aria-live) quando o estado da sincronização muda.
const SYNC_ANNOUNCEMENTS = {
  syncing: '',
  synced: 'Tudo sincronizado',
  pending: 'Envio pendente: será enviado quando a internet voltar',
  offline: 'Sem conexão: as alterações ficam no aparelho',
  denied: 'O banco recusou o acesso: as alterações ficam no aparelho',
};

// aria-disabled (e não disabled) para o botão não perder o foco enquanto sincroniza.
function SyncButton({ status, pending, onClick, disabled }) {
  const badge = SYNC_BADGES[status];
  const label = syncLabel(status, pending);
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled}
      title={`${label} · toque para sincronizar`}
      aria-label={`${label}. Sincronizar agora`}
      className={cx(
        'relative flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/8 bg-white/4 text-xs font-semibold transition-colors hover:bg-white/8 aria-disabled:hover:bg-white/4',
        badge.short ? 'px-3 max-[400px]:w-11 max-[400px]:justify-center max-[400px]:px-0' : 'w-11 justify-center',
        badge.className,
      )}
    >
      {badge.Icon ? <badge.Icon size={18} strokeWidth={2.2} aria-hidden /> : <Spinner size={18} />}
      {badge.short && (
        <>
          <span className="max-[400px]:hidden">
            {status === 'pending' && pending > 1 ? `${pending} pendentes` : badge.short}
          </span>
          <span
            aria-hidden
            className="absolute -right-0.5 -top-0.5 hidden h-2.5 w-2.5 rounded-full bg-orange-400 ring-2 ring-ink max-[400px]:block"
          />
        </>
      )}
    </button>
  );
}

// Sucesso no dourado da marca; aviso em laranja (bem distinto do dourado); erro em rosa.
const TOAST_TONES = {
  success: { Icon: CircleCheck, className: 'border-gold-400/30 text-gold-50', iconClass: 'text-gold-300' },
  warning: { Icon: CircleAlert, className: 'border-orange-400/35 text-orange-100', iconClass: 'text-orange-400' },
  error: { Icon: CircleX, className: 'border-rose-400/30 text-rose-200', iconClass: 'text-rose-300' },
  neutral: { Icon: Info, className: 'border-white/10 text-zinc-100', iconClass: 'text-zinc-400' },
};

// Texto lido pela região aria-live (sempre montada); com ação, avisa que ela está disponível.
const toastAnnouncement = (toast) =>
  [toast.text, toast.detail, toast.action && `${toast.action.label} disponível`].filter(Boolean).join('. ');

// Aviso flutuante, acima da navegação. Com `action`, ganha o botão da ação (ex.: "Desfazer"),
// um botão de fechar e uma barra de tempo; o tempo (e a barra) param enquanto o ponteiro ou o
// foco estiverem nele. Quem anuncia o texto é a região aria-live do App, não o próprio aviso.
function Toast({ toast, onAction, onClose, onPause, onResume }) {
  const actionRef = useRef(null);
  const pausedBy = useRef({ hover: false, focus: false });
  const [paused, setPaused] = useState(false);
  const focusAction = Boolean(toast.focusAction);

  // Exclusão feita pelo teclado: o botão excluído some, então o foco vai para o "Desfazer".
  useEffect(() => {
    if (focusAction) actionRef.current?.focus();
  }, [focusAction]);

  const setPause = (reason, on) => {
    const before = pausedBy.current.hover || pausedBy.current.focus;
    pausedBy.current[reason] = on;
    const after = pausedBy.current.hover || pausedBy.current.focus;
    if (after === before) return;
    setPaused(after);
    if (after) onPause();
    else onResume();
  };

  const tone = TOAST_TONES[toast.tone] ?? TOAST_TONES.success;
  const Icon = toast.Icon ?? tone.Icon;
  return (
    <div
      data-toast
      onPointerEnter={() => setPause('hover', true)}
      onPointerLeave={() => setPause('hover', false)}
      onFocus={() => setPause('focus', true)}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setPause('focus', false)}
      className={cx(
        'relative flex max-w-sm items-center gap-2.5 overflow-hidden rounded-2xl border bg-surface-raised/95 pl-3.5 text-sm font-semibold shadow-2xl shadow-black/70 backdrop-blur-xl motion-safe:animate-toast-in',
        toast.action ? 'pointer-events-auto w-full py-1.5 pr-1' : 'py-3 pr-4',
        tone.className,
      )}
    >
      <Icon size={18} strokeWidth={2.2} className={cx('shrink-0', tone.iconClass)} aria-hidden />
      <p className="min-w-0 flex-1 text-balance leading-snug">
        {toast.text}
        {toast.detail && <span className="block text-xs font-medium text-zinc-400">{toast.detail}</span>}
      </p>
      {toast.action && (
        <>
          <span className="flex shrink-0 items-center">
            <button
              ref={actionRef}
              type="button"
              onClick={onAction}
              className="flex h-11 items-center gap-1.5 rounded-xl px-2.5 font-bold text-zinc-50 transition-colors hover:bg-white/8 active:bg-white/12"
            >
              {toast.action.Icon && <toast.action.Icon size={16} strokeWidth={2.4} aria-hidden />}
              {toast.action.label}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar aviso"
              className="grid h-11 w-11 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/8 hover:text-zinc-100"
            >
              <X size={18} strokeWidth={2.4} aria-hidden />
            </button>
          </span>
          {/* Tempo restante; sem animação para quem prefere menos movimento. */}
          <span aria-hidden className="absolute inset-x-3 bottom-1 h-0.5 rounded-full bg-white/15 motion-reduce:hidden">
            <span
              className="block h-full origin-left rounded-full bg-gold-300/80 motion-safe:animate-shrink"
              style={{ animationDuration: `${toast.duration}ms`, animationPlayState: paused ? 'paused' : 'running' }}
            />
          </span>
        </>
      )}
    </div>
  );
}

// O monograma do ícone do app sobre preto, com um brilho sutil.
function Logo() {
  return (
    <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#0a0a0a] shadow-[0_0_22px_-6px] shadow-gold-400/45 ring-1 ring-inset ring-gold-400/25">
      <BrandGlyph className="h-10 w-10" />
    </span>
  );
}

// Carregamento inicial: a silhueta da tela Registrar (cabeçalho, faixa da semana, cartões e navegação).
function LoadingScreen() {
  return (
    <div className="min-h-screen text-zinc-100">
      <div className="pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-16 max-w-md items-center justify-between gap-3 px-4 py-2">
          <div className="flex min-w-0 items-center gap-3">
            <Logo />
            <p className="text-lg font-extrabold leading-tight tracking-tight">{APP_NAME}</p>
          </div>
          <div aria-hidden className="flex gap-2">
            <span className="h-11 w-11 rounded-full bg-white/4 motion-safe:animate-pulse" />
            <span className="h-11 w-11 rounded-full bg-white/4 motion-safe:animate-pulse" />
          </div>
        </div>
      </div>
      <main className="mx-auto max-w-md px-4 pt-5">
        <Skeleton strip label="Carregando seus dados…" />
      </main>
      <div aria-hidden className="pb-safe fixed inset-x-0 bottom-0 border-t border-white/6 bg-ink/90 backdrop-blur-xl">
        <div className="mx-auto grid h-16 max-w-md grid-cols-3 place-items-center">
          {TABS.map((tab) => (
            <span key={tab.id} className="h-7 w-14 rounded-full bg-white/4 motion-safe:animate-pulse" />
          ))}
        </div>
      </div>
    </div>
  );
}

// Primeira abertura sem internet: ainda não há cópia dos registros neste aparelho.
function OfflineFirstRun({ title, onRetry, retrying }) {
  return (
    <div>
      <PageTitle title={title} />
      <EmptyState
        Icon={CloudOff}
        iconClass="bg-orange-400/10 text-orange-400 ring-1 ring-inset ring-orange-400/15"
        title="Sem conexão"
        text="Seus registros aparecem assim que a internet voltar."
        action={
          <button
            type="button"
            onClick={retrying ? undefined : onRetry}
            aria-disabled={retrying}
            className="btn-secondary flex h-11 items-center gap-2 rounded-2xl px-5 font-bold transition-colors"
          >
            {retrying ? <Spinner size={17} /> : <RefreshCw size={17} strokeWidth={2.4} aria-hidden />}
            Tentar de novo
          </button>
        }
      />
    </div>
  );
}

export default function App() {
  const [view, setView] = useState('input');
  const [entries, setEntries] = useState([]);
  const [status, setStatus] = useState('syncing');
  const [held, setHeld] = useState(0); // registros que sumiram da nuvem e continuam aqui
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [date, setDate] = useState(todayISO);
  // Backup no Google Drive ligado e em dia: o lembrete de backup não precisa aparecer.
  const driveCovered = useDriveCovered();
  // O formulário tem alterações não salvas? (informado pelo próprio EntryForm)
  const unsavedForm = useRef(false);
  const trackUnsavedForm = useCallback((unsaved) => {
    unsavedForm.current = unsaved;
  }, []);
  // Virada do dia com o app aberto: o formulário que estava em "hoje", sem alterações, passa
  // para o novo dia. Com alterações não salvas, fica onde está (no dia em que foram feitas).
  const today = useToday(
    useCallback((previous, next) => {
      if (!unsavedForm.current) setDate((current) => (current === previous ? next : current));
    }, []),
  );
  const [settings, setSettings] = useState(() => settingsStore.get());
  const [settingsPending, setSettingsPending] = useState(() => settingsStore.pendingCount());
  // Passos e app Android: lê ao abrir e ao voltar para a tela; agenda os lembretes de caminhada.
  const stepsState = useStepsSync({ store: stepsStore, heartStore, sleepStore, native, settings, today });
  const refreshSteps = stepsState.refresh;
  useFirstStepsCheck();
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const toastDeadline = useRef(0);
  const toastRemaining = useRef(0);
  const toastSeq = useRef(0);
  const entriesRef = useRef(entries);
  // Página de Ajustes aberta (um id de components/settings-pages.js); null é o menu.
  const [settingsPage, setSettingsPage] = useState(null);
  const returnView = useRef('input');
  const menuScroll = useRef(0);
  const directPage = useRef(false);
  const settingsButtonRef = useRef(null);
  // Para onde o foco vai depois de trocar de tela: { view, page, target: 'title' | elemento | função
  // que o encontra, scroll: a rolagem da tela }.
  const focusRequest = useRef(null);
  // Comemoração do último salvamento: check no botão e no anel; chama quando a sequência aumenta.
  const [celebration, setCelebration] = useState(null);
  const celebrationSeq = useRef(0);
  // De que lado a tela nova entra (lib/arrival.js), e o mesmo para o dia do formulário.
  const mainRef = useRef(null);
  const arrival = useRef('rise');
  const dayArrival = useRef({ day: null, side: null });
  // A aba em que o indicador da navegação está (em Ajustes, ele some e fica onde estava).
  const [navIndex, setNavIndex] = useState(0);
  const [settling, setSettling] = useState(false);
  const settleTimer = useRef(null);
  const [scrolled, setScrolled] = useState(() => window.scrollY > 8);
  const [firstRun] = useState(() => !loadedBefore());
  // Login ligado e o banco recusando as requisições desta conta (401/403 mesmo com o token renovado).
  const accessDenied = useSyncExternalStore(cloud.onAccessChange, cloud.accessDenied);

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  const hideToastIn = useCallback((ms) => {
    clearTimeout(toastTimer.current);
    toastDeadline.current = Date.now() + ms;
    toastTimer.current = setTimeout(() => setToast(null), ms);
  }, []);

  // Pausa (ponteiro ou foco no aviso) e retoma de onde parou, como a barra de tempo.
  const pauseToast = useCallback(() => {
    clearTimeout(toastTimer.current);
    toastRemaining.current = Math.max(0, toastDeadline.current - Date.now());
  }, []);
  const resumeToast = useCallback(() => hideToastIn(Math.max(toastRemaining.current, 1500)), [hideToastIn]);

  // tone: 'success' | 'warning' | 'error' | 'neutral'.
  // options: { action: { label, Icon, onClick, focusAfter }, detail, duration, focusAction, Icon }.
  // Devolve o id do aviso.
  const showToast = useCallback(
    (text, tone = 'success', options = {}) => {
      const id = ++toastSeq.current;
      const duration =
        options.duration ?? (options.action ? UNDO_TOAST_MS : tone === 'error' ? ERROR_TOAST_MS : TOAST_MS);
      setToast({ id, text, tone, ...options, duration });
      hideToastIn(duration);
      return id;
    },
    [hideToastIn],
  );

  const hideToast = useCallback(() => {
    clearTimeout(toastTimer.current);
    setToast(null);
  }, []);

  // Altera o aviso só se ele ainda estiver na tela.
  const updateToast = useCallback((id, patch) => setToast((t) => (t?.id === id ? { ...t, ...patch } : t)), []);

  // Primeira instalação do service worker: o app passa a abrir também sem internet.
  const notifyOfflineReady = useCallback(() => showToast('Pronto para usar offline'), [showToast]);

  const applyLoad = useCallback((result) => {
    // O estado do store, não o resultado: o load dos ajustes pode terminar depois, e uma
    // gravação feita nesse meio-tempo já está no store.
    setEntries(store.entries());
    setStatus(result.status);
    setHeld(store.heldCount());
    setLoaded(true);
  }, []);

  // Avisa das gravações recusadas pelo servidor. Devolve true se havia alguma.
  const reportRejected = useCallback(
    (rejected) => {
      if (!rejected?.length) return false;
      showToast(rejectionMessage(rejected), 'error');
      return true;
    },
    [showToast],
  );

  const applyLoadAll = useCallback(
    ([entriesResult]) => {
      // O estado do store, como nos registros: um ajuste salvo depois que o load dos ajustes
      // terminou (enquanto o dos registros ainda corria) não pode voltar atrás.
      setSettings(settingsStore.get());
      setSettingsPending(settingsStore.pendingCount());
      applyLoad(entriesResult);
      reportRejected(entriesResult.rejected);
    },
    [applyLoad, reportRejected],
  );

  // Envia o que ficou pendente e baixa a versão da nuvem (os passos vêm em paralelo, sem segurar
  // o indicador de sincronização).
  const sync = useCallback(async () => {
    setStatus('syncing');
    refreshSteps();
    applyLoadAll(await loadAll());
  }, [applyLoadAll, refreshSteps]);

  useEffect(() => {
    // Primeira carga (o estado inicial já é "sincronizando").
    loadAll().then(applyLoadAll);
    // Quando a conexão volta, envia o que ficou pendente.
    window.addEventListener('online', sync);
    return () => window.removeEventListener('online', sync);
  }, [applyLoadAll, sync]);

  // Ao voltar para o app (ou para a aba), baixa de novo os registros e os ajustes: o plano de
  // caminhada pode ter mudado em outro aparelho, e os lembretes do celular seguem o da nuvem.
  useEffect(() => native.onAppResume(() => loadAll().then(applyLoadAll)), [applyLoadAll]);

  // Cabeçalho transparente no topo; ao rolar, ganha fundo e borda.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    document.addEventListener('focusin', revealFocused);
    return () => document.removeEventListener('focusin', revealFocused);
  }, []);

  // Título da aba do navegador e cor do brilho do fundo (index.css) por tela.
  useEffect(() => {
    document.title = `${SETTINGS_PAGES[settingsPage] ?? PAGE_TITLES[view]} · ${APP_NAME}`;
    document.documentElement.dataset.tab = view;
  }, [view, settingsPage]);

  // Depois de trocar de tela, o foco vai para o título dela (ou para onde goTo pediu),
  // em vez de cair no <body>.
  useEffect(() => {
    const request = focusRequest.current;
    if (request?.view !== view || request.page !== settingsPage) return undefined;
    const { target, scroll } = request;
    return focusWhenReady(
      () => (target === 'title' ? pageTitle() : typeof target === 'function' ? target() : target),
      (el) => {
        if (focusRequest.current === request) focusRequest.current = null;
        if (scroll) window.scrollTo({ top: scroll });
        if (typeof target === 'function') el.scrollIntoView({ block: 'nearest' });
      },
    );
  }, [view, settingsPage]);

  useEffect(() => {
    if (status === 'synced') markLoaded();
  }, [status]);

  // A tela nova entra do lado para onde a pessoa foi (ao abrir o app, sobe de leve); outro dia na
  // faixa da semana, só o formulário entra, do lado do dia escolhido.
  useLayoutEffect(
    () => (loaded && arrival.current ? arrive(mainRef.current, arrival.current) : undefined),
    [loaded, view, settingsPage],
  );
  useLayoutEffect(() => {
    const { day, side } = dayArrival.current;
    return day === date && side ? arrive(mainRef.current?.querySelector('form'), side) : undefined;
  }, [date]);

  // Depois de salvar, o formulário é montado de novo (a key inclui updatedAt) e o botão salvar
  // some com o foco: devolve o foco a ele.
  useEffect(() => {
    if (!celebration || view !== 'input') return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    document.querySelector('main [data-save-button]')?.focus({ preventScroll: true });
  }, [celebration, view]);

  const entriesByDate = useMemo(() => new Map(entries.map((e) => [e.date, e])), [entries]);
  const streak = useMemo(() => dietStreak(entries, today), [entries, today]);
  const existing = entriesByDate.get(date);

  // Devolve false se o servidor recusou a gravação (a tela volta ao que está na nuvem).
  const saveEntry = async (fields) => {
    setSaving(true);
    const entry = {
      ...existing,
      ...fields,
      // Registro novo: a própria data é o id, então duas abas ou dois aparelhos gravam no mesmo
      // nó em vez de criar dois registros no mesmo dia. Registros antigos mantêm o id que têm.
      id: existing?.id ?? date,
      date,
      updatedAt: new Date().toISOString(),
    };
    const result = await store.save(entry);
    // O estado do store depois do envio, não uma lista de antes dele: uma exclusão feita
    // enquanto o envio corria não pode ser desfeita aqui.
    setEntries(store.entries());
    setStatus(result.status);
    setSaving(false);
    // Recusado: a tela volta a mostrar o que está na nuvem.
    if (reportRejected(result.rejected)) {
      haptic('reject');
      sync();
      return false;
    }
    haptic('confirm'); // gravado (na nuvem ou, sem conexão, no aparelho)
    if (result.synced) showToast(existing ? 'Registro atualizado' : 'Registro salvo');
    else if (result.denied) showToast(`Salvo no aparelho: ${DENIED}`, 'warning');
    else showToast('Sem conexão: salvo no aparelho, envio quando a internet voltar', 'warning');
    return true;
  };

  // Hábitos personalizados (lib/habits.js): num dia já salvo, o toque grava na hora, só o campo
  // `habits` do registro, pela mesma fila. O formulário aberto não é montado de novo por isso (a key
  // dele continua a de antes do toque), então o que estiver por salvar nos outros campos não se perde.
  const [habitSave, setHabitSave] = useState(null);
  const formStamp = existing?.updatedAt ?? existing?.id ?? 'novo';
  const formKey = habitSave?.date === date && habitSave.updatedAt === existing?.updatedAt ? habitSave.key : formStamp;
  const saveHabits = async (habits) => {
    // O registro como está no store agora: um salvamento em andamento já entrou nele.
    const current = store.entries().find((e) => e.date === date);
    if (!current) return;
    // Sem nenhum valor, o campo some do registro (undefined não vai para o JSON gravado).
    const entry = {
      ...current,
      habits: Object.keys(habits).length ? habits : undefined,
      updatedAt: new Date().toISOString(),
    };
    setHabitSave({ date, updatedAt: entry.updatedAt, key: formKey });
    const saving = store.save(entry);
    setEntries(store.entries());
    const result = await saving;
    setEntries(store.entries());
    setStatus(result.status);
    if (reportRejected(result.rejected)) sync();
  };

  // Desfaz uma exclusão: grava de novo o registro exatamente como era (mesmo id e campos).
  const undoDelete = async (entry) => {
    tap();
    hideToast();
    if (entriesRef.current.some((e) => e.date === entry.date && e.id !== entry.id)) {
      showToast(`Não deu para desfazer: já há outro registro em ${formatDayMonth(entry.date)}`, 'warning');
      return;
    }
    setEntries((list) => sortByDate([...list.filter((e) => e.id !== entry.id), entry]));
    // Entra na fila na hora (sobrevive a uma recarga); o store só envia o PUT depois que o
    // DELETE do mesmo registro terminar, então ele nunca chega ao Firebase antes da exclusão.
    const result = await store.save(entry);
    setStatus(result.status);
    if (reportRejected(result.rejected)) sync();
    else if (result.synced) showToast('Registro restaurado');
    else if (result.denied) showToast(`Restaurado no aparelho: ${DENIED}`, 'warning');
    else showToast('Sem conexão: restaurado no aparelho, envio quando a internet voltar', 'warning');
  };

  // Sem confirmação: o registro some na hora e o aviso oferece "Desfazer" por alguns segundos.
  // Excluir outro registro troca o aviso; a exclusão anterior continua valendo.
  const deleteEntry = (entry) => {
    tap();
    const viaKeyboard = document.activeElement?.matches?.(':focus-visible') ?? false;
    setEntries((list) => list.filter((e) => e.id !== entry.id));
    const removal = store.remove(entry.id);
    let undone = false;
    const toastId = showToast(`Registro de ${formatDayMonth(entry.date)} excluído`, 'neutral', {
      Icon: Trash2,
      focusAction: viaKeyboard,
      action: {
        label: 'Desfazer',
        onClick: () => {
          if (undone) return;
          undone = true;
          undoDelete(entry);
        },
        // Depois de desfazer, o foco volta para o registro restaurado (ou para o título da tela).
        focusAfter: () =>
          document.querySelector(`main [aria-label^="Excluir"][aria-label$="${formatFull(entry.date)}"]`) ??
          document.querySelector(`main [aria-label$="${formatFull(entry.date)}"]`),
      },
    });
    removal.then((result) => {
      setStatus(result.status);
      if (reportRejected(result.rejected)) sync();
      else if (!result.synced)
        updateToast(toastId, {
          tone: 'warning',
          detail: result.denied ? `Fica no aparelho: ${DENIED}` : 'Sem conexão: envio quando a internet voltar',
        });
    });
  };

  const changeSettings = useCallback(
    async (patch) => {
      tap();
      const saving = settingsStore.save(patch);
      setSettings(settingsStore.get());
      const { rejected } = await saving;
      setSettingsPending(settingsStore.pendingCount());
      if (rejected) {
        haptic('reject');
        showToast('Não foi possível salvar os ajustes: o servidor recusou os dados', 'error');
        sync(); // volta aos ajustes da nuvem
      }
    },
    [showToast, sync],
  );

  // Registros que sumiram da nuvem (HeldBanner): enviar de novo ou aceitar a exclusão.
  const restoreHeld = async () => {
    setStatus('syncing');
    const result = await store.restoreHeld();
    setEntries(store.entries());
    setStatus(result.status);
    setHeld(store.heldCount());
    if (reportRejected(result.rejected)) return;
    if (result.synced) showToast('Registros de volta na nuvem');
    else
      showToast(
        result.denied ? `Na fila do aparelho: ${DENIED}` : 'Na fila: envio quando a internet voltar',
        'warning',
      );
  };
  const discardHeld = () => {
    setEntries(store.discardHeld());
    setHeld(store.heldCount());
    showToast('Excluídos deste aparelho', 'neutral');
  };

  // Importação de backup (modo mesclar): grava registro a registro pelo store, nunca exclui.
  // Tudo entra na fila antes do primeiro envio, então uma recarga no meio não perde nada.
  // Os passos do arquivo (só os dias novos ou diferentes) vão pelo store dos passos, e os batimentos e
  // o sono, pelos deles.
  // `also`: o que a mesma importação já gravou só no aparelho ("2 fotos"), para o aviso final.
  const importBackup = async (
    { entries: incoming, settings: imported, steps, heart = {}, sleep = {}, added, replaced, also = [] },
    onProgress,
  ) => {
    const result = await store.saveMany(incoming, onProgress);
    const { unsynced, rejected } = result;
    if (incoming.length) {
      setEntries(store.entries());
      setStatus(result.status);
    }
    const stepDays = steps ? Object.keys(steps).length : 0;
    if (stepDays) await stepsStore.saveMany(steps);
    const heartDays = Object.keys(heart).length;
    if (heartDays) {
      // A cópia local pode estar atrás da nuvem: compara de novo com ela, para nenhum dia voltar no tempo.
      await heartStore.load();
      await heartStore.saveMany(planHeartImport(heart, heartStore.get()).writes);
    }
    const nights = Object.keys(sleep).length;
    if (nights) {
      await sleepStore.load();
      await sleepStore.saveMany(planSleepImport(sleep, sleepStore.get()).writes);
    }
    if (stepDays || heartDays || nights) refreshSteps();
    const measured = [
      stepDays && `passos de ${plural(stepDays, 'dia', 'dias')}`,
      heartDays && `batimentos de ${plural(heartDays, 'dia', 'dias')}`,
      nights && `sono de ${plural(nights, 'noite', 'noites')}`,
    ].filter(Boolean);
    if (imported) await changeSettings(imported);
    else tap();

    if (rejected.length) {
      showToast(
        `Backup importado em parte: ${plural(rejected.length, 'registro recusado', 'registros recusados')} pelo servidor`,
        'error',
      );
      sync(); // a tela volta a mostrar o que está na nuvem
    } else if (unsynced) {
      showToast(
        `Backup importado no aparelho: ${plural(unsynced, 'envio pendente', 'envios pendentes')} ${
          result.denied ? `(${DENIED})` : 'até a internet voltar'
        }`,
        'warning',
      );
    } else if (incoming.length) {
      const parts = [
        added && plural(added, 'novo', 'novos'),
        replaced && plural(replaced, 'atualizado', 'atualizados'),
        ...measured,
        ...also,
      ].filter(Boolean);
      showToast(`Backup importado: ${parts.join(', ')}`);
    } else if (measured.length || also.length) {
      showToast(`Backup importado: ${[...measured, ...also].join(', ')}`);
    } else {
      showToast('Metas do backup aplicadas');
    }
  };

  // Salva e prepara a comemoração: check com "pop" no botão e no anel do dia e, se a
  // sequência na dieta aumentou, a chama do cabeçalho brilha. Gravação recusada não comemora.
  const submitEntry = async (fields) => {
    const before = dietStreak(entriesRef.current, today);
    const after = dietStreak([...entriesRef.current.filter((e) => e.date !== date), { ...fields, date }], today);
    clearTimeout(settleTimer.current);
    setSettling(true);
    const saved = await saveEntry(fields);
    settleTimer.current = setTimeout(() => setSettling(false), SETTLE_MS);
    if (!saved) return;
    setCelebration({ id: ++celebrationSeq.current, date, streakUp: after > before });
  };

  // `side`: de que lado o formulário do novo dia entra; sem ele (vindo de outra tela), não anima.
  const changeDate = (day, side = day > date ? 'forward' : 'back') => {
    setCelebration(null);
    dayArrival.current = { day, side };
    setDate(day);
  };

  // focus: 'title' (título da nova tela), um elemento ou uma função que o encontra.
  // page e scroll: só nos Ajustes (a página, e a rolagem do menu ao voltar para ele).
  const goTo = (tab, focus = 'title', { page = null, scroll = 0 } = {}) => {
    setCelebration(null);
    arrival.current = arrivalSide({ view, page: settingsPage }, { view: tab, page });
    if (tab !== 'settings') setNavIndex(TABS.findIndex(({ id }) => id === tab));
    setView(tab);
    setSettingsPage(page);
    window.scrollTo({ top: 0 });
    focusRequest.current = { view: tab, page, target: focus, scroll };
  };

  const editDate = (day) => {
    changeDate(day, null);
    goTo('input');
  };

  // O lembrete só fala das fotos no dia delas (a cada duas semanas). undefined: o acervo ainda não foi lido.
  const photos = usePhotos();
  const photosFrom = useMemo(() => {
    if (!photos.ready) return undefined;
    if (!photos.available) return null;
    return photoReminderDate([...photos.byDate.keys()], today, settings.weighInDay ?? 0);
  }, [photos, today, settings.weighInDay]);

  // Lembrete de registro no app Android; tocar nele abre o Registrar no dia do lembrete. No dia da
  // pesagem (settings.weighInDay, domingo por padrão) o texto fala do peso.
  useLogReminderSync({
    native,
    reminder: settings.logReminder,
    weighInDay: settings.weighInDay ?? 0,
    photosFrom,
    entries,
    today,
    loaded,
    databaseUrl: FIREBASE_DATABASE_URL,
    userId: USER_ID,
    onOpen: (day) => editDate(day && day <= today ? day : today),
  });
  useWidgetSync({ native, entries, today, loaded, stepGoal: settings.stepGoal });
  useAppShortcuts({ native, onRegister: () => editDate(today), onReport: () => goTo('report') });

  // Ajustes é uma tela própria: a engrenagem abre o menu, e cada linha dele abre a sua página.
  // openSettings('conta') vai direto a uma página, de qualquer tela (os ids estão em
  // components/settings-pages.js); sem nada, abre o menu.
  const openSettings = (page = null) => {
    // Página aberta de outra tela (o aviso de acesso negado, os primeiros passos): "Voltar" devolve
    // a pessoa para lá, sem passar pelo menu.
    directPage.current = Boolean(page) && view !== 'settings';
    if (view !== 'settings') returnView.current = view;
    menuScroll.current = view === 'settings' && !settingsPage ? window.scrollY : 0;
    goTo('settings', 'title', { page });
  };
  // "Voltar" (o botão da tela, a engrenagem e o voltar do Android) sai da página para o menu, na
  // linha de onde a pessoa veio, e do menu para a aba de origem, com o foco na engrenagem. A página
  // aberta por um atalho de outra tela volta direto para essa tela.
  const closeSettings = () => goTo(returnView.current, settingsButtonRef.current);
  const closeSettingsPage = () =>
    directPage.current
      ? goTo(returnView.current)
      : goTo('settings', () => settingsRow(settingsPage), { scroll: menuScroll.current });
  const leaveSettings = () => (settingsPage ? closeSettingsPage() : closeSettings());

  const inSettings = view === 'settings';
  const onBackFromMenu = useEffectEvent(closeSettings);
  const onBackFromPage = useEffectEvent(closeSettingsPage);
  useEffect(() => (inSettings ? pushBackHandler(() => onBackFromMenu()) : undefined), [inSettings]);
  useEffect(() => (settingsPage ? pushBackHandler(() => onBackFromPage()) : undefined), [settingsPage]);

  const pendingCount = store.pendingCount() + settingsPending;
  const shownStatus =
    accessDenied && status !== 'syncing' ? 'denied' : status === 'synced' && settingsPending ? 'pending' : status;
  const syncAnnouncement =
    shownStatus === 'pending' ? `${syncLabel('pending', pendingCount)}: será enviado quando a internet voltar` : '';
  // Primeira abertura offline: no lugar do conteúdo da aba, um aviso (Ajustes continua acessível).
  const offlineFirstRun =
    firstRun && status === 'offline' && !accessDenied && entries.length === 0 && view !== 'settings';

  // Fechar o aviso ou usar a ação dele tira o aviso da tela: se o foco estava ali, ele vai para
  // um lugar sensato em vez de cair no <body>.
  const toastHasFocus = () => Boolean(document.activeElement?.closest?.('[data-toast]'));
  const closeToast = () => {
    const refocus = toastHasFocus();
    hideToast();
    if (refocus) focusWhenReady(pageTitle);
  };
  const runToastAction = () => {
    const action = toast?.action;
    if (!action) return;
    const refocus = toastHasFocus() || document.activeElement === document.body;
    action.onClick();
    if (refocus) setTimeout(() => focusWhenReady(() => action.focusAfter?.() ?? pageTitle()));
  };

  // Os avisos ficam acima da navegação; na aba Registrar, também acima do botão salvar.
  const toastBottom = !loaded
    ? 'bottom-[calc(1rem+env(safe-area-inset-bottom))]'
    : view === 'input' && !offlineFirstRun
      ? 'bottom-[calc(9.5rem+env(safe-area-inset-bottom))] [@media(max-height:700px)]:bottom-[calc(8rem+env(safe-area-inset-bottom))] [@media(max-height:32rem)]:bottom-[calc(4.75rem+env(safe-area-inset-bottom))]'
      : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))]';

  return (
    <SettingsContext value={settings}>
      <StepsContext value={stepsState}>
        {loaded ? (
          <div className="min-h-screen text-zinc-100">
            {/* Transparente no topo da página; ao rolar, ganha fundo. Em telas muito baixas, deixa de ser fixo. */}
            <header
              className={cx(
                'sticky top-0 z-30 border-b pt-[env(safe-area-inset-top)] transition-colors duration-300 motion-reduce:transition-none [@media(max-height:32rem)]:static',
                scrolled ? 'border-white/6 bg-ink/80 backdrop-blur-xl' : 'border-transparent bg-transparent',
              )}
            >
              {/* Com texto ampliado, os botões descem para uma segunda linha em vez de espremer o título. */}
              <div className="mx-auto flex min-h-16 max-w-md flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2">
                <div className="flex min-w-0 flex-1 basis-40 items-center gap-3">
                  <Logo />
                  {/* Só a marca: a sequência na dieta fica no cabeçalho do dia (DayHeader.jsx). */}
                  <h1 className="min-w-0 text-lg font-extrabold leading-tight tracking-tight wrap-break-word">
                    {APP_NAME}
                  </h1>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-2">
                  <SyncButton
                    status={shownStatus}
                    pending={pendingCount}
                    onClick={sync}
                    disabled={status === 'syncing' || saving}
                  />
                  {/* Anuncia as mudanças de conexão (offline, pendente, sincronizado). */}
                  <span className="sr-only" aria-live="polite" aria-atomic="true">
                    {shownStatus === 'pending' ? syncAnnouncement : SYNC_ANNOUNCEMENTS[shownStatus]}
                  </span>
                  <button
                    ref={settingsButtonRef}
                    type="button"
                    onClick={() => (inSettings ? leaveSettings() : openSettings())}
                    aria-label="Ajustes"
                    aria-current={view === 'settings' ? 'page' : undefined}
                    className={cx(
                      'grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/8 transition-colors',
                      view === 'settings'
                        ? 'border-gold-400/30 bg-gold-400/15 text-gold-300'
                        : 'bg-white/4 text-zinc-300 hover:bg-white/8 hover:text-zinc-100',
                    )}
                  >
                    <Settings
                      size={19}
                      strokeWidth={2.2}
                      aria-hidden
                      className={cx(
                        'transition-transform duration-300 motion-reduce:transition-none',
                        view === 'settings' && 'rotate-90',
                      )}
                    />
                  </button>
                </div>
              </div>
            </header>

            {/* onClick na bolha: vibra ao alternar switches e botões de escolha (lib/haptics.js). */}
            <main
              ref={mainRef}
              data-settling={settling || undefined}
              onClick={tapOnToggle}
              className={cx(
                'mx-auto max-w-md px-4 pt-5',
                // No Registrar, a barra de salvar já traz o seu respiro: no fim da página ela para onde estava.
                view === 'input'
                  ? 'pb-[calc(4rem+var(--prompt-space,0rem)+env(safe-area-inset-bottom))]'
                  : 'pb-[calc(7rem+var(--prompt-space,0rem)+env(safe-area-inset-bottom))]',
              )}
            >
              {accessDenied && view !== 'settings' && <AccessBanner onOpenAccount={() => openSettings('conta')} />}
              {held > 0 && view !== 'settings' && (
                <HeldBanner count={held} onRestore={restoreHeld} onDiscard={discardHeld} />
              )}
              {offlineFirstRun && (
                <OfflineFirstRun title={PAGE_TITLES[view]} onRetry={sync} retrying={status === 'syncing'} />
              )}
              {!offlineFirstRun && view === 'input' && (
                <div className="space-y-3">
                  {/* App Android: aviso de versão nova (no site, não aparece). */}
                  <AppUpdateCard />
                  {/* O que falta para o app ficar pronto neste aparelho, um passo por vez. */}
                  <FirstStepsCard
                    settings={settings}
                    onSettingsChange={changeSettings}
                    onOpenSettings={openSettings}
                    notify={showToast}
                  />
                  {/* Há algo só neste aparelho mais novo do que o último backup completo. */}
                  <BackupReminder
                    entries={entries}
                    settings={settings}
                    notify={showToast}
                    cloudCovered={driveCovered}
                  />
                  <Card highlight>
                    <WeekStrip date={date} today={today} onChange={changeDate} entriesByDate={entriesByDate} />
                  </Card>
                  {/* No dia da pesagem: como foram os 7 dias anteriores. */}
                  {date === today && <WeekSummaryCard entriesByDate={entriesByDate} today={today} />}
                  <EntryForm
                    key={`${date}|${formKey}`}
                    date={date}
                    today={today}
                    existing={existing}
                    entriesByDate={entriesByDate}
                    onSave={submitEntry}
                    onSaveHabits={saveHabits}
                    onUnsavedChange={trackUnsavedForm}
                    onSettingsChange={changeSettings}
                    onOpenSettings={openSettings}
                    saving={saving}
                    justSaved={celebration?.date === date}
                    streak={streak}
                    streakUp={Boolean(celebration?.streakUp)}
                  />
                </div>
              )}
              {!offlineFirstRun && view === 'history' && (
                <HistoryTab
                  entries={entries}
                  today={today}
                  onEdit={editDate}
                  onDelete={deleteEntry}
                  onStart={() => editDate(today)}
                />
              )}
              {!offlineFirstRun && view === 'report' && (
                <Suspense fallback={<Skeleton label="Carregando relatório…" />}>
                  <ReportView
                    entries={entries}
                    today={today}
                    userId={USER_ID}
                    onRegister={() => editDate(today)}
                    onSettingsChange={changeSettings}
                    notify={showToast}
                  />
                </Suspense>
              )}
              {view === 'settings' && (
                <Suspense fallback={<Skeleton label="Carregando ajustes…" />}>
                  <SettingsView
                    page={settingsPage}
                    onOpenPage={openSettings}
                    onBack={leaveSettings}
                    settings={settings}
                    onSettingsChange={changeSettings}
                    entries={entries}
                    onImport={importBackup}
                    status={shownStatus}
                    pendingCount={pendingCount}
                    held={held}
                    onSync={sync}
                    syncDisabled={status === 'syncing' || saving}
                    userId={USER_ID}
                    notify={showToast}
                  />
                </Suspense>
              )}
            </main>

            <nav
              aria-label="Navegação principal"
              className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-white/6 bg-ink/90 backdrop-blur-xl"
            >
              <div className="relative mx-auto grid min-h-16 max-w-md grid-cols-3">
                {/* Indicador da aba ativa: uma pílula só, que desliza até a aba tocada. Tem o mesmo
                    desenho de um botão (pílula e rótulo, este invisível), para cair no lugar certo com
                    qualquer tamanho de texto. Em Ajustes nenhuma aba está ativa: ele some onde estava. */}
                <span
                  aria-hidden
                  data-nav-indicator
                  style={{ translate: `${navIndex * 100}% 0` }}
                  className={cx(
                    'pointer-events-none absolute inset-y-0 left-0 flex w-1/3 flex-col items-center justify-center gap-1 py-1.5 text-[11px] font-semibold transition-[translate,opacity] duration-300 ease-spring motion-reduce:transition-none',
                    view === 'settings' && 'opacity-0',
                  )}
                >
                  <span className="h-7 w-14 rounded-full bg-gold-400/15 ring-1 ring-inset ring-gold-400/20 forced-colors:outline forced-colors:outline-[Highlight]" />
                  <span className="invisible">{TABS[navIndex].label}</span>
                </span>
                {TABS.map(({ id, label, Icon }) => {
                  const active = view === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => goTo(id)}
                      aria-current={active ? 'page' : undefined}
                      className={cx(
                        'relative flex flex-col items-center justify-center gap-1 py-1.5 text-[11px] font-semibold transition-colors',
                        active ? 'text-gold-300' : 'text-zinc-400 hover:text-zinc-200',
                      )}
                    >
                      <span className="grid h-7 w-14 place-items-center">
                        <Icon size={20} strokeWidth={active ? 2.4 : 2} aria-hidden />
                      </span>
                      {label}
                    </button>
                  );
                })}
              </div>
            </nav>
          </div>
        ) : (
          <LoadingScreen />
        )}

        {/* Logo depois do login, no app Android: "Abrir com a digital?". */}
        {loaded && <LockOffer notify={showToast} />}
        {/* Depois dela, num aparelho novo em que a conta trouxe registros: "Seus dados voltaram". */}
        <WelcomeBack
          firstRun={firstRun}
          loaded={loaded}
          status={status}
          entries={entries}
          onOpenSettings={openSettings}
        />

        {/* Avisos flutuantes. Ficam fora do layout para que o UpdatePrompt seja montado uma única vez. */}
        <div
          data-toast-stack
          className={cx('pointer-events-none fixed inset-x-0 z-40 flex flex-col items-center px-2', toastBottom)}
        >
          <UpdatePrompt onOfflineReady={notifyOfflineReady} />
          {toast && (
            <Toast
              key={toast.id}
              toast={toast}
              onAction={runToastAction}
              onClose={closeToast}
              onPause={pauseToast}
              onResume={resumeToast}
            />
          )}
        </div>
        {/* Região sempre montada: só o conteúdo muda, para o leitor de tela anunciar cada aviso. */}
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {toast && toast.tone !== 'error' && <span key={toast.id}>{toastAnnouncement(toast)}</span>}
        </div>
        {/* Erros (ex.: gravação recusada pelo servidor) são anunciados na hora, como alerta. */}
        {toast?.tone === 'error' && (
          <div key={toast.id} role="alert" className="sr-only">
            {toastAnnouncement(toast)}
          </div>
        )}
      </StepsContext>
    </SettingsContext>
  );
}
