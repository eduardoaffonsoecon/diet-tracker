// Backup no Google Drive: os textos da tela de Ajustes, a partir do estado do motor de
// sincronização (getStatus de lib/drive-sync.js). Funções puras, em frases simples.

const photosCount = (count) => `${count} ${count === 1 ? 'foto' : 'fotos'}`;

// "agora", "há 2 min", "há 3 h", "ontem", "há 5 dias". null sem uma hora válida.
export function formatAgo(iso, now = new Date()) {
  const then = typeof iso === 'string' ? Date.parse(iso) : NaN;
  if (Number.isNaN(then)) return null;
  const minutes = Math.floor(Math.max(0, now.getTime() - then) / 60_000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'ontem' : `há ${days} dias`;
}

// Por que a sincronização parou, para cada código de erro do motor.
const ERROR_TEXTS = {
  quota: 'Seu Google Drive está cheio. Libere espaço lá e toque em Sincronizar agora.',
  newer_format: 'A cópia no Drive foi feita por uma versão mais nova do app. Atualize o app para continuar.',
  unavailable: 'Este aparelho não tem o Google Play services, necessário para falar com o Google Drive.',
  misconfigured: 'O Google não reconheceu este app. Falta terminar a configuração no Google Cloud.',
  api_disabled: 'A API do Google Drive está desligada no projeto do Google Cloud.',
  device_full: 'Este aparelho está sem espaço para baixar as fotos do Drive.',
  photo_unreadable:
    'Uma foto deste aparelho não pôde ser lida e ficou fora da cópia. O resto foi salvo. Refaça ou exclua essa foto.',
  server: 'O Google Drive não respondeu. Tento de novo depois.',
  unknown: 'Não deu para sincronizar. Toque em Sincronizar agora para tentar de novo.',
};

const progressText = (verb, progress, noun = photosCount) =>
  `${verb} ${Math.min(progress.done + 1, progress.total)} de ${noun(progress.total)}`;

// A situação do backup numa frase.
//   tone    'ok' | 'busy' | 'wait' | 'warn' | 'error' (a cor e o ícone da linha)
//   text    a frase
//   action  o que um toque na linha faz: 'reconnect' ou null
export function describeDriveStatus(status, now = new Date()) {
  if (status.busy === 'connecting') return { tone: 'busy', text: 'Conectando…', action: null };
  if (status.busy === 'disconnecting') return { tone: 'busy', text: 'Desconectando…', action: null };
  if (status.busy === 'erasing') {
    const text = status.progress
      ? progressText(
          'Apagando',
          status.progress,
          (total) => `${total} ${total === 1 ? 'arquivo' : 'arquivos'} do Drive`,
        )
      : 'Apagando a cópia do Drive…';
    return { tone: 'busy', text, action: null };
  }
  switch (status.state) {
    case 'syncing': {
      if (status.progress && status.step === 'download') {
        return { tone: 'busy', text: progressText('Baixando', status.progress), action: null };
      }
      if (status.progress && status.step === 'upload') {
        return { tone: 'busy', text: progressText('Enviando', status.progress), action: null };
      }
      return { tone: 'busy', text: 'Sincronizando…', action: null };
    }
    case 'synced': {
      const ago = formatAgo(status.lastSyncAt, now);
      return { tone: 'ok', text: ago ? `Tudo salvo no Drive · ${ago}` : 'Tudo salvo no Drive', action: null };
    }
    case 'pending':
      return { tone: 'wait', text: 'Mudanças esperando para enviar', action: null };
    case 'offline':
      return { tone: 'wait', text: 'Sem conexão: tento de novo depois', action: null };
    case 'needs_auth':
      return { tone: 'warn', text: 'Toque para reconectar', action: 'reconnect' };
    case 'error':
      return { tone: 'error', text: ERROR_TEXTS[status.error] ?? ERROR_TEXTS.unknown, action: null };
    default:
      return { tone: 'wait', text: 'Desligado neste aparelho', action: null };
  }
}

// O backup no Drive cobre o que fica só neste aparelho? Vale para o lembrete de backup
// (lib/backup-reminder.js, cloudCovered): com o backup ligado, já sincronizado alguma vez e em
// dia, não é preciso lembrar a pessoa de exportar um arquivo. "Em dia" inclui os poucos segundos
// entre uma mudança e o envio dela ('pending', 'syncing'); sem conexão, pedindo para reconectar
// ou com erro, não cobre: o que mudou aqui pode não ter chegado lá.
export const driveCovers = (status) =>
  Boolean(status?.available && status.connected && status.lastSyncAt && !status.busy) &&
  ['synced', 'pending', 'syncing'].includes(status.state);

// "a, b e c"
const list = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}` : (parts[0] ?? ''));
const mealsCount = (count) => `${count} ${count === 1 ? 'refeição' : 'refeições'}`;

// O que a cópia do Drive guarda, depois de uma sincronização: "12 fotos e o registro privado" e,
// com o diário de refeições, "12 fotos, 30 refeições e o registro privado".
// null enquanto não se sabe (antes da primeira rodada desta abertura do app).
export function describeRemote(remote) {
  if (!remote) return null;
  const parts = [];
  if (remote.photos > 0) parts.push(photosCount(remote.photos));
  if (remote.meals > 0) parts.push(mealsCount(remote.meals));
  if (remote.privateLog) parts.push('o registro privado');
  return parts.length ? list(parts) : 'nada ainda';
}

// O que "apagar a cópia" apaga, para a confirmação.
export function describeErase(remote) {
  if (!remote) return 'todas as fotos (de progresso e de refeições) e o registro privado que estiverem lá';
  const parts = [];
  if (remote.photos > 0) parts.push(`${photosCount(remote.photos)} de progresso`);
  if (remote.meals > 0) parts.push(`${photosCount(remote.meals)} de ${remote.meals === 1 ? 'refeição' : 'refeições'}`);
  if (remote.privateLog) parts.push('o registro privado');
  return parts.length ? list(parts) : 'a pasta do app, que está vazia';
}

// Por que "Conectar" não deu certo (os códigos de connect(), de lib/drive-auth.js).
const CONNECT_TEXTS = {
  cancelled: 'A tela do Google foi fechada antes do fim. Toque em Conectar para tentar de novo.',
  denied: 'Sem a permissão do Google Drive não dá para fazer o backup.',
  popup_blocked: 'O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente de novo.',
  unavailable: 'Este aparelho não tem o Google Play services, necessário para conectar ao Google Drive.',
  offline: 'Sem conexão. Tente de novo quando a internet voltar.',
  misconfigured: 'O Google não reconheceu este app. Falta terminar a configuração no Google Cloud.',
  needs_auth: 'O Google pediu uma confirmação que não apareceu. Tente de novo.',
  error: 'Não deu para conectar ao Google. Tente de novo.',
};
export const connectFailureText = (code) => CONNECT_TEXTS[code] ?? CONNECT_TEXTS.error;

// Por que "apagar a cópia e desconectar" não deu certo (o resultado de disconnect({ erase: true })).
export function eraseFailureText({ state, error } = {}) {
  if (state === 'offline') return 'Sem conexão: a cópia do Drive não foi apagada, e o backup continua ligado.';
  if (state === 'needs_auth') {
    return 'O Google pediu para confirmar o acesso de novo. A cópia do Drive não foi apagada. Toque em reconectar e tente outra vez.';
  }
  const reason = ERROR_TEXTS[error] && error !== 'unknown' ? ` ${ERROR_TEXTS[error]}` : '';
  return `Não deu para apagar a cópia do Drive, e o backup continua ligado.${reason}`;
}
