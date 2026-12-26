import { Download, RefreshCw, TriangleAlert } from 'lucide-react';
import { Component, useState } from 'react';
import { createBackup } from '../lib/backup.js';
import { readCachedHeart } from '../lib/heart.js';
import { SETTINGS_KEY } from '../lib/settings.js';
import { readCachedSleep } from '../lib/sleep.js';
import { readCachedSteps } from '../lib/steps.js';
import { readCachedEntries } from '../lib/storage.js';
import { exportBackupJSON } from './data-export.js';

// Backup (mesmo formato de Ajustes → Exportar backup) com o que está guardado neste aparelho.
// No navegador, um download; no app Android, a folha de compartilhamento. Devolve { shared }.
function exportLocalData() {
  let settings = null;
  try {
    settings = JSON.parse(localStorage.getItem(SETTINGS_KEY));
  } catch {
    // Sem ajustes legíveis: o backup sai com os padrões.
  }
  return exportBackupJSON(
    createBackup(
      readCachedEntries(),
      settings,
      new Date(),
      readCachedSteps(),
      undefined,
      readCachedHeart(),
      readCachedSleep(),
    ),
  );
}

function ErrorScreen({ error }) {
  const [exported, setExported] = useState(null); // 'ok' | 'failed'

  const exportData = async () => {
    setExported(null);
    try {
      // A pessoa pode fechar a folha de compartilhamento sem escolher: aí não há o que avisar.
      const { shared } = await exportLocalData();
      if (shared) setExported('ok');
    } catch {
      setExported('failed');
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 py-10 text-center text-zinc-100">
      <span className="grid h-16 w-16 place-items-center rounded-3xl bg-rose-400/15 text-rose-300 shadow-2xl shadow-rose-500/10">
        <TriangleAlert size={30} strokeWidth={2.2} aria-hidden />
      </span>
      <h1 className="mt-5 text-2xl font-extrabold tracking-tight text-zinc-50">Algo deu errado</h1>
      <p className="mt-2 max-w-xs text-sm text-zinc-400">
        O app encontrou um erro inesperado e não conseguiu mostrar esta tela. Seus registros continuam guardados no
        aparelho.
      </p>

      <div className="mt-7 flex w-full max-w-xs flex-col gap-2">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="btn-primary flex h-14 items-center justify-center gap-2 rounded-2xl text-base font-bold transition active:scale-[0.98]"
        >
          <RefreshCw size={18} strokeWidth={2.4} aria-hidden /> Recarregar
        </button>
        <button
          type="button"
          onClick={exportData}
          className="btn-secondary flex h-12 items-center justify-center gap-2 rounded-2xl font-semibold transition-colors"
        >
          <Download size={18} strokeWidth={2.2} aria-hidden /> Exportar dados do aparelho
        </button>
        <p aria-live="polite" className="min-h-5 text-xs text-zinc-400">
          {exported === 'ok' && 'Backup salvo. Ele pode ser importado em Ajustes.'}
          {exported === 'failed' && 'Não foi possível exportar os dados deste aparelho.'}
        </p>
      </div>

      {error?.message && (
        <details className="mt-4 w-full max-w-xs text-left text-xs text-zinc-400">
          <summary className="cursor-pointer text-center">Detalhes técnicos</summary>
          <p className="mt-2 break-words rounded-xl bg-white/4 px-3 py-2 font-mono">{String(error.message)}</p>
        </details>
      )}
    </main>
  );
}

// Um erro inesperado ao desenhar a tela não deixa mais o app em branco: mostra esta tela,
// com "Recarregar" e a opção de exportar os dados guardados no aparelho.
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Erro na interface', error, info?.componentStack);
  }

  render() {
    return this.state.error ? <ErrorScreen error={this.state.error} /> : this.props.children;
  }
}
