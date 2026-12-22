// As exportações pequenas, em texto: o backup em JSON e o CSV. Saem pelo mesmo destino dos
// arquivos .zip (export-sink.js): download no navegador; no app Android, onde a WebView não baixa
// blobs, o arquivo vai para o cache do app e para a folha de compartilhamento do sistema.
//
// Cada função devolve { shared }: false quando a pessoa fechou a folha de compartilhamento sem
// escolher um destino (no navegador, sempre true).
import { BACKUP_MIME, backupFileText, backupFilename } from '../lib/backup.js';
import { CSV_MIME, csvFileText } from '../lib/csv.js';
import { todayISO } from '../lib/dates.js';
import { isSinkBusy, saveTextFile } from '../lib/file-sink.js';
import { exportSinkFactory } from './export-sink.js';

async function exportText({ title, ...file }) {
  const create = await exportSinkFactory({ title });
  return saveTextFile(create, file);
}

// `backup`: o objeto de createBackup (lib/backup.js).
export const exportBackupJSON = (backup) =>
  exportText({
    filename: backupFilename(todayISO()),
    type: BACKUP_MIME,
    text: backupFileText(backup),
    title: 'Backup do Diet Tracker',
  });

// `csv`: o texto de entriesToCSV (lib/csv.js).
export const exportCSV = (filename, csv) =>
  exportText({ filename, type: CSV_MIME, text: csvFileText(csv), title: 'Histórico do Diet Tracker' });

// O aviso para a pessoa quando a exportação falha.
export const exportFailure = (error) =>
  isSinkBusy(error) ? error.message : 'Não foi possível exportar o arquivo. Tente de novo.';
