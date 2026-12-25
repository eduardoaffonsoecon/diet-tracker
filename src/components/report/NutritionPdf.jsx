import { CircleAlert, Download, FileText, Maximize2, Minimize2, Share2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { PDF_RANGES, buildNutritionReport, defaultPdfRange, nutritionFileName } from '../../lib/nutrition-report.js';
import { loadPdfFonts } from '../../lib/pdf/font-files.js';
import { PDF_TITLE, buildNutritionPages } from '../../lib/pdf/nutrition-pages.js';
import { writePdf } from '../../lib/pdf/writer.js';
import { sharePlatform } from '../../lib/share-platform.js';
import { shareFile } from '../../lib/share.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import { useSettings } from '../settings-context.js';
import { useHeart, useSteps } from '../steps-context.js';
import { BUTTON } from '../theme.js';
import { Segmented, Spinner, Switch } from '../ui.jsx';
import PdfPage from './PdfPage.jsx';

const RANGE_LABELS = PDF_RANGES.map((value) => ({ value, label: value === 'all' ? 'Tudo' : `${value}d` }));
const PDF_TYPE = 'application/pdf';

// O período escolhido no relatório, quando o PDF tem um igual; senão, o seguinte (7 dias → 14).
const startRange = (range, entries, today) =>
  range === undefined ? defaultPdfRange(entries, today) : (PDF_RANGES.find((r) => r === 'all' || r >= range) ?? 'all');

// As páginas, uma ao lado da outra; ampliada, a página da vez rola para os lados.
function Pages({ pages }) {
  const list = useRef(null);
  const [current, setCurrent] = useState(0);
  const [zoom, setZoom] = useState(false);
  const index = Math.min(current, pages.length - 1);

  const onScroll = () => {
    const { scrollLeft, scrollWidth } = list.current;
    setCurrent(Math.min(pages.length - 1, Math.round(scrollLeft / (scrollWidth / pages.length))));
  };
  // De volta da ampliação, a lista abre na mesma página.
  useEffect(() => {
    if (!zoom && list.current) list.current.scrollLeft = (list.current.scrollWidth / pages.length) * index;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  return (
    <div>
      {zoom ? (
        <div
          tabIndex={0}
          role="region"
          aria-label={`Página ${index + 1} ampliada`}
          data-pdf-zoom
          className="thin-scrollbar h-[min(56dvh,30rem)] overflow-auto overscroll-contain rounded-2xl border border-white/10 bg-white outline-hidden focus-visible:ring-2 focus-visible:ring-gold-300/85"
        >
          <PdfPage
            page={pages[index]}
            label={`Página ${index + 1} de ${pages.length}`}
            className="block w-[52rem] max-w-none"
          />
        </div>
      ) : (
        <ul
          ref={list}
          onScroll={onScroll}
          tabIndex={0}
          aria-label="Páginas do PDF"
          className="-mx-5 -mb-3 flex snap-x [scrollbar-width:none] snap-mandatory overflow-x-auto overscroll-x-contain pb-5 outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold-300/85"
        >
          {pages.map((page, i) => (
            <li key={i} className="flex w-full shrink-0 snap-center justify-center px-5">
              <button
                type="button"
                tabIndex={-1}
                aria-label={`Ampliar a página ${i + 1}`}
                onClick={() => {
                  setCurrent(i);
                  setZoom(true);
                }}
                className="w-full max-w-[min(100%,34dvh)] overflow-hidden rounded-xl shadow-xl shadow-black/50 ring-1 ring-white/15"
              >
                <PdfPage page={page} label={`Página ${i + 1} de ${pages.length}`} className="block w-full" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="text-xs tabular-nums text-zinc-400" data-pdf-position>
          Página {index + 1} de {pages.length}
        </p>
        <button
          type="button"
          onClick={() => setZoom(!zoom)}
          className="-mr-2 flex h-11 items-center gap-1.5 rounded-xl px-2 text-xs font-bold text-zinc-200 hover:bg-white/5"
        >
          {zoom ? <Minimize2 size={15} aria-hidden /> : <Maximize2 size={15} aria-hidden />}
          {zoom ? 'Ver a página inteira' : 'Ampliar'}
        </button>
      </div>
    </div>
  );
}

// PDF para o(a) nutricionista: escolher o período, conferir as páginas e compartilhar (ou baixar, sem
// Web Share). O arquivo é montado neste aparelho (lib/pdf) e só sai daqui pelo compartilhamento.
// `range`: o período de quem abriu; sem ele, o menor com registros suficientes.
export default function NutritionPdf({ entries, range: initialRange, today, onClose, notify = () => {} }) {
  const { steps } = useSteps();
  const heart = useHeart();
  const settings = useSettings();
  const [range, setRange] = useState(() => startRange(initialRange, entries, today));
  const [includeNotes, setIncludeNotes] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const toast = useRef(null);

  const report = useMemo(
    () => buildNutritionReport({ entries, steps, heart, settings, range, includeNotes, today }),
    [entries, steps, heart, settings, range, includeNotes, today],
  );
  const pages = useMemo(() => (report.stats.recorded > 0 ? buildNutritionPages(report) : null), [report]);
  const canShare = useMemo(() => {
    if (sharePlatform.isNative()) return true;
    try {
      return sharePlatform.canShareFiles([sharePlatform.toFile(new Blob([], { type: PDF_TYPE }), 'relatorio.pdf')]);
    } catch {
      return false;
    }
  }, []);

  // As fontes vêm logo ao abrir: o toque em compartilhar não espera por elas. O erro só importa lá.
  useEffect(() => void loadPdfFonts().catch(() => {}), []);
  // O aviso sai depois que a folha fecha: com ela aberta, o resto da tela está inerte.
  useEffect(() => () => toast.current && notify(...toast.current), [notify]);

  const send = async () => {
    if (busy || !pages) return;
    setBusy(true);
    setError(null);
    try {
      const bytes = await writePdf({
        pages,
        fonts: await loadPdfFonts(),
        title: `${PDF_TITLE} · ${report.period.label}`,
      });
      const outcome = await shareFile(
        {
          blob: new Blob([bytes], { type: PDF_TYPE }),
          filename: nutritionFileName(report),
          title: PDF_TITLE,
          dialogTitle: 'Compartilhar PDF',
        },
        sharePlatform,
      );
      if (outcome === 'cancelled') return;
      toast.current =
        outcome === 'shared'
          ? ['PDF compartilhado']
          : ['PDF baixado', 'success', { detail: 'Está na pasta de downloads, pronto para enviar.' }];
      onClose();
    } catch {
      setError('Não foi possível gerar o PDF. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open
      title="PDF para nutricionista"
      description={`${report.period.label} · ${report.stats.recorded} de ${report.period.days} dias com registro`}
      Icon={FileText}
      cancelLabel="Fechar"
      onCancel={onClose}
    >
      <div className="space-y-4" data-nutrition-pdf>
        <Segmented label="Período do PDF" options={RANGE_LABELS} value={range} onChange={setRange} />
        {pages ? (
          <Pages key={`${range}|${includeNotes}`} pages={pages} />
        ) : (
          <p className="rounded-2xl bg-white/4 px-4 py-8 text-center text-sm text-zinc-300">
            Sem registros neste período. Escolha um maior.
          </p>
        )}
        <div className="flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-100">Incluir anotações</span>
            <span id="pdf-notes-hint" className="block text-xs leading-snug text-zinc-400">
              O que você escreveu em cada dia e os temas que se repetem
            </span>
          </span>
          <Switch
            checked={includeNotes}
            onChange={setIncludeNotes}
            label="Incluir anotações"
            describedBy="pdf-notes-hint"
          />
        </div>
        <button
          type="button"
          data-autofocus
          onClick={send}
          aria-disabled={!pages || busy || undefined}
          className={cx(
            'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl px-3 font-bold transition active:scale-[0.98] motion-reduce:transition-none aria-disabled:opacity-60',
            BUTTON.primary,
          )}
        >
          {busy ? (
            <Spinner size={18} />
          ) : canShare ? (
            <Share2 size={18} strokeWidth={2.4} aria-hidden />
          ) : (
            <Download size={18} strokeWidth={2.4} aria-hidden />
          )}
          {canShare ? 'Compartilhar PDF' : 'Baixar PDF'}
        </button>
        {error && (
          <p role="alert" className="flex items-center gap-2 text-sm font-medium text-rose-300">
            <CircleAlert size={16} className="shrink-0" aria-hidden />
            {error}
          </p>
        )}
        <p className="text-xs leading-relaxed text-zinc-400">
          Ficam de fora as fotos, o estudo, os hábitos e tudo o que está só neste aparelho.
        </p>
      </div>
    </ConfirmDialog>
  );
}
