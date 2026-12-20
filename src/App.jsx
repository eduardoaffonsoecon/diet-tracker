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
  Settings,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FIREBASE_DATABASE_URL, USER_ID } from './config.js';
import EntryForm from './components/EntryForm.jsx';
import HistoryTab from './components/HistoryTab.jsx';
import UpdatePrompt from './components/UpdatePrompt.jsx';
import { useToday } from './components/use-today.js';
import { SettingsContext } from './components/settings-context.js';
import { Card, Spinner } from './components/ui.jsx';
import { cx } from './lib/cx.js';
import { formatDayMonth, parseISODate, todayISO } from './lib/dates.js';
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
const ERROR_TOAST_MS = 8000;

// "12 de out." (com o ano quando não é o corrente)
const shortDate = (iso) =>
  parseISODate(iso).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'short',
    ...(iso.slice(0, 4) !== todayISO().slice(0, 4) && { year: 'numeric' }),
  });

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

// Registros e ajustes, em paralelo.
const loadAll = () => Promise.all([store.load(), settingsStore.load()]);

const TABS = [
  { id: 'input', label: 'Registrar', Icon: PlusCircle },
  { id: 'history', label: 'Histórico', Icon: History },
  { id: 'report', label: 'Relatório', Icon: BarChart3 },
];

// Sincronizado mostra só o ícone; pendente e offline mostram também um texto curto.
const SYNC_BADGES = {
  syncing: { label: 'Sincronizando', short: null, className: 'text-zinc-300', Icon: null },
  synced: { label: 'Sincronizado', short: null, className: 'text-emerald-300', Icon: CloudCheck },
  pending: { label: 'Envio pendente', short: 'Pendente', className: 'text-amber-300', Icon: CloudUpload },
  offline: { label: 'Offline', short: 'Offline', className: 'text-zinc-400', Icon: CloudOff },
};

function SyncButton({ status, pending, onClick, disabled }) {
  const badge = SYNC_BADGES[status];
  const label = status === 'pending' && pending > 1 ? `${pending} envios pendentes` : badge.label;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={`${label} · toque para sincronizar`}
      aria-label={`${label}. Sincronizar agora`}
      className={cx(
        'flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/8 bg-white/4 text-xs font-semibold transition-colors hover:bg-white/8 disabled:cursor-default',
        badge.short ? 'px-3' : 'w-11 justify-center',
        badge.className,
      )}
    >
      {badge.Icon ? <badge.Icon size={18} strokeWidth={2.2} aria-hidden /> : <Spinner size={18} />}
      {badge.short && <span>{status === 'pending' && pending > 1 ? `${pending} pendentes` : badge.short}</span>}
    </button>
  );
}

const TOAST_TONES = {
  success: { Icon: CircleCheck, className: 'border-emerald-400/30 bg-zinc-900/95 text-emerald-200' },
  warning: { Icon: CircleAlert, className: 'border-amber-400/30 bg-zinc-900/95 text-amber-200' },
  error: { Icon: TriangleAlert, className: 'border-rose-400/30 bg-zinc-900/95 text-rose-200' },
};

// Aviso flutuante. Com `action`, ganha um botão (ex.: "Desfazer") e fica parado enquanto
// o ponteiro ou o foco estiverem nele. Erros são anunciados na hora (role="alert").
function Toast({ toast, onAction, onPause, onResume }) {
  const actionRef = useRef(null);
  const focusAction = Boolean(toast?.focusAction);
  // Exclusão feita pelo teclado: o botão excluído some, então o foco vai para o "Desfazer".
  useEffect(() => {
    if (focusAction) actionRef.current?.focus();
  }, [toast?.id, focusAction]);

  if (!toast) return null;
  const { Icon, className } = TOAST_TONES[toast.tone] ?? TOAST_TONES.success;
  return (
    <div
      key={toast.id}
      role={toast.tone === 'error' ? 'alert' : 'status'}
      onPointerEnter={onPause}
      onPointerLeave={onResume}
      onFocus={onPause}
      onBlur={onResume}
      className={cx(
        'flex max-w-sm items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-semibold shadow-2xl backdrop-blur-xl motion-safe:animate-toast-in',
        toast.action && 'pointer-events-auto w-full py-1.5 pr-1.5',
        className,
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

function LoadingScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 text-zinc-400">
      <span className="grid h-16 w-16 animate-pulse place-items-center rounded-3xl bg-linear-to-br from-emerald-300 to-teal-500 text-zinc-950 shadow-2xl shadow-emerald-500/30">
        <Leaf size={30} strokeWidth={2.2} />
      </span>
      <p className="text-sm font-medium">Carregando seus dados…</p>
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
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const toastSeq = useRef(0);
  const entriesRef = useRef(entries);
  const returnView = useRef('input');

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
      hideToastIn(options.duration ?? (options.action ? UNDO_TOAST_MS : tone === 'error' ? ERROR_TOAST_MS : 3200));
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

  const entriesByDate = useMemo(() => new Map(entries.map((e) => [e.date, e])), [entries]);
  const streak = useMemo(() => dietStreak(entries, today), [entries, today]);
  const existing = entriesByDate.get(date);

  const saveEntry = async (fields) => {
    tap();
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
    if (reportRejected(result.rejected)) sync();
    else if (result.synced) showToast(existing ? 'Registro atualizado' : 'Registro salvo');
    else showToast('Sem conexão: salvo no aparelho, envio quando a internet voltar', 'warning');
  };

  // Desfaz uma exclusão: grava de novo o registro exatamente como era (mesmo id e campos).
  const undoDelete = async (entry) => {
    tap();
    hideToast();
    if (entriesRef.current.some((e) => e.date === entry.date && e.id !== entry.id)) {
      showToast(`Não deu para desfazer: já há outro registro em ${shortDate(entry.date)}`, 'warning');
      return;
    }
    setEntries((list) => sortByDate([...list.filter((e) => e.id !== entry.id), entry]));
    // Entra na fila na hora (sobrevive a uma recarga); o store só envia o PUT depois que o
    // DELETE do mesmo registro terminar, então ele nunca chega ao Firebase antes da exclusão.
    const result = await store.save(entry);
    setStatus(result.status);
    if (reportRejected(result.rejected)) sync();
    else if (result.synced) showToast('Registro restaurado');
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
          undoDelete(entry);
        },
      },
    });
    removal.then((result) => {
      setStatus(result.status);
      if (reportRejected(result.rejected)) sync();
      else if (!result.synced)
        updateToast(toastId, { tone: 'warning', detail: 'Sem conexão: envio quando a internet voltar' });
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
        showToast('Não foi possível salvar os ajustes: o servidor recusou os dados', 'error');
        sync(); // volta aos ajustes da nuvem
      }
    },
    [showToast, sync],
  );

  // Importação de backup (modo mesclar): grava registro a registro pelo store, nunca exclui.
  // Tudo entra na fila antes do primeiro envio, então uma recarga no meio não perde nada.
  const importBackup = async ({ entries: incoming, settings: imported, added, replaced }, onProgress) => {
    const result = await store.saveMany(incoming, onProgress);
    const { unsynced, rejected } = result;
    if (incoming.length) {
      setEntries(store.entries());
      setStatus(result.status);
    }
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

  const goTo = (tab) => {
    setView(tab);
    window.scrollTo({ top: 0 });
  };

  const editDate = (day) => {
    setDate(day);
    goTo('input');
  };

  // Ajustes é uma tela própria, aberta pela engrenagem; "Voltar" leva à aba de onde veio.
  const closeSettings = () => goTo(returnView.current);
  const toggleSettings = () => {
    if (view === 'settings') return closeSettings();
    returnView.current = view;
    goTo('settings');
  };

  const pendingCount = store.pendingCount() + settingsPending;
  const shownStatus = status === 'synced' && settingsPending ? 'pending' : status;

  return (
    <SettingsContext value={settings}>
      {loaded ? (
        <div className="min-h-screen text-zinc-100">
          <header className="sticky top-0 z-30 border-b border-white/5 bg-zinc-950/90 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
            <div className="mx-auto flex h-16 max-w-md items-center justify-between gap-3 px-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-emerald-300 to-teal-500 text-zinc-950 shadow-lg shadow-emerald-500/20">
                  <Leaf size={20} strokeWidth={2.4} aria-hidden />
                </span>
                <div className="min-w-0">
                  <h1 className="truncate text-base font-extrabold leading-tight tracking-tight">Diet Tracker</h1>
                  {streak > 0 ? (
                    <p className="flex items-center gap-1 truncate text-xs font-medium text-orange-300">
                      <Flame size={13} strokeWidth={2.4} aria-hidden />
                      {streak} {streak === 1 ? 'dia seguido' : 'dias seguidos'} na dieta
                    </p>
                  ) : (
                    <p className="truncate text-xs text-zinc-500">Seus hábitos, dia a dia</p>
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
                <button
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
            className="mx-auto max-w-md px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-5"
          >
            {view === 'input' && (
              <EntryForm
                key={`${date}|${existing?.updatedAt ?? existing?.id ?? 'novo'}`}
                date={date}
                today={today}
                existing={existing}
                entriesByDate={entriesByDate}
                onDateChange={setDate}
                onSave={saveEntry}
                onUnsavedChange={trackUnsavedForm}
                saving={saving}
              />
            )}
            {view === 'history' && (
              <HistoryTab
                entries={entries}
                today={today}
                onEdit={editDate}
                onDelete={deleteEntry}
                onStart={() => editDate(today)}
              />
            )}
            {view === 'report' && (
              <Suspense
                fallback={
                  <Card className="flex items-center justify-center gap-2 py-10 text-sm text-zinc-400">
                    <Spinner /> Carregando relatório…
                  </Card>
                }
              >
                <ReportView entries={entries} today={today} userId={USER_ID} />
              </Suspense>
            )}
            {view === 'settings' && (
              <Suspense
                fallback={
                  <Card className="flex items-center justify-center gap-2 py-10 text-sm text-zinc-400">
                    <Spinner /> Carregando ajustes…
                  </Card>
                }
              >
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
            <div className="mx-auto grid h-16 max-w-md grid-cols-3">
              {TABS.map(({ id, label, Icon }) => {
                const active = view === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => goTo(id)}
                    aria-current={active ? 'page' : undefined}
                    className={cx(
                      'flex flex-col items-center justify-center gap-1 text-[0.7rem] font-semibold transition-colors',
                      active ? 'text-emerald-300' : 'text-zinc-500 hover:text-zinc-300',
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
