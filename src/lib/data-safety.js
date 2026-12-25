// "Os dados não somem": onde cada grupo de dados está guardado, em frases simples, e as regras da
// troca de celular. Funções puras: recebem o estado que as telas já têm (a sincronização dos
// registros, o backup no Google Drive, o último backup completo) e devolvem textos e decisões.
// Nada aqui fala com a rede nem lê o aparelho.
//
// São dois grupos:
//   nuvem     registros do dia (com peso, anotação e medidas), passos, batimentos e metas. Ficam no
//             banco do app e voltam sozinhos ao entrar com a mesma conta em outro aparelho;
//   aparelho  fotos e registro privado. Só saem daqui pelo backup completo (.zip) ou pelo backup no
//             Google Drive da própria pessoa.
//
// Quem usa: o painel "Seus dados" e a folha "Trocar de celular" (components/safety), a linha
// "Backup e fotos" do menu de Ajustes e as boas-vindas de um aparelho novo.
import { lastBackupAge } from './backup-reminder.js';
import { formatMonth } from './dates.js';
import { describeDriveStatus, describeRemote, driveCovers, formatAgo } from './drive-status.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export const CLOUD_TITLE = 'Registros, passos, batimentos e metas';
export const DEVICE_TITLE = 'Fotos e registro privado';

const cloudPlace = (loginOn) => (loginOn ? 'Na nuvem, na sua conta' : 'Na nuvem, sem login');

// ---- O painel "Seus dados" ----

// A situação do que fica na nuvem.
//   loginOn       o login do app está ligado (há conta)
//   status        o estado da sincronização que o app mostra: 'syncing' | 'synced' | 'pending' |
//                 'offline' | 'denied' (o banco recusou a conta)
//   pendingCount  alterações guardadas no aparelho que ainda não foram enviadas
//   held          registros que sumiram da nuvem e continuam só aqui, à espera de uma decisão
// Devolve { tone, text, detail, action, short }:
//   tone    'good' | 'calm' | 'warn' | 'error' (a cor da linha)
//   text    onde os dados estão; detail: o complemento, em letras menores (ou null)
//   action  o botão que resolve: 'sync' (enviar agora), 'account' (abrir a página Conta) ou null
//   short   a frase do menu de Ajustes quando esta linha pede atenção
export function describeCloudData({ loginOn = false, status = 'synced', pendingCount = 0, held = 0 } = {}) {
  const text = cloudPlace(loginOn);
  if (status === 'denied') {
    return {
      tone: 'error',
      text: 'O banco recusou o acesso desta conta',
      detail: pendingCount
        ? `${plural(pendingCount, 'alteração guardada', 'alterações guardadas')} só neste aparelho`
        : 'O que mudar aqui fica só neste aparelho',
      action: 'account',
      short: 'O banco recusou o acesso desta conta',
    };
  }
  if (held > 0) {
    return {
      tone: 'warn',
      text: `${plural(held, 'registro sumiu', 'registros sumiram')} da nuvem`,
      detail: `${held === 1 ? 'Continua' : 'Continuam'} neste aparelho: decida no aviso do Registrar`,
      action: null,
      short: `${plural(held, 'registro', 'registros')} só neste aparelho`,
    };
  }
  if (pendingCount > 0) {
    const waiting = `${plural(pendingCount, 'alteração esperando', 'alterações esperando')} internet`;
    return {
      tone: 'warn',
      text,
      detail: waiting,
      action: status === 'syncing' ? null : 'sync',
      short: waiting,
    };
  }
  if (status === 'syncing') return { tone: 'calm', text, detail: 'Conferindo…', action: null, short: null };
  if (status === 'offline') {
    return { tone: 'calm', text, detail: 'Tudo enviado · sem conexão agora', action: null, short: null };
  }
  return {
    tone: loginOn ? 'good' : 'calm',
    text,
    detail: loginOn ? 'Tudo enviado' : 'Tudo enviado · a proteção com login está desligada',
    action: null,
    short: null,
  };
}

// "feito hoje", "feito ontem", "há 12 dias" (de lastBackupAge).
const backupWhen = (age) => (age.startsWith('há') ? age : `feito ${age}`);

// A situação do que fica só no aparelho.
//   ready         o índice das fotos já foi lido (antes disso não dá para saber)
//   hasData       há fotos ou registro privado neste aparelho
//   drive         o estado do backup no Google Drive (getStatus de lib/drive-sync.js), ou null
//   lastBackupAt  quando foi o último backup completo exportado aqui (ISO), ou null
//   unsaved       há fotos ou registro privado mais novos do que esse backup (ou nunca houve um)
//   now           a hora atual (Date ou milissegundos)
// Devolve { tone, text, detail, actions, kind, short }:
//   actions  os botões que resolvem, em ordem: 'backup' (fazer o backup completo agora), 'connect'
//            (conectar o Google Drive), 'reconnect' e 'retry' (sincronizar o Drive de novo)
//   kind     onde a cópia está, para o resumo do menu: 'drive' | 'file' | 'none' | 'unknown'
export function describeDeviceData({
  ready = true,
  hasData = false,
  drive = null,
  lastBackupAt = null,
  unsaved = false,
  now = new Date(),
} = {}) {
  if (!ready) return { tone: 'calm', text: 'Conferindo…', detail: null, actions: [], kind: 'unknown', short: null };
  const date = now instanceof Date ? now : new Date(now);
  if (drive?.connected) return describeOnDrive(drive, hasData, date);

  if (!hasData) {
    return {
      tone: 'calm',
      text: 'Nada para guardar ainda',
      detail: 'Sem fotos nem registro privado neste aparelho',
      actions: [],
      kind: 'none',
      short: null,
    };
  }
  const fix = ['backup', ...(drive?.available ? ['connect'] : [])];
  const age = lastBackupAge(lastBackupAt, date);
  if (!age) {
    return {
      tone: 'warn',
      text: 'Só neste aparelho: sem cópia',
      detail: 'Se o celular quebrar ou for trocado, isso se perde',
      actions: fix,
      kind: 'none',
      short: 'Fotos e registro privado sem cópia',
    };
  }
  const text = `Backup em arquivo ${backupWhen(age)}`;
  if (unsaved) {
    return {
      tone: 'warn',
      text,
      detail: 'Há coisa mais nova do que ele, só neste aparelho',
      actions: fix,
      kind: 'file',
      short: 'Backup em arquivo desatualizado',
    };
  }
  return { tone: 'good', text, detail: 'Nada mudou desde então', actions: [], kind: 'file', short: null };
}

// Com o backup no Google Drive ligado neste aparelho.
function describeOnDrive(drive, hasData, now) {
  const described = describeDriveStatus(drive, now);
  const base = { actions: [], kind: 'drive', short: null };
  if (drive.busy) return { ...base, tone: 'calm', text: 'No Google Drive', detail: described.text };
  if (drive.state === 'needs_auth') {
    return {
      ...base,
      tone: 'warn',
      text: 'Google Drive desconectado',
      detail: 'Reconecte para a cópia continuar',
      actions: ['reconnect'],
      short: 'Reconecte o Google Drive',
    };
  }
  if (drive.state === 'error') {
    return {
      ...base,
      tone: 'error',
      text: 'A cópia no Google Drive parou',
      detail: described.text,
      actions: ['retry'],
      short: 'O backup no Drive precisa de atenção',
    };
  }
  const ago = formatAgo(drive.lastSyncAt, now);
  if (!ago) {
    // Ligado, mas a primeira rodada ainda não terminou: o que há aqui pode não estar lá.
    const waiting = drive.state === 'offline';
    return {
      ...base,
      tone: waiting && hasData ? 'warn' : 'calm',
      text: waiting ? 'Google Drive: esperando conexão' : 'No Google Drive: primeira cópia em andamento',
      detail: waiting ? 'A primeira cópia ainda não foi feita' : described.text,
      actions: waiting && hasData ? ['backup'] : [],
      short: waiting && hasData ? 'Fotos e registro privado sem cópia' : null,
    };
  }
  const text = `No Google Drive, atualizado ${ago}`;
  if (drive.state === 'synced') {
    const remote = describeRemote(drive.remote);
    return { ...base, tone: 'good', text, detail: remote ? `Lá agora: ${remote}` : null };
  }
  if (drive.state === 'offline') {
    return { ...base, tone: 'calm', text, detail: 'Sem conexão: o que mudou depois vai quando ela voltar' };
  }
  // 'pending' e 'syncing': os poucos segundos entre uma mudança e o envio dela.
  return { ...base, tone: 'calm', text, detail: described.text };
}

// O resumo de uma linha para o menu de Ajustes ("Backup e fotos"): { hint, tone }.
// Se algo pede atenção, diz só isso (primeiro o que é erro); senão, onde está cada coisa.
export function summarizeSafety(cloud, device) {
  const rows = [cloud, device];
  const trouble = rows.find((row) => row.tone === 'error') ?? rows.find((row) => row.tone === 'warn');
  if (trouble) return { hint: trouble.short ?? trouble.text, tone: trouble.tone };
  if (device.kind === 'drive') return { hint: 'Na nuvem e no seu Google Drive', tone: 'calm' };
  if (device.kind === 'file') return { hint: `Na nuvem · ${device.text.toLowerCase()}`, tone: 'calm' };
  if (device.kind === 'none') return { hint: 'Tudo guardado na nuvem', tone: 'calm' };
  return { hint: 'Registros na nuvem', tone: 'calm' };
}

// ---- Trocar de celular: preparar este aparelho ----

const BACKUP_FAILED = 'Não foi possível fazer o backup. Tente de novo.';

// A nuvem recebeu tudo? Só com a sincronização terminada, sem nada na fila e sem registro retido.
export const cloudConfirmed = ({ status, pendingCount = 0, held = 0 } = {}) =>
  status === 'synced' && pendingCount === 0 && held === 0;

// As fotos e o registro privado já estão no Drive? Ligado, já sincronizado e sem nada por enviar.
export const driveUpToDate = (drive) => driveCovers(drive) && drive.state === 'synced';

// "Preparar a troca": os passos, na ordem. Tudo o que toca a rede ou o aparelho vem de fora:
//   sync()               envia o que está na fila e baixa a nuvem
//   readState()          o estado depois disso: { loginOn, status, pendingCount, held, days,
//                        hasData, drive } (days: quantos dias têm registro)
//   syncDrive()          pede uma rodada do backup no Drive agora e espera por ela (reconecta, se
//                        for preciso)
//   runBackup(progress)  faz o backup completo e o entrega (download ou folha de compartilhar):
//                        { ok: true, shared, photos, size } ou { ok: false, message }
//   onStep(id, progress) avisa a tela do passo em curso: 'cloud' | 'drive' | 'file'
// O arquivo só é pedido quando faz falta: há algo só no aparelho que o Drive não cobre, ou a nuvem
// não confirmou (o backup completo leva também os registros, então cobre o que não foi enviado).
// Devolve o que describePrep espera: { state, onDrive, file }.
export async function prepareSwitch({ sync, readState, syncDrive, runBackup, onStep = () => {} }) {
  onStep('cloud');
  try {
    await sync();
  } catch {
    // O estado lido a seguir diz o que ficou por enviar.
  }
  let state = await readState();
  // Drive ligado mas com algo por enviar (ou parado): uma rodada agora pode resolver sem arquivo.
  if (state.drive?.connected && !driveUpToDate(state.drive) && syncDrive) {
    onStep('drive');
    try {
      await syncDrive();
    } catch {
      // O estado lido a seguir diz se o Drive ficou em dia.
    }
    state = await readState();
  }
  const onDrive = driveUpToDate(state.drive);
  let file = null;
  if (!cloudConfirmed(state) || (state.hasData && !onDrive)) {
    onStep('file');
    try {
      file = await runBackup((done, total) => onStep('file', { done, total }));
    } catch {
      file = { ok: false, message: BACKUP_FAILED };
    }
  }
  return { state, onDrive, file };
}

function cloudProblem({ status, pendingCount = 0, held = 0 }) {
  if (status === 'denied') return 'O banco recusou o acesso desta conta. Veja em Ajustes, na página Conta.';
  if (held > 0) {
    return `${plural(held, 'registro está', 'registros estão')} só neste celular, fora da nuvem. No Registrar, toque em Enviar de novo.`;
  }
  if (pendingCount > 0) {
    return `Sem conexão: ${plural(pendingCount, 'alteração ainda está', 'alterações ainda estão')} só neste celular.`;
  }
  if (status === 'syncing') return 'A conferência com a nuvem não terminou.';
  return 'Sem conexão: não deu para conferir a nuvem agora.';
}

// O resultado de "Preparar a troca", em visto por item:
//   { ready, verdict, items: [{ id: 'cloud' | 'device', ok, title, detail }] }
// `ready`: dá para trocar de celular sem perder nada (a nuvem confirmou ou o arquivo leva tudo, e
// o que fica só no aparelho tem para onde ir).
export function describePrep({ state, onDrive, file }) {
  const saved = Boolean(file?.ok && file.shared);
  const confirmed = cloudConfirmed(state);
  const days = state.days ?? 0;
  const needsFile = state.hasData && !onDrive;
  // Sem confirmação da nuvem, o arquivo é o que leva os registros: a linha diz o que foi feito dele.
  const fileNote = saved
    ? ' O backup que você guardou leva tudo.'
    : !file || needsFile
      ? ''
      : file.ok
        ? ' O arquivo do backup, que levaria tudo, não foi guardado.'
        : ` ${file.message ?? BACKUP_FAILED}`;
  const cloud = {
    id: 'cloud',
    ok: confirmed,
    title: CLOUD_TITLE,
    detail: confirmed
      ? `${cloudPlace(state.loginOn)}: ${days ? plural(days, 'dia registrado', 'dias registrados') : 'nenhum registro ainda'}`
      : `${cloudProblem(state)}${fileNote}`,
  };

  let device;
  if (!needsFile) {
    const remote = onDrive ? describeRemote(state.drive.remote) : null;
    device = {
      ok: true,
      detail: onDrive
        ? `No seu Google Drive${remote ? `: ${remote}` : ''}. Não precisa de arquivo`
        : 'Nada só neste celular para levar',
    };
  } else if (saved) {
    device = {
      ok: true,
      detail: `No backup completo que você guardou agora: ${plural(file.photos ?? 0, 'foto', 'fotos')}${file.size ? ` (${file.size})` : ''}`,
    };
  } else if (file?.ok) {
    device = { ok: false, detail: 'O arquivo do backup não foi guardado. Toque de novo e escolha onde salvar.' };
  } else {
    device = { ok: false, detail: file?.message ?? BACKUP_FAILED };
  }

  const ready = device.ok && (confirmed || saved);
  const verdict = !ready
    ? 'Ainda falta: veja acima e toque de novo.'
    : saved
      ? 'Pronto. Leve o arquivo do backup para o celular novo.'
      : 'Pronto. Pode trocar de celular.';
  return { ready, verdict, items: [cloud, { id: 'device', title: DEVICE_TITLE, ...device }] };
}

// O texto do passo em curso, para a tela.
export function prepStepText(step, progress) {
  if (step === 'cloud') return 'Enviando o que falta e conferindo a nuvem…';
  if (step === 'drive') return 'Atualizando a cópia no Google Drive…';
  if (step === 'file') {
    return progress?.total
      ? `Preparando o backup: ${progress.done} de ${progress.total}…`
      : 'Preparando o backup completo…';
  }
  return '';
}

// ---- Trocar de celular: no aparelho novo ----

// Os três passos do celular novo: [{ title, hint }].
//   loginOn         com o login ligado, entra-se com a mesma conta (`email`)
//   driveConnected  as fotos estão no Google Drive: no celular novo, basta conectar
//   nothingToBring  este celular não tem fotos nem registro privado: o terceiro passo sobra
export function newPhoneSteps({ loginOn = false, email = null, driveConnected = false, nothingToBring = false } = {}) {
  return [
    { title: 'Instale o Áureo', hint: 'O mesmo app deste celular' },
    loginOn
      ? { title: 'Entre com a mesma conta', hint: email || 'O mesmo e-mail e a mesma senha' }
      : { title: 'Abra o app', hint: 'Os registros aparecem sozinhos' },
    {
      title: 'Traga as fotos',
      hint: driveConnected
        ? 'Ajustes, Backup e fotos, Conectar ao Google Drive'
        : nothingToBring
          ? 'Hoje não há nenhuma neste celular: pode pular'
          : 'Ajustes, Backup e fotos, Importar backup: escolha o arquivo .zip',
    },
  ];
}

export const NEW_PHONE_TITLE = 'Áureo no celular novo';

// Os mesmos passos em texto, para a pessoa mandar para si mesma. Só as instruções e o e-mail da
// conta: nada do que o app guarda entra aqui.
export function newPhoneText(options) {
  const steps = newPhoneSteps(options);
  return [
    NEW_PHONE_TITLE,
    ...steps.map((step, index) => `${index + 1}. ${step.title}: ${step.hint}.`),
    'Os registros, os passos, os batimentos e as metas voltam sozinhos.',
  ].join('\n');
}

// ---- Boas-vindas no aparelho novo ----

// Marca, só deste aparelho, de que as boas-vindas já foram decididas (mostradas ou dispensadas por
// não haver o que mostrar).
export const WELCOME_KEY = 'diet-welcome-back';

// As boas-vindas aparecem agora? Uma vez por aparelho, quando a pessoa entra num aparelho sem
// dados locais e a nuvem traz registros.
//   loginOn   sem login não há conta para entrar: nunca aparecem
//   firstRun  este aparelho nunca tinha carregado os registros (nem tem cópia deles)
//   seen      a marca WELCOME_KEY já está gravada
//   loaded    a primeira carga terminou; status: o estado da sincronização dos registros
//   days      quantos dias têm registro
// Devolve 'show', 'wait' (a nuvem ainda não confirmou o que tem), 'skip' (conta nova e vazia: grava
// a marca e não mostra) ou 'never'.
export function welcomeDecision({ loginOn, firstRun, seen, loaded, status, days = 0 } = {}) {
  if (!loginOn || !firstRun || seen) return 'never';
  // Só a resposta da nuvem decide: sem ela, um aparelho novo sem conexão passaria por conta vazia.
  if (!loaded || status !== 'synced') return 'wait';
  return days > 0 ? 'show' : 'skip';
}

// "44 dias registrados, desde novembro de 2026."
export function welcomeSummary(entries = []) {
  const dates = entries.map((entry) => entry?.date).filter((date) => typeof date === 'string');
  if (dates.length === 0) return null;
  const days = new Set(dates).size;
  const first = dates.reduce((a, b) => (a < b ? a : b));
  return `${plural(days, 'dia registrado', 'dias registrados')}, desde ${formatMonth(first).toLowerCase()}.`;
}

// O que as boas-vindas oferecem para trazer o que não vem com a conta: [] quando este aparelho já
// tem fotos ou registro privado (ou ainda não se sabe), 'import' (o arquivo de backup) e, com o
// backup no Drive configurado no app, 'drive'. Com o Drive já ligado aqui, ele traz sozinho.
export function welcomeActions({ deviceReady, hasDeviceData, driveConfigured, driveConnected } = {}) {
  if (!deviceReady || hasDeviceData || driveConnected) return [];
  return driveConfigured ? ['drive', 'import'] : ['import'];
}

// ---- Fotos que não vieram junto ----

// O backup automático do Android devolve os registros em cache, os ajustes e o registro privado,
// mas não as fotos (README, "Backup automático do Android"). No celular novo, o app abriria sem
// elas e sem dizer nada. Para notar, o aparelho lembra quantas fotos guardava.
export const PHOTO_MARK_KEY = 'diet-photos-here';

export function parsePhotoMark(raw) {
  const count = Number(raw);
  return Number.isInteger(count) && count > 0 ? count : 0;
}

// O que fazer com a lembrança ao ler o acervo de fotos:
//   'wait'     o índice ainda não foi lido, ou o aparelho não guarda fotos: não mexe
//   'missing'  havia fotos e não há nenhuma desde a abertura: avisa uma vez, com o jeito de trazer
//   'drive'    idem, mas o Drive está ligado e deve trazê-las: espera, sem apagar a lembrança
//   'track'    tudo no lugar: a lembrança acompanha a quantidade
//
//   marked          a quantidade lembrada na abertura do app (parsePhotoMark)
//   hadPhotos       o acervo já teve foto desde a abertura (se zerou depois, foi a pessoa que apagou)
//   driveConnected  o backup no Drive estava ligado na abertura
//   told            a pessoa já viu o aviso nesta abertura
export function photoMarkCheck({ ready, available, count = 0, marked = 0, hadPhotos, driveConnected, told } = {}) {
  if (!ready || !available) return 'wait';
  if (count > 0 || marked === 0 || hadPhotos) return 'track';
  if (driveConnected) return 'drive';
  return told ? 'track' : 'missing';
}

export const missingPhotosSummary = (marked) =>
  `O app guardava ${plural(marked, 'foto', 'fotos')} e agora não tem nenhuma.`;
