import {
  BarChart3,
  CircleAlert,
  CircleCheck,
  CloudCheck,
  CloudOff,
  CloudUpload,
  Flame,
  History,
  Leaf,
  PlusCircle,
  RefreshCw,
  Settings,
  Undo2,
} from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FIREBASE_DATABASE_URL, USER_ID } from './config.js';
import EntryForm from './components/EntryForm.jsx';
import HistoryTab from './components/HistoryTab.jsx';
import Skeleton from './components/Skeleton.jsx';
import UpdatePrompt from './components/UpdatePrompt.jsx';
import { SettingsContext } from './components/settings-context.js';
import { EmptyState, PageTitle, Spinner } from './components/ui.jsx';
import { cx } from './lib/cx.js';
import { parseISODate, todayISO } from './lib/dates.js';
import { tap, tapOnToggle } from './lib/haptics.js';
import { createSettingsStore } from './lib/settings.js';
import { dietStreak } from './lib/stats.js';
import { createEntryStore, sortByDate } from './lib/storage.js';

// O relatório carrega o Recharts, que é pesado: só baixa quando a aba é aberta.
const ReportView = lazy(() => import('./components/ReportView.jsx'));
const SettingsView = lazy(() => import('./components/SettingsView.jsx'));

const store = createEntryStore({ baseUrl: FIREBASE_DATABASE_URL, userId: USER_ID });
const settingsStore = createSettingsStore({ baseUrl: FIREBASE_DATABASE_URL, userId: USER_ID });

const UNDO_TOAST_MS = 6000;

// "12 de out." (com o ano quando não é o corrente)
const shortDate = (iso) =>
  parseISODate(iso).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'short',
    ...(iso.slice(0, 4) !== todayISO().slice(0, 4) && { year: 'numeric' }),
  });

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Registros e ajustes, em paralelo.
const loadAll = () => Promise.all([store.load(), settingsStore.load()]);

const TABS = [
  { id: 'input', label: 'Registrar', Icon: PlusCircle },
  { id: 'history', label: 'Histórico', Icon: History },
  { id: 'report', label: 'Relatório', Icon: BarChart3 },
];

const APP_NAME = 'Diet Tracker';
const PAGE_TITLES = { input: 'Registrar', history: 'Histórico', report: 'Relatório', settings: 'Ajustes' };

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

// Parte da tela livre das barras fixas (cabeçalho, barra de salvar, navegação e avisos).
function unobscuredArea() {
  let top = 0;
  let bottom = window.innerHeight;
  const header = document.querySelector('header');
  if (header && getComputedStyle(header).position !== 'static') top = header.getBoundingClientRect().bottom;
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
  if (el.closest('header, nav, [data-save-bar], [data-toast-stack], [role="dialog"]')) return;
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

// Foca o elemento assim que ele existir (as abas carregadas sob demanda mostram a silhueta antes).
// Devolve a função que cancela a espera.
function focusWhenReady(find, onFocused, timeout = 4000) {
  const attempt = () => {
    const el = find();
    if (!el?.isConnected) return false;
    el.focus({ preventScroll: true });
    onFocused?.();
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
// (abaixo de 400px, só o ícone com um ponto âmbar).
const SYNC_BADGES = {
  syncing: { label: 'Sincronizando', short: null, className: 'text-zinc-300', Icon: null },
  synced: { label: 'Sincronizado', short: null, className: 'text-emerald-300', Icon: CloudCheck },
  pending: { label: 'Envio pendente', short: 'Pendente', className: 'text-amber-300', Icon: CloudUpload },
  offline: { label: 'Offline', short: 'Offline', className: 'text-zinc-400', Icon: CloudOff },
};

const syncLabel = (status, pending) =>
  status === 'pending' && pending > 1 ? `${pending} envios pendentes` : SYNC_BADGES[status].label;

// Texto anunciado (aria-live) quando o estado da sincronização muda.
const SYNC_ANNOUNCEMENTS = {
  syncing: '',
  synced: 'Tudo sincronizado',
  pending: 'Envio pendente: será enviado quando a internet voltar',
  offline: 'Sem conexão: as alterações ficam no aparelho',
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
            className="absolute -right-0.5 -top-0.5 hidden h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-zinc-950 max-[400px]:block"
          />
        </>
      )}
    </button>
  );
}

// Aviso flutuante. Com `action`, ganha um botão (ex.: "Desfazer") e fica parado enquanto
// o ponteiro ou o foco estiverem nele.
function Toast({ toast, onAction, onPause, onResume }) {
  const actionRef = useRef(null);
  const focusAction = Boolean(toast?.focusAction);
  // Exclusão feita pelo teclado: o botão excluído some, então o foco vai para o "Desfazer".
  useEffect(() => {
    if (focusAction) actionRef.current?.focus();
  }, [toast?.id, focusAction]);

  if (!toast) return null;
  const Icon = toast.tone === 'warning' ? CircleAlert : CircleCheck;
  return (
    <div
      key={toast.id}
      role="status"
      onPointerEnter={onPause}
      onPointerLeave={onResume}
      onFocus={onPause}
      onBlur={onResume}
      className={cx(
        'flex max-w-sm items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-semibold shadow-2xl backdrop-blur-xl motion-safe:animate-toast-in',
        toast.action && 'pointer-events-auto w-full py-1.5 pr-1.5',
        toast.tone === 'warning'
          ? 'border-amber-400/30 bg-zinc-900/95 text-amber-200'
          : 'border-emerald-400/30 bg-zinc-900/95 text-emerald-200',
      )}
    >
      <Icon size={18} className="shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        {toast.text}
        {toast.detail && <span className="block text-xs font-medium text-zinc-400">{toast.detail}</span>}
      </span>
      {toast.action && (
        <button
          ref={actionRef}
          type="button"
          onClick={onAction}
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-3 font-bold text-zinc-50 transition-colors hover:bg-white/8 active:bg-white/12"
        >
          {toast.action.Icon && <toast.action.Icon size={16} strokeWidth={2.4} aria-hidden />}
          {toast.action.label}
        </button>
      )}
    </div>
  );
}

function Logo() {
  return (
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-emerald-300 to-teal-500 text-zinc-950 shadow-lg shadow-emerald-500/20">
      <Leaf size={20} strokeWidth={2.4} aria-hidden />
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
            <p className="text-base font-extrabold leading-tight tracking-tight">{APP_NAME}</p>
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
      <div
        aria-hidden
        className="pb-safe fixed inset-x-0 bottom-0 border-t border-white/6 bg-zinc-950/95 backdrop-blur-xl"
      >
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
    <div className="motion-safe:animate-fade-up">
      <PageTitle title={title} />
      <EmptyState
        Icon={CloudOff}
        iconClass="bg-amber-400/10 text-amber-300"
        title="Sem conexão"
        text="Seus registros aparecem assim que a internet voltar."
        action={
          <button
            type="button"
            onClick={retrying ? undefined : onRetry}
            aria-disabled={retrying}
            className="flex h-11 items-center gap-2 rounded-2xl bg-white/6 px-5 font-bold text-zinc-100 transition-colors hover:bg-white/10"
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
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [date, setDate] = useState(todayISO);
  const [settings, setSettings] = useState(() => settingsStore.get());
  const [settingsPending, setSettingsPending] = useState(() => settingsStore.pendingCount());
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const toastSeq = useRef(0);
  const entriesRef = useRef(entries);
  const returnView = useRef('input');
  const settingsButtonRef = useRef(null);
  // Para onde o foco vai depois de trocar de tela: { view, target: 'title' | elemento }.
  const focusRequest = useRef(null);
  // Comemoração do último salvamento: check no botão e no anel; chama quando a sequência aumenta.
  const [celebration, setCelebration] = useState(null);
  const celebrationSeq = useRef(0);
  const [scrolled, setScrolled] = useState(() => window.scrollY > 8);
  const [firstRun] = useState(() => !loadedBefore());

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  const hideToastIn = useCallback((ms) => {
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), ms);
  }, []);

  // options: { action: { label, Icon, onClick }, detail, duration, focusAction }. Devolve o id do aviso.
  const showToast = useCallback(
    (text, tone = 'success', options = {}) => {
      const id = ++toastSeq.current;
      setToast({ id, text, tone, ...options });
      hideToastIn(options.duration ?? (options.action ? UNDO_TOAST_MS : 3200));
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
    setEntries(result.entries);
    setStatus(result.status);
    setLoaded(true);
  }, []);

  const applyLoadAll = useCallback(
    ([entriesResult, settingsResult]) => {
      setSettings(settingsResult.settings);
      setSettingsPending(settingsStore.pendingCount());
      applyLoad(entriesResult);
    },
    [applyLoad],
  );

  // Envia o que ficou pendente e baixa a versão da nuvem.
  const sync = useCallback(async () => {
    setStatus('syncing');
    applyLoadAll(await loadAll());
  }, [applyLoadAll]);

  useEffect(() => {
    // Primeira carga (o estado inicial já é "sincronizando").
    loadAll().then(applyLoadAll);
    // Quando a conexão volta, envia o que ficou pendente.
    window.addEventListener('online', sync);
    return () => window.removeEventListener('online', sync);
  }, [applyLoadAll, sync]);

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
    document.title = `${PAGE_TITLES[view]} · ${APP_NAME}`;
    document.documentElement.dataset.tab = view;
  }, [view]);

  // Depois de trocar de tela, o foco vai para o título dela (ou para onde goTo pediu),
  // em vez de cair no <body>.
  useEffect(() => {
    const request = focusRequest.current;
    if (request?.view !== view) return undefined;
    return focusWhenReady(
      () => (request.target === 'title' ? pageTitle() : request.target),
      () => {
        if (focusRequest.current === request) focusRequest.current = null;
      },
    );
  }, [view]);

  useEffect(() => {
    if (status === 'synced') markLoaded();
  }, [status]);

  // Depois de salvar, o formulário é montado de novo (a key inclui updatedAt) e o botão salvar
  // some com o foco: devolve o foco a ele.
  useEffect(() => {
    if (!celebration || view !== 'input') return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    document.querySelector('main [data-save-button]')?.focus({ preventScroll: true });
  }, [celebration, view]);

  const entriesByDate = useMemo(() => new Map(entries.map((e) => [e.date, e])), [entries]);
  const streak = useMemo(() => dietStreak(entries), [entries]);
  const existing = entriesByDate.get(date);

  const saveEntry = async (fields) => {
    tap();
    setSaving(true);
    const entry = {
      ...existing,
      ...fields,
      id: existing?.id ?? `${date}-${Date.now()}`,
      date,
      updatedAt: new Date().toISOString(),
    };
    const result = await store.save(entry);
    setEntries(result.entries);
    setStatus(result.status);
    setSaving(false);
    if (result.synced) showToast(existing ? 'Registro atualizado' : 'Registro salvo');
    else showToast('Sem conexão: salvo no aparelho, envio quando a internet voltar', 'warning');
  };

  // Desfaz uma exclusão: grava de novo o registro exatamente como era (mesmo id e campos).
  const undoDelete = async (entry, removal) => {
    tap();
    hideToast();
    if (entriesRef.current.some((e) => e.date === entry.date && e.id !== entry.id)) {
      showToast(`Não deu para desfazer: já há outro registro em ${shortDate(entry.date)}`, 'warning');
      return;
    }
    setEntries((list) => sortByDate([...list.filter((e) => e.id !== entry.id), entry]));
    // A exclusão termina antes: assim o PUT nunca chega ao Firebase antes do DELETE.
    await removal;
    const result = await store.save(entry);
    setStatus(result.status);
    if (result.synced) showToast('Registro restaurado');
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
    const toastId = showToast(`Registro de ${shortDate(entry.date)} excluído`, 'success', {
      focusAction: viaKeyboard,
      action: {
        label: 'Desfazer',
        Icon: Undo2,
        onClick: () => {
          if (undone) return;
          undone = true;
          undoDelete(entry, removal);
        },
      },
    });
    removal.then((result) => {
      setStatus(result.status);
      if (!result.synced)
        updateToast(toastId, { tone: 'warning', detail: 'Sem conexão: envio quando a internet voltar' });
    });
  };

  const changeSettings = useCallback(async (patch) => {
    tap();
    const saving = settingsStore.save(patch);
    setSettings(settingsStore.get());
    await saving;
    setSettingsPending(settingsStore.pendingCount());
  }, []);

  // Importação de backup (modo mesclar): grava registro a registro pelo store, nunca exclui.
  const importBackup = async ({ entries: incoming, settings: imported, added, replaced }, onProgress) => {
    let last = null;
    let unsynced = 0;
    for (const [index, entry] of incoming.entries()) {
      last = await store.save(entry);
      if (!last.synced) unsynced++;
      onProgress(index + 1);
    }
    if (last) {
      setEntries(last.entries);
      setStatus(last.status);
    }
    if (imported) await changeSettings(imported);
    else tap();

    if (unsynced) {
      showToast(
        `Backup importado no aparelho: ${plural(unsynced, 'envio pendente', 'envios pendentes')} até a internet voltar`,
        'warning',
      );
    } else if (incoming.length) {
      const parts = [
        added && plural(added, 'novo', 'novos'),
        replaced && plural(replaced, 'atualizado', 'atualizados'),
      ].filter(Boolean);
      showToast(`Backup importado: ${parts.join(', ')}`);
    } else {
      showToast('Metas do backup aplicadas');
    }
  };

  // Salva e prepara a comemoração: check com "pop" no botão e no anel do dia e, se a
  // sequência na dieta aumentou, a chama do cabeçalho brilha.
  const submitEntry = async (fields) => {
    const before = dietStreak(entriesRef.current);
    const after = dietStreak([...entriesRef.current.filter((e) => e.date !== date), { ...fields, date }]);
    await saveEntry(fields);
    setCelebration({ id: ++celebrationSeq.current, date, streakUp: after > before });
  };

  const changeDate = (day) => {
    setCelebration(null);
    setDate(day);
  };

  // focus: 'title' (título da nova tela) ou um elemento.
  const goTo = (tab, focus = 'title') => {
    setCelebration(null);
    setView(tab);
    window.scrollTo({ top: 0 });
    focusRequest.current = { view: tab, target: focus };
  };

  const editDate = (day) => {
    changeDate(day);
    goTo('input');
  };

  // Ajustes é uma tela própria, aberta pela engrenagem; "Voltar" leva à aba de onde veio
  // e devolve o foco à engrenagem.
  const closeSettings = () => goTo(returnView.current, settingsButtonRef.current);
  const toggleSettings = () => {
    if (view === 'settings') return closeSettings();
    returnView.current = view;
    goTo('settings');
  };

  const pendingCount = store.pendingCount() + settingsPending;
  const shownStatus = status === 'synced' && settingsPending ? 'pending' : status;
  const syncAnnouncement =
    shownStatus === 'pending' ? `${syncLabel('pending', pendingCount)}: será enviado quando a internet voltar` : '';
  // Primeira abertura offline: no lugar do conteúdo da aba, um aviso (Ajustes continua acessível).
  const offlineFirstRun = firstRun && status === 'offline' && entries.length === 0 && view !== 'settings';
  const celebrateFlame = Boolean(celebration?.streakUp);

  return (
    <SettingsContext value={settings}>
      {loaded ? (
        <div className="min-h-screen text-zinc-100">
          {/* Transparente no topo da página; ao rolar, ganha fundo. Em telas muito baixas, deixa de ser fixo. */}
          <header
            className={cx(
              'sticky top-0 z-30 border-b pt-[env(safe-area-inset-top)] transition-colors duration-300 motion-reduce:transition-none [@media(max-height:32rem)]:static',
              scrolled ? 'border-white/6 bg-zinc-950/80 backdrop-blur-xl' : 'border-transparent bg-transparent',
            )}
          >
            <div className="mx-auto flex min-h-16 max-w-md items-center justify-between gap-3 px-4 py-2">
              <div className="flex min-w-0 items-center gap-3">
                <Logo />
                <div className="min-w-0">
                  <h1 className="text-base font-extrabold leading-tight tracking-tight wrap-break-word">{APP_NAME}</h1>
                  {streak > 0 ? (
                    <p className="flex min-w-0 items-center gap-1 text-xs font-semibold text-orange-300">
                      <Flame
                        key={celebrateFlame ? celebration.id : 'flame'}
                        size={13}
                        strokeWidth={2.4}
                        aria-hidden
                        className={cx('shrink-0', celebrateFlame && 'motion-safe:animate-flame')}
                      />
                      <span className="truncate">
                        {streak} {streak === 1 ? 'dia' : 'dias'} na dieta
                      </span>
                    </p>
                  ) : (
                    <p className="truncate text-xs text-zinc-400">Seus hábitos, dia a dia</p>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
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
                  onClick={toggleSettings}
                  aria-label="Ajustes"
                  aria-current={view === 'settings' ? 'page' : undefined}
                  className={cx(
                    'grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/8 transition-colors',
                    view === 'settings'
                      ? 'bg-emerald-400/15 text-emerald-300'
                      : 'bg-white/4 text-zinc-300 hover:bg-white/8 hover:text-zinc-100',
                  )}
                >
                  <Settings
                    size={19}
                    strokeWidth={2.2}
                    aria-hidden
                    className={cx(
                      'transition-transform duration-500 motion-reduce:transition-none',
                      view === 'settings' && 'rotate-90',
                    )}
                  />
                </button>
              </div>
            </div>
          </header>

          {/* onClick na bolha: vibra ao alternar switches e botões de escolha (lib/haptics.js). */}
          <main
            onClick={tapOnToggle}
            className="mx-auto max-w-md px-4 pb-[calc(7rem+var(--prompt-space,0rem)+env(safe-area-inset-bottom))] pt-5"
          >
            {offlineFirstRun && (
              <OfflineFirstRun title={PAGE_TITLES[view]} onRetry={sync} retrying={status === 'syncing'} />
            )}
            {!offlineFirstRun && view === 'input' && (
              <EntryForm
                key={`${date}|${existing?.updatedAt ?? existing?.id ?? 'novo'}`}
                date={date}
                existing={existing}
                entriesByDate={entriesByDate}
                onDateChange={changeDate}
                onSave={submitEntry}
                saving={saving}
                justSaved={celebration?.date === date}
              />
            )}
            {!offlineFirstRun && view === 'history' && (
              <HistoryTab
                entries={entries}
                onEdit={editDate}
                onDelete={deleteEntry}
                onStart={() => editDate(todayISO())}
              />
            )}
            {!offlineFirstRun && view === 'report' && (
              <Suspense fallback={<Skeleton label="Carregando relatório…" />}>
                <ReportView entries={entries} userId={USER_ID} />
              </Suspense>
            )}
            {view === 'settings' && (
              <Suspense fallback={<Skeleton label="Carregando ajustes…" />}>
                <SettingsView
                  settings={settings}
                  onSettingsChange={changeSettings}
                  entries={entries}
                  onImport={importBackup}
                  status={shownStatus}
                  pendingCount={pendingCount}
                  onSync={sync}
                  syncDisabled={status === 'syncing' || saving}
                  userId={USER_ID}
                  onBack={closeSettings}
                  notify={showToast}
                />
              </Suspense>
            )}
          </main>

          <nav
            aria-label="Navegação principal"
            className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-white/6 bg-zinc-950/95 backdrop-blur-xl"
          >
            <div className="mx-auto grid min-h-16 max-w-md grid-cols-3">
              {TABS.map(({ id, label, Icon }) => {
                const active = view === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => goTo(id)}
                    aria-current={active ? 'page' : undefined}
                    className={cx(
                      'flex flex-col items-center justify-center gap-1 py-1.5 text-[11px] font-semibold transition-colors',
                      active ? 'text-emerald-300' : 'text-zinc-400 hover:text-zinc-200',
                    )}
                  >
                    <span
                      className={cx(
                        'grid h-7 w-14 place-items-center rounded-full transition-colors',
                        active && 'bg-emerald-400/15',
                      )}
                    >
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

      {/* Avisos flutuantes. Ficam fora do layout para que o UpdatePrompt seja montado uma única vez. */}
      <div className="pointer-events-none fixed inset-x-0 top-[calc(4.75rem+env(safe-area-inset-top))] z-40 flex flex-col items-center px-4">
        <UpdatePrompt onOfflineReady={notifyOfflineReady} />
        <Toast
          toast={toast}
          onAction={() => toast?.action?.onClick()}
          onPause={() => clearTimeout(toastTimer.current)}
          onResume={() => toast && hideToastIn(toast.action ? 3000 : 1500)}
        />
      </div>
    </SettingsContext>
  );
}
