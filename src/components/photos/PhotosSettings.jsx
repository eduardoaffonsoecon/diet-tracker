import { ChevronRight, FolderArchive, FolderUp, Images, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { formatFull, todayISO, toISODate } from '../../lib/dates.js';
import { createDownloadSink, createShareSink } from '../../lib/file-sink.js';
import {
  archiveFilename,
  importPhotoArchive,
  openPhotoArchive,
  planPhotoImport,
  writePhotoArchive,
} from '../../lib/photo-archive.js';
import { photoFromBytes } from '../../lib/photo-image.js';
import { formatBytes } from '../../lib/photos.js';
import { blobSource } from '../../lib/zip.js';
import { isNativeApp } from '../../native/index.js';
import ConfirmDialog from '../ConfirmDialog.jsx';
import DrivePlace from '../DrivePlace.jsx';
import { GOLD_ICON, RowIcon, RowText, Section, pressableRow, rowClass } from '../settings-ui.jsx';
import { Card, Spinner } from '../ui.jsx';
import { photoStore, usePhotos } from './photo-store.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Para onde vai o .zip. No navegador, um download. No app Android (a WebView não baixa blobs), o
// arquivo é gravado no cache do app e entregue pela folha de compartilhamento do sistema, onde a
// pessoa escolhe o destino (Arquivos, Drive…). Os plugins só são carregados no app.
async function archiveSinkFactory() {
  if (!isNativeApp()) return createDownloadSink();
  const [{ Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  return createShareSink({ Filesystem, Share });
}

function PlanLine({ label, value, tone = 'text-zinc-100' }) {
  return (
    <li className="flex items-center justify-between gap-3 px-3.5 py-2.5">
      <span className="text-sm text-zinc-300">{label}</span>
      <span className={cx('text-sm font-bold tabular-nums', tone)}>{value}</span>
    </li>
  );
}

// Bloco "Fotos de progresso" dos Ajustes: quantas fotos há e quanto ocupam, exportar e importar
// o .zip. As fotos ficam neste aparelho; o zip é como a pessoa as guarda em outro lugar.
export default function PhotosSettings({ notify, backupStatus = null }) {
  const photos = usePhotos();
  const [exporting, setExporting] = useState(null); // { done, total }
  const [preview, setPreview] = useState(null); // { fileName, archive, plan }
  const [importing, setImporting] = useState(null); // { done, total }
  const [reading, setReading] = useState(false);
  const [error, setError] = useState(null);

  // No app, o zip da última exportação fica no cache até a próxima: apaga o que sobrou de uma
  // sessão anterior ao abrir os Ajustes.
  useEffect(() => {
    if (!isNativeApp()) return;
    archiveSinkFactory()
      .then((create) => create.clear?.())
      .catch(() => {});
  }, []);

  const busy = Boolean(exporting || importing || reading);
  const summary = !photos.ready
    ? 'Carregando…'
    : !photos.available
      ? 'Este navegador não deixa o app guardar fotos'
      : photos.count === 0
        ? 'Nenhuma foto ainda'
        : `${plural(photos.count, 'foto', 'fotos')} em ${plural(photos.days.length, 'dia', 'dias')} · ${formatBytes(photos.bytes)}`;

  const exportPhotos = async () => {
    if (busy || photos.count === 0) return;
    setError(null);
    setExporting({ done: 0, total: photos.count });
    let sink = null;
    try {
      const create = await archiveSinkFactory();
      sink = create(archiveFilename(todayISO()), 'application/zip');
      const { count, bytes } = await writePhotoArchive(photoStore, sink, {
        onProgress: (done, total) => setExporting({ done, total }),
      });
      const { shared } = await sink.close();
      if (shared) notify?.(`${plural(count, 'foto exportada', 'fotos exportadas')} (${formatBytes(bytes)})`);
    } catch {
      await sink?.abort().catch(() => {});
      setError('Não foi possível exportar as fotos. Confira o espaço livre no aparelho e tente de novo.');
    } finally {
      setExporting(null);
    }
  };

  const chooseFile = async (event) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file || busy) return;
    setError(null);
    setReading(true);
    try {
      const archive = await openPhotoArchive(blobSource(file));
      setPreview({
        fileName: file.name,
        archive,
        plan: planPhotoImport(archive, photoStore.getSnapshot(), todayISO()),
      });
    } catch (failure) {
      setError(
        failure?.name === 'ZipError' ? failure.message : 'Não foi possível ler este arquivo. Escolha um .zip de fotos.',
      );
    } finally {
      setReading(false);
    }
  };

  const confirmImport = async () => {
    const { plan } = preview;
    setImporting({ done: 0, total: plan.fresh.length });
    try {
      const { added, invalid } = await importPhotoArchive(photoStore, plan, {
        prepare: photoFromBytes,
        onProgress: (done, total) => setImporting({ done, total }),
      });
      setPreview(null);
      const parts = [plural(added, 'foto importada', 'fotos importadas')];
      if (invalid) parts.push(`${plural(invalid, 'arquivo ilegível', 'arquivos ilegíveis')}`);
      notify?.(parts.join(' · '), added > 0 || !invalid ? 'success' : 'error');
    } catch (failure) {
      setPreview(null);
      setError(
        failure?.name === 'QuotaExceededError'
          ? 'Sem espaço no aparelho para todas as fotos. As que couberam foram importadas.'
          : 'A importação parou no meio. As fotos já importadas foram mantidas; tente de novo.',
      );
    } finally {
      setImporting(null);
    }
  };

  const plan = preview?.plan;
  const exportedOn = preview?.archive.exportedAt && formatFull(toISODate(new Date(preview.archive.exportedAt)));
  const canExport = photos.available && photos.count > 0;

  return (
    <Section title="Fotos de progresso">
      <Card className="divide-y divide-white/6 overflow-hidden p-0!" data-photos-settings>
        <div className={rowClass}>
          <RowIcon Icon={Images} className={GOLD_ICON} />
          <RowText title="Fotos guardadas" hint={summary} hintId="photos-usage" />
        </div>
        {/* Situação do backup no Google Drive (vem de Ajustes; nada, com o backup desligado). */}
        {backupStatus}

        <button
          type="button"
          onClick={exportPhotos}
          aria-disabled={!canExport || busy}
          className={cx(pressableRow, (!canExport || busy) && 'opacity-60')}
        >
          <RowIcon Icon={FolderArchive} className={GOLD_ICON} />
          <RowText
            title="Exportar fotos (.zip)"
            hint={
              exporting
                ? `Preparando ${exporting.done} de ${exporting.total}…`
                : canExport
                  ? 'Todas as fotos em um arquivo, para guardar fora do app'
                  : 'Ainda não há fotos para exportar'
            }
          />
          {exporting ? (
            <Spinner size={18} className="shrink-0 text-gold-300" />
          ) : (
            <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
          )}
        </button>

        <label
          className={cx(
            pressableRow,
            'relative cursor-pointer has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-gold-300/85',
            (!photos.available || busy) && 'pointer-events-none opacity-60',
          )}
        >
          <input
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            onChange={chooseFile}
            disabled={!photos.available || busy}
            aria-describedby={error ? 'photos-error' : undefined}
            data-photos-import
            className="sr-only"
          />
          <RowIcon Icon={FolderUp} className={GOLD_ICON} />
          <RowText
            title="Importar fotos (.zip)"
            hint={reading ? 'Lendo o arquivo…' : 'Junta com as fotos atuais, sem apagar nada'}
          />
          {reading ? (
            <Spinner size={18} className="shrink-0 text-gold-300" />
          ) : (
            <ChevronRight size={18} className="shrink-0 text-zinc-600" aria-hidden />
          )}
        </label>
      </Card>

      {error && (
        <p
          id="photos-error"
          role="alert"
          className="mt-2 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-200 motion-safe:animate-fade-up"
        >
          {error}
        </p>
      )}

      <p className="mt-2 flex items-start gap-2 px-1 text-xs leading-snug text-zinc-400">
        <Smartphone size={14} strokeWidth={2.2} className="mt-px shrink-0 text-gold-300" aria-hidden />
        <DrivePlace
          off={
            <span>
              <strong className="font-semibold text-zinc-200">As fotos ficam neste aparelho.</strong> Exporte o backup
              para guardá-las em outro lugar, como o seu Google Drive. Elas não entram no backup em JSON e se perdem se
              o app for desinstalado ou os dados dele forem limpos.
            </span>
          }
          on={
            <span>
              <strong className="font-semibold text-zinc-200">
                As fotos ficam neste aparelho e no seu Google Drive.
              </strong>{' '}
              O backup no Drive guarda uma cópia sozinho, com o app aberto. Elas não entram no backup em JSON; o .zip
              continua valendo como cópia a mais.
            </span>
          }
        />
      </p>

      <ConfirmDialog
        open={Boolean(preview)}
        Icon={FolderUp}
        iconClass={GOLD_ICON}
        title="Importar fotos"
        description={
          plan &&
          [plural(plan.total, 'foto', 'fotos'), exportedOn && `exportado em ${exportedOn}`].filter(Boolean).join(' · ')
        }
        confirmLabel={plan?.fresh.length ? `Importar ${plural(plan.fresh.length, 'foto', 'fotos')}` : 'Nada a importar'}
        busyLabel={importing ? `Importando ${importing.done} de ${importing.total}…` : 'Importando…'}
        confirmDisabled={!plan?.fresh.length}
        busy={Boolean(importing)}
        onConfirm={confirmImport}
        onCancel={() => setPreview(null)}
      >
        {plan && (
          <>
            <p className="mb-3 truncate text-xs text-zinc-400">{preview.fileName}</p>
            <ul className="divide-y divide-white/6 rounded-2xl border border-white/6 bg-white/3">
              <PlanLine label="Novas, que serão adicionadas" value={plan.fresh.length} tone="text-gold-300" />
              <PlanLine label="Já estão no aparelho (ficam como estão)" value={plan.existing.length} />
              {plan.future.length > 0 && <PlanLine label="De datas futuras (ignoradas)" value={plan.future.length} />}
              {preview.archive.ignored > 0 && (
                <PlanLine label="Outros arquivos do zip (ignorados)" value={preview.archive.ignored} />
              )}
            </ul>
            <p className="mt-3 text-xs text-zinc-400">Nenhuma foto do aparelho é apagada ou substituída.</p>
          </>
        )}
      </ConfirmDialog>
    </Section>
  );
}
