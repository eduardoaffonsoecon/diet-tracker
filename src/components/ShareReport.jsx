import { CircleAlert, Copy, Download, MessageSquareText, Printer, Share2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { cx } from '../lib/cx.js';
import {
  buildPrintRows,
  buildReportSummary,
  formatSummaryText,
  summaryAltText,
  summaryFileName,
} from '../lib/report-summary.js';
import { renderShareCard } from '../lib/share-card.js';
import { sharePlatform } from '../lib/share-platform.js';
import { shareImage, shareText } from '../lib/share.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { useSettings } from './settings-context.js';
import { useHeart, useSteps } from './steps-context.js';
import { BUTTON } from './theme.js';
import { Spinner } from './ui.jsx';

const PrintReport = lazy(() => import('./PrintReport.jsx'));

// Prévia da imagem: o PNG gerado no canvas, com a descrição dos números para leitores de tela.
function CardPreview({ image, alt, error }) {
  return (
    <figure className="mx-auto w-full max-w-60">
      <div className="relative aspect-[4/5] overflow-hidden rounded-[1.4rem] bg-ink shadow-2xl shadow-black/70 ring-1 ring-gold-400/25">
        {image ? (
          <img
            src={image.url}
            alt={alt}
            width={1080}
            height={1350}
            className="h-full w-full object-cover motion-safe:animate-fade-up"
          />
        ) : (
          <div className="grid h-full place-items-center bg-surface-raised motion-safe:animate-pulse">
            {error ? (
              <CircleAlert size={28} className="text-rose-300" aria-hidden />
            ) : (
              <Spinner size={26} className="text-gold-300" />
            )}
            <span className="sr-only">{error ? 'Não foi possível gerar a imagem' : 'Gerando a imagem do resumo…'}</span>
          </div>
        )}
      </div>
      <figcaption className="mt-2 text-center text-xs text-zinc-400">Imagem 1080 × 1350, em PNG</figcaption>
    </figure>
  );
}

const ACTION_BUTTON =
  'flex min-h-12 items-center justify-center gap-2 rounded-2xl px-3 transition active:scale-[0.98] motion-reduce:transition-none disabled:opacity-60';

// Botão "Compartilhar" do relatório e a folha com a imagem, o texto e a versão para imprimir.
// O resumo usa o mesmo período escolhido no relatório (range).
export default function ShareReport({ entries, range, today, notify = () => {} }) {
  const { steps } = useSteps();
  const heart = useHeart();
  const settings = useSettings();
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [image, setImage] = useState(null); // { blob, url, key }: o último PNG gerado
  const [renderError, setRenderError] = useState(null);
  const [busy, setBusy] = useState(null); // 'image' | 'text'
  const [actionError, setActionError] = useState(null);
  const pendingToast = useRef(null);
  const native = sharePlatform.isNative();

  // O resumo só é montado com a folha (ou a versão para imprimir) aberta.
  const active = open || printing;
  const summary = useMemo(
    () => (active ? buildReportSummary({ entries, steps, heart, settings, range, today }) : null),
    [active, entries, steps, heart, settings, range, today],
  );
  const imageKey = summary && JSON.stringify(summary);
  const ready = image && image.key === imageKey ? image : null;

  // Compartilhamento com arquivos (celulares e o app Android) ou, sem ele, download do PNG.
  const canShareImage = useMemo(() => {
    if (native) return true;
    try {
      return sharePlatform.canShareFiles([sharePlatform.toFile(new Blob([], { type: 'image/png' }), 'resumo.png')]);
    } catch {
      return false;
    }
  }, [native]);

  // Gera o PNG ao abrir a folha, a menos que o último ainda valha (mesmos números).
  useEffect(() => {
    if (!open || !summary || ready) return undefined;
    let current = true;
    renderShareCard(summary)
      .then((blob) => {
        if (!current) return;
        setRenderError(null);
        setImage({ blob, url: URL.createObjectURL(blob), key: JSON.stringify(summary) });
      })
      .catch((error) => current && setRenderError(error));
    return () => {
      current = false;
    };
  }, [open, summary, ready]);

  // Libera o PNG anterior quando há um novo (e ao sair do relatório).
  useEffect(() => () => image && URL.revokeObjectURL(image.url), [image]);

  // O aviso só aparece depois que a folha fecha: com ela aberta, o resto da tela fica inerte e o
  // leitor de tela não anunciaria o aviso.
  useEffect(() => {
    if (open || !pendingToast.current) return;
    const [text, tone, options] = pendingToast.current;
    pendingToast.current = null;
    notify(text, tone, options);
  }, [open, notify]);

  const close = () => {
    setOpen(false);
    setActionError(null);
  };
  const finish = (...toast) => {
    pendingToast.current = toast;
    close();
  };

  const sendImage = async () => {
    if (!ready || busy) return;
    setBusy('image');
    setActionError(null);
    try {
      const filename = summaryFileName(summary);
      const outcome = await shareImage({ blob: ready.blob, filename }, sharePlatform);
      if (outcome === 'shared') finish('Resumo compartilhado');
      else if (outcome === 'downloaded') {
        finish('Imagem do resumo baixada', 'success', { detail: 'Anexe a imagem na conversa com o(a) nutricionista.' });
      }
    } catch {
      setActionError('Não foi possível compartilhar a imagem. Tente de novo.');
    } finally {
      setBusy(null);
    }
  };

  const sendText = async () => {
    if (busy) return;
    setBusy('text');
    setActionError(null);
    try {
      const outcome = await shareText({ text: formatSummaryText(summary) }, sharePlatform);
      if (outcome === 'copied') finish('Resumo copiado', 'success', { detail: 'É só colar na conversa do WhatsApp.' });
      else if (outcome === 'shared') finish('Resumo compartilhado');
    } catch {
      setActionError(
        native ? 'Não foi possível compartilhar o texto. Tente de novo.' : 'Não foi possível copiar o texto.',
      );
    } finally {
      setBusy(null);
    }
  };

  const openPrint = () => {
    close();
    setPrinting(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setRenderError(null);
          setOpen(true);
        }}
        aria-haspopup="dialog"
        className={cx(
          'flex h-11 shrink-0 items-center gap-2 rounded-2xl px-4 text-sm font-bold transition active:scale-[0.98] motion-reduce:transition-none',
          BUTTON.secondary,
        )}
      >
        <Share2 size={17} strokeWidth={2.4} className="text-gold-300" aria-hidden /> Compartilhar
      </button>

      <ConfirmDialog
        open={open}
        title="Compartilhar resumo"
        description={summary && `${summary.period.label} · pronto para mandar no WhatsApp`}
        Icon={Share2}
        cancelLabel="Fechar"
        onCancel={close}
      >
        {summary && <CardPreview image={ready} alt={summaryAltText(summary)} error={renderError} />}

        <div className="mt-4 space-y-2">
          <button
            type="button"
            data-autofocus
            onClick={sendImage}
            aria-disabled={!ready || undefined}
            className={cx(ACTION_BUTTON, 'w-full font-bold aria-disabled:opacity-70', BUTTON.primary)}
          >
            {busy === 'image' || (!ready && !renderError) ? (
              <Spinner size={18} />
            ) : canShareImage ? (
              <Share2 size={18} strokeWidth={2.4} aria-hidden />
            ) : (
              <Download size={18} strokeWidth={2.4} aria-hidden />
            )}
            {canShareImage ? 'Compartilhar imagem' : 'Baixar imagem'}
          </button>
          <div className={cx('grid gap-2', !native && 'min-[22.5rem]:grid-cols-2')}>
            <button
              type="button"
              onClick={sendText}
              className={cx(ACTION_BUTTON, 'text-sm font-semibold', BUTTON.secondary)}
            >
              {busy === 'text' ? (
                <Spinner size={18} />
              ) : native ? (
                <MessageSquareText size={18} aria-hidden />
              ) : (
                <Copy size={18} aria-hidden />
              )}
              {native ? 'Compartilhar texto' : 'Copiar texto'}
            </button>
            {/* O WebView do Android não imprime: a versão para PDF fica só no navegador. */}
            {!native && (
              <button
                type="button"
                onClick={openPrint}
                className={cx(ACTION_BUTTON, 'text-sm font-semibold', BUTTON.secondary)}
              >
                <Printer size={18} aria-hidden /> PDF / imprimir
              </button>
            )}
          </div>
          {actionError && (
            <p role="alert" className="flex items-center gap-2 pt-1 text-sm font-medium text-rose-300">
              <CircleAlert size={16} className="shrink-0" aria-hidden />
              {actionError}
            </p>
          )}
          {renderError && !actionError && (
            <p role="alert" className="flex items-center gap-2 pt-1 text-sm font-medium text-rose-300">
              <CircleAlert size={16} className="shrink-0" aria-hidden />
              Não foi possível gerar a imagem. O texto e a versão para imprimir continuam disponíveis.
            </p>
          )}
        </div>
      </ConfirmDialog>

      {printing && summary && (
        <Suspense fallback={null}>
          <PrintReport
            summary={summary}
            rows={buildPrintRows(entries, steps, summary.period)}
            onClose={() => setPrinting(false)}
          />
        </Suspense>
      )}
    </>
  );
}
