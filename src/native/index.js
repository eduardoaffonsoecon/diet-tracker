/**
 * Ponte entre a interface web e o app Android (Capacitor + plugin nativo DietNative, em
 * android/app/src/main/java/com/diettracker/app/DietNativePlugin.kt).
 *
 * Contrato (a interface importa exatamente estes nomes):
 *
 *   isNativeApp(): boolean
 *     true só dentro do app Android.
 *   setSystemBars('dark' | 'light')
 *     Ícones das barras do sistema de acordo com o tema do app.
 *   performHaptic(kind): boolean
 *     Retorno tátil do Android (View.performHapticFeedback): não pede permissão e segue o ajuste de vibração
 *     do sistema, então pode não vibrar. kind: 'tap' (toque leve), 'toggleOn' e 'toggleOff' (interruptor ou
 *     botão de escolha), 'confirm' (deu certo) ou 'reject' (não deu); outro valor vale como 'tap'. Não espera
 *     a resposta. Devolve true quando o pedido foi feito ao app. Quem decide se pede é lib/haptics.js.
 *
 *   getHealthStatus(): Promise<'unavailable' | 'not_installed' | 'needs_update' | 'needs_permission' | 'granted'>
 *     Situação do Health Connect: sem suporte no aparelho, não instalado, desatualizado (Android 13 ou anterior),
 *     sem permissão de ler passos, ou pronto para ler.
 *   requestHealthPermission(): Promise<mesmo status>
 *     Pede a leitura de passos (e a leitura em segundo plano, quando o aparelho tem esse recurso) e devolve o
 *     status depois do pedido. Se o Health Connect não estiver pronto, só devolve o status: use openHealthSettings.
 *     Depois de duas recusas o Android não mostra mais o pedido; o status continua 'needs_permission'.
 *   openHealthSettings(app = 'aureo' | 'samsung'): Promise<void>
 *     Abre a Play Store para instalar/atualizar o Health Connect, ou as permissões do app dentro dele (com
 *     'samsung', as do Samsung Health: é ele quem grava o que o relógio mediu).
 *     Rejeita se nenhuma dessas telas puder ser aberta.
 *   getHealthLink(): Promise<{ samsungHealth: boolean, types: { [tipo]: { granted, at, samsung, failed } } } | null>
 *     Até onde os dados do relógio chegaram, para os tipos de getHealthPermissions: samsungHealth diz se o
 *     Samsung Health está no celular; granted, se o app pode ler o tipo; at, a hora (milissegundos) do último
 *     dado dos últimos 30 dias no Health Connect (null: nenhum); samsung, se foi o Samsung Health que o gravou;
 *     failed, se a leitura deu erro. Só horas, nenhum valor. null fora do app ou se não der para conferir.
 *   openSamsungHealth(): Promise<void>
 *     Abre o Samsung Health (é a tela inicial dele que faz o relógio mandar o que guardou) ou, sem ele, a página
 *     dele na loja. Rejeita se nada puder ser aberto.
 *   readDailySteps(startISO, endISO): Promise<Record<'AAAA-MM-DD', number>>
 *     Total de passos por dia local, de startISO a endISO (inclusivos; aceita 'AAAA-MM-DD', ISO completo ou Date).
 *     Dias sem dado podem faltar. Sem permissão (ou fora do app), devolve {}. Rejeita em erros do Health Connect
 *     (ex.: limite de consultas) e com datas inválidas (TypeError).
 *
 *   readDailyHeartRate(startISO, endISO): Promise<Record<'AAAA-MM-DD', { avg: number, min: number, max: number }>>
 *     Batimentos por minuto de cada dia local (média, mínima e máxima do que o relógio mediu), nas mesmas regras de
 *     readDailySteps. Um dia sem medida falta no resultado: nunca vem zerado. Sem a permissão 'heart', devolve {}.
 *
 *   readSleepNights(start, end): Promise<Record<'AAAA-MM-DD', { minutes, from, to, deep?, rem?, light?, awake? }>>
 *     A noite que termina em cada dia do intervalo (as regras de readDaySummary): os minutos dormidos, a hora
 *     ('HH:MM') em que o sono principal começou e acabou e as fases, em minutos, se o relógio as registrou. Um dia
 *     sem sono medido falta no resultado. Sem a permissão 'sleep', devolve {}.
 *
 *   readHeartDetails(dates): Promise<Record<'AAAA-MM-DD', { maxAt?: 'HH:MM', hours?: string, workouts?: object[] }>>
 *     O detalhe dos batimentos em cada um dos dias pedidos. maxAt: a hora do pico (a primeira vez, se repetiu);
 *     hours: as 24 horas, "média/mínima/máxima" separadas por vírgula, vazias sem medida; workouts: os exercícios
 *     que o relógio registrou, [{ type, at: 'HH:MM', minutes, avg?, max?, maxAt? }], com os batimentos medidos no
 *     horário de cada um (só com a permissão 'exercise'). Lê todas as medidas do dia, então só se pede para os
 *     dias que mudaram. Um dia sem medida falta no resultado.
 *
 *   getHealthPermissions(): Promise<{ steps: boolean, sleep: boolean, exercise: boolean, weight: boolean, heart: boolean }>
 *     Quais tipos de dado o app pode ler no Health Connect agora (todos false sem o Health Connect pronto).
 *   requestHealthPermissions(types): Promise<mesmo formato>
 *     types: lista com 'steps', 'sleep', 'exercise', 'weight' e/ou 'heart' (os outros são ignorados). Pede só esses ao
 *     Health Connect, quando a pessoa toca em conectar (o pedido incremental: os passos continuam valendo sozinhos),
 *     e devolve as permissões depois do pedido. Cada tipo é independente: aceitar só parte vale. Sem o Health
 *     Connect pronto, ou com tudo já concedido, só devolve as permissões atuais. Depois de duas recusas o Android
 *     não mostra mais o pedido: as permissões voltam iguais, e quem chama oferece openHealthSettings.
 *   readDaySummary(dateISO): Promise<{ sleepMinutes: number | null,
 *                                      exercises: { type: string, minutes: number }[],
 *                                      weightKg: number | null }>
 *     Dados de um dia local no Health Connect (o Samsung Health grava sono, exercícios e peso lá), só dos tipos
 *     permitidos; os outros, e os sem dado, voltam null ou [].
 *     - sleepMinutes: minutos dormidos nas sessões de sono que terminam entre as 18:00 da véspera e as 18:00 do dia (a noite que
 *       termina nesse dia, mais cochilos até o fim da tarde): o tempo da sessão menos as fases acordado, fora da
 *       cama e acordado na cama (sem fases, a sessão inteira). Sessões sobrepostas (celular e relógio) contam uma vez.
 *     - exercises: sessões de exercício que começam no dia, somadas por tipo e do maior para o menor. type é a
 *       chave do tipo no Health Connect ('walking', 'running', 'strength_training'…; 'other' para os demais;
 *       lista completa em health/HealthDay.kt e os nomes em src/lib/health.js).
 *     - weightKg: a última pesagem do dia, em kg (sem arredondar).
 *     Rejeita com TypeError se a data for inválida e em erros do Health Connect.
 *
 *   getNotificationStatus(canal = 'walk' | 'log'): Promise<'unavailable' | 'prompt' | 'denied' | 'granted'>
 *     ('denied' também quando só o canal daquele lembrete foi bloqueado nos ajustes do Android)
 *   requestNotificationPermission(canal): Promise<mesmo status>
 *     Mostra o pedido do Android 13+. Se as notificações já estiverem negadas de vez (ou desligadas), abre os
 *     ajustes de notificação do app e devolve o status atual.
 *
 *   scheduleWalkReminders(plan): Promise<{ scheduled: number, conditional: boolean }>
 *     plan = { enabled: boolean, days: number[] (0 = domingo … 6 = sábado), time: 'HH:MM',
 *              onlyIfBelowGoal: boolean, stepGoal: number }
 *     Substitui todos os lembretes anteriores; enabled=false ou days=[] cancela tudo. O plano fica salvo no
 *     aparelho e é reagendado ao reiniciar, ao atualizar o app e ao mudar o fuso.
 *     Rejeita com TypeError se o plano estiver ativo e o horário for inválido.
 *     scheduled: quantos dias da semana ficaram agendados.
 *     conditional: true quando o app consegue ler os passos em segundo plano na hora do lembrete (aí o aviso
 *     com onlyIfBelowGoal só aparece se a meta ainda não foi batida; sem isso, o lembrete sempre aparece).
 *
 *   scheduleLogReminder(plan): Promise<{ scheduled: boolean }>
 *     plan = { enabled: boolean, time: 'HH:MM', weighInDay: 0–6 (0 = domingo; padrão 0), photosFrom: 'AAAA-MM-DD' | null }.
 *     Lembrete diário de registro ("Como foi seu dia? 📝"; no dia da pesagem, o texto fala do peso; a partir de
 *     photosFrom, das fotos de progresso, que são a cada duas semanas; null = não fala delas), com
 *     alarme e reagendamento iguais aos da caminhada, num canal de notificação próprio ("Lembrete de registro").
 *     Substitui o anterior; enabled=false cancela. Na hora, não avisa se o dia já tiver registro: confere os dias
 *     de setLoggedDays e, com setSyncTarget, o registro de hoje na nuvem. Tocar na notificação abre o app e
 *     chama os callbacks de onOpenRegister. Rejeita com TypeError se estiver ligado com horário inválido.
 *     scheduled: true quando há um alarme agendado.
 *   setLoggedDays(dates): Promise<void>
 *     Datas AAAA-MM-DD recentes com registro (a interface manda depois de cada carga e de cada gravação). O app
 *     guarda a última lista no aparelho; datas inválidas são ignoradas.
 *   setWidgetData({ date, streak, stepGoal, dietDays }): Promise<void>
 *     O que os widgets da tela inicial mostram além dos passos (lidos pelo próprio app) e dos dias de
 *     setLoggedDays: a sequência na dieta calculada em `date` (AAAA-MM-DD), a meta de passos e, para o widget
 *     Semana, os dias recentes com registro (dietDays: { 'AAAA-MM-DD': boolean }, true quando a dieta foi
 *     cumprida; chaves ou valores fora desse formato são ignorados). Nada mais vai para os widgets.
 *     Rejeita com TypeError se a data for inválida.
 *   setSyncTarget({ databaseUrl, userId }): Promise<void>
 *     Onde o app confere, na hora do lembrete, se o registro de hoje já está na nuvem (registros novos usam a
 *     data como id; os antigos, "data-horário"): GET {databaseUrl}/users/{userId}/entries.json com
 *     orderBy="$key" e a faixa de chaves do dia, com até 5 s. Sem resposta, vale a lista de setLoggedDays. Rejeita com TypeError se a URL ou o usuário forem inválidos.
 *   onOpenRegister(callback): () => void
 *     Chama callback(dateISO) quando a pessoa toca no lembrete de registro, inclusive quando o toque abriu o app
 *     (o evento espera o primeiro callback). dateISO é o dia do lembrete. Devolve a função que cancela.
 *
 *   onAppShortcut(callback): () => void
 *     Chama callback(destino) quando a pessoa toca em um atalho do ícone do app (tocar e segurar o ícone, na
 *     tela inicial): 'register' (Registrar hoje), 'photo' (Fotos de progresso) ou 'report' (Relatório). Vale também
 *     quando o atalho abriu o app (o evento espera o primeiro callback). Devolve a função que cancela.
 *
 *   onAppResume(callback): () => void
 *     Chama callback quando o app volta ao primeiro plano (no navegador, quando a aba volta a ficar visível).
 *     Devolve a função que cancela.
 *   onAppPause(callback): () => void
 *     Chama callback quando o app sai do primeiro plano: outro app, a tela inicial, a tela apagada e também as
 *     telas do sistema abertas pelo próprio app (câmera, seletor de arquivos, compartilhar, Health Connect, o
 *     aviso de desbloqueio). No navegador, quando a aba deixa de ficar visível. Devolve a função que cancela.
 *
 *   Bloqueio do app (digital, rosto ou o bloqueio de tela do celular; quem confere é o Android, e o app só
 *   recebe o resultado). As regras de quando bloquear ficam em src/lib/app-lock.js.
 *   getDeviceLockStatus(): Promise<{ available: boolean, reason: null | 'no_screen_lock' | 'unsupported' | 'unavailable' }>
 *     O aparelho consegue confirmar a identidade? Quando não: 'no_screen_lock' (sem PIN, padrão ou senha, e por
 *     isso sem digital ou rosto: basta configurar um bloqueio de tela no Android), 'unsupported' (este Android
 *     não oferece a confirmação) ou 'unavailable' (há bloqueio de tela, mas a confirmação não está disponível
 *     agora, ou o app não respondeu).
 *   authenticateWithDevice({ title, subtitle }?): Promise<{ result: 'success' | 'cancelled' | 'failed', reason }>
 *     Mostra o aviso do sistema (digital ou rosto, com PIN, padrão ou senha como alternativa) com o título e o
 *     subtítulo dados (sem eles, "Desbloquear o Áureo"). Nunca rejeita.
 *     - 'success': identidade confirmada (reason null).
 *     - 'cancelled': a pessoa fechou o aviso ou o sistema o fechou (reason null), ou o app não estava na tela e
 *       nenhum aviso apareceu (reason 'background').
 *     - 'failed': reason é 'lockout' (muitas tentativas; tente em instantes), 'lockout_permanent' (biometria
 *       travada até desbloquear o celular), 'timeout', 'no_screen_lock', 'unavailable', 'unsupported' ou 'error'.
 *     Um pedido por vez: se chegar outro com o aviso aberto, o anterior termina como 'cancelled'.
 *   setSecureScreen(on): Promise<boolean>
 *     Liga ou desliga a tela protegida (FLAG_SECURE): o conteúdo some da lista de apps recentes e as capturas e
 *     gravações de tela ficam bloqueadas. Devolve true quando o app Android aplicou. O app Android guarda o
 *     último valor e o repõe sozinho ao abrir, antes de a interface carregar.
 *
 *   getSigningDigest(): Promise<string | null>
 *     SHA-256 (64 hexadecimais minúsculos) do certificado que assinou o app instalado, o mesmo número que
 *     `apksigner verify --print-certs` mostra para o APK. O aviso de atualização (lib/app-update.js) compara com o
 *     do release: se forem diferentes, o Android não instala por cima. null fora do app ou se não der para ler.
 *   openExternalUrl(url): Promise<void>
 *     Abre um endereço https no navegador do sistema (no app, um ACTION_VIEW que escolhe o navegador padrão mesmo
 *     que outro app abra links daquele site; fora do app, uma aba nova). É como o download do APK novo começa.
 *     Rejeita com TypeError se o endereço não for https e com erro se nada puder abri-lo.
 *
 *   getNativeInfo(): Promise<{ version: string, build: string } | null>
 *     Versão do app Android (versionName e versionCode), ou null fora dele.
 *
 *   setCloudAuth(session): Promise<void>
 *     session = { apiKey, tokenUrl, refreshToken } (a sessão do login, de lib/auth.js) ou null (ninguém conectado).
 *     Entrega a sessão ao app Android, que a guarda no aparelho e renova o token por conta própria para falar
 *     com o banco com o app fechado (CloudAuth.kt). null apaga o que estava guardado. Chamada ao abrir o app e a
 *     cada mudança do login, só quando o login está ligado. Nunca lança erro.
 *
 *   Backup no Google Drive (lib/drive-auth.js): a autorização do Google no app Android, pelo Google Play
 *   services (AuthorizationClient), só com o escopo da pasta oculta do app (drive.appdata).
 *   authorizeDrive({ interactive }?): Promise<{ status, accessToken }>
 *     status: 'granted' (accessToken é o token de acesso do Drive), 'needs_consent' (o Google precisa mostrar a
 *     tela dele, e interactive era false), 'cancelled' (a pessoa fechou a tela), 'denied', 'unavailable' (sem
 *     Google Play services, fora do app ou num app Android antigo), 'offline', 'misconfigured' (o Google não
 *     reconhece este app: falta o cliente OAuth do Android no Google Cloud) ou 'error'. Nos outros status,
 *     accessToken é null. A tela do Google só aparece com interactive true. Nunca rejeita. O token não passa
 *     pelo resultado do plugin (que o Capacitor escreve no console em builds de depuração): o app Android o
 *     entrega por um canal de uso único (./drive.js).
 *   clearDriveToken(): Promise<void>
 *     Tira do Google Play services o último token entregue (depois de um 401, e ao desconectar). Não revoga a
 *     permissão na conta do Google. Nunca rejeita.
 *
 * Fora do app Android (navegador): isNativeApp() é false, os status são 'unavailable', readDailySteps e
 * readDailyHeartRate devolvem {} (readHeartDetails e readSleepNights também), as permissões de saúde são todas false, readDaySummary devolve { sleepMinutes: null, exercises: [],
 * weightKg: null }, scheduleWalkReminders devolve { scheduled: 0, conditional: false }, scheduleLogReminder
 * devolve { scheduled: false }, openHealthSettings, setLoggedDays, setWidgetData, setSyncTarget e setCloudAuth não fazem nada,
 * onOpenRegister e onAppShortcut nunca chamam o callback, performHaptic devolve false e getNativeInfo devolve null. O bloqueio do app não existe:
 * getDeviceLockStatus devolve { available: false, reason: 'unsupported' }, authenticateWithDevice devolve
 * { result: 'failed', reason: 'unsupported' } e setSecureScreen devolve false. authorizeDrive devolve
 * { status: 'unavailable', accessToken: null } e clearDriveToken não faz nada. Nada disso lança erro.
 */
import { App } from '@capacitor/app';
import { Capacitor, SystemBars, registerPlugin } from '@capacitor/core';
import { isISODate } from '../lib/dates.js';
import { normalizeDriveAuth, openTokenChannel } from './drive.js';
import { normalizeAuthResult, normalizeLockStatus, normalizePrompt } from './lock.js';
import {
  normalizeDaySummary,
  normalizeHealthLink,
  normalizeHealthPermissions,
  normalizeLogPlan,
  normalizePlan,
  sanitizeDailyHeart,
  sanitizeDailySteps,
  sanitizeDietDays,
  sanitizeHealthTypes,
  sanitizeHeartDetails,
  sanitizeSleepNights,
  sanitizeLoggedDays,
  toDateRange,
  toLocalDay,
} from './plan.js';
import { setNativeHaptics } from '../lib/haptics.js';

const DietNative = registerPlugin('DietNative');

const HEALTH_STATUSES = ['unavailable', 'not_installed', 'needs_update', 'needs_permission', 'granted'];
const NOTIFICATION_STATUSES = ['unavailable', 'prompt', 'denied', 'granted'];

const pick = (value, allowed) => (allowed.includes(value) ? value : 'unavailable');

export function isNativeApp() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

// Ícones das barras do sistema: claros sobre o tema escuro, escuros sobre o claro. Nunca lança.
export async function setSystemBars(theme) {
  if (!isNativeApp()) return;
  try {
    await SystemBars.setStyle({ style: theme === 'light' ? 'LIGHT' : 'DARK' });
  } catch {
    // sem as barras (versão antiga do sistema): o app segue igual
  }
}

const HAPTIC_KINDS = ['tap', 'toggleOn', 'toggleOff', 'confirm', 'reject'];

export function performHaptic(kind) {
  if (!isNativeApp()) return false;
  try {
    // Sem esperar: é só um detalhe do toque, e um app Android antigo não tem o método.
    DietNative.haptic({ kind: HAPTIC_KINDS.includes(kind) ? kind : 'tap' }).catch(() => {});
  } catch {
    return false;
  }
  return true;
}

export async function getHealthStatus() {
  if (!isNativeApp()) return 'unavailable';
  try {
    const { status } = await DietNative.getHealthStatus();
    return pick(status, HEALTH_STATUSES);
  } catch {
    return 'unavailable';
  }
}

export async function requestHealthPermission() {
  if (!isNativeApp()) return 'unavailable';
  try {
    const { status } = await DietNative.requestHealthPermission();
    return pick(status, HEALTH_STATUSES);
  } catch {
    return getHealthStatus();
  }
}

export async function openHealthSettings(app = 'aureo') {
  if (!isNativeApp()) return;
  await DietNative.openHealthSettings({ app: app === 'samsung' ? 'samsung' : 'aureo' });
}

export async function getHealthLink() {
  if (!isNativeApp()) return null;
  try {
    return normalizeHealthLink(await DietNative.getHealthLink());
  } catch {
    return null;
  }
}

export async function openSamsungHealth() {
  if (!isNativeApp()) return;
  await DietNative.openSamsungHealth();
}

export async function readDailySteps(startISO, endISO) {
  if (!isNativeApp()) return {};
  const range = toDateRange(startISO, endISO);
  if (!range) throw new TypeError(`Período inválido para os passos: ${startISO} a ${endISO}`);
  const { days } = await DietNative.readDailySteps(range);
  return sanitizeDailySteps(days);
}

export async function readDailyHeartRate(startISO, endISO) {
  if (!isNativeApp()) return {};
  const range = toDateRange(startISO, endISO);
  if (!range) throw new TypeError(`Período inválido para os batimentos: ${startISO} a ${endISO}`);
  const { days } = await DietNative.readDailyHeartRate(range);
  return sanitizeDailyHeart(days);
}

export async function readSleepNights(startISO, endISO) {
  if (!isNativeApp()) return {};
  const range = toDateRange(startISO, endISO);
  if (!range) throw new TypeError(`Período inválido para o sono: ${startISO} a ${endISO}`);
  const { nights } = await DietNative.readSleepNights(range);
  return sanitizeSleepNights(nights);
}

export async function readHeartDetails(dates) {
  const valid = Array.isArray(dates) ? dates.filter(isISODate) : [];
  if (!isNativeApp() || valid.length === 0) return {};
  const { days } = await DietNative.readHeartDetails({ dates: valid });
  return sanitizeHeartDetails(days);
}

export async function getHealthPermissions() {
  if (!isNativeApp()) return normalizeHealthPermissions(null);
  try {
    return normalizeHealthPermissions(await DietNative.getHealthPermissions());
  } catch {
    return normalizeHealthPermissions(null);
  }
}

export async function requestHealthPermissions(types) {
  if (!isNativeApp()) return normalizeHealthPermissions(null);
  try {
    return normalizeHealthPermissions(await DietNative.requestHealthPermissions({ types: sanitizeHealthTypes(types) }));
  } catch {
    return getHealthPermissions();
  }
}

export async function readDaySummary(dateISO) {
  if (!isNativeApp()) return normalizeDaySummary(null);
  const date = toLocalDay(dateISO);
  if (!date) throw new TypeError(`Data inválida para os dados do dia: ${dateISO}`);
  return normalizeDaySummary(await DietNative.readDaySummary({ date }));
}

export async function getNotificationStatus(channel = 'walk') {
  if (!isNativeApp()) return 'unavailable';
  try {
    const { status } = await DietNative.getNotificationStatus({ channel });
    return pick(status, NOTIFICATION_STATUSES);
  } catch {
    return 'unavailable';
  }
}

export async function requestNotificationPermission(channel = 'walk') {
  if (!isNativeApp()) return 'unavailable';
  try {
    const { status } = await DietNative.requestNotificationPermission({ channel });
    return pick(status, NOTIFICATION_STATUSES);
  } catch {
    return getNotificationStatus(channel);
  }
}

export async function scheduleWalkReminders(plan) {
  if (!isNativeApp()) return { scheduled: 0, conditional: false };
  const { scheduled, conditional } = await DietNative.scheduleWalkReminders(normalizePlan(plan));
  return { scheduled: Number(scheduled) || 0, conditional: conditional === true };
}

export async function scheduleLogReminder(plan) {
  if (!isNativeApp()) return { scheduled: false };
  const { scheduled } = await DietNative.scheduleLogReminder(normalizeLogPlan(plan));
  return { scheduled: scheduled === true };
}

export async function setLoggedDays(dates) {
  if (!isNativeApp()) return;
  await DietNative.setLoggedDays({ dates: sanitizeLoggedDays(dates) });
}

export async function setWidgetData({ date, streak, stepGoal, dietDays } = {}) {
  if (!isNativeApp()) return;
  if (!isISODate(date)) throw new TypeError(`Data inválida para o widget: ${date}`);
  const whole = (n) => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0);
  await DietNative.setWidgetData({
    date,
    streak: whole(streak),
    stepGoal: whole(stepGoal),
    dietDays: sanitizeDietDays(dietDays),
  });
}

export async function setSyncTarget({ databaseUrl, userId } = {}) {
  if (!isNativeApp()) return;
  if (typeof databaseUrl !== 'string' || !/^https?:\/\/[^/]/.test(databaseUrl.trim())) {
    throw new TypeError(`URL inválida para conferir os registros: ${databaseUrl}`);
  }
  if (typeof userId !== 'string' || !userId.trim()) throw new TypeError('Usuário inválido para conferir os registros');
  await DietNative.setSyncTarget({ databaseUrl: databaseUrl.trim().replace(/\/+$/, ''), userId: userId.trim() });
}

// Inscreve um ouvinte de evento do plugin; o pedido é assíncrono, então cancelar antes de ele
// terminar remove o ouvinte assim que ele existir.
function listen(plugin, event, handler) {
  let removed = false;
  let handle = null;
  plugin
    .addListener(event, handler)
    .then((listener) => {
      if (removed) listener.remove();
      else handle = listener;
    })
    .catch(() => {});
  return () => {
    removed = true;
    handle?.remove();
  };
}

export function onOpenRegister(callback) {
  if (typeof callback !== 'function') throw new TypeError('onOpenRegister espera uma função');
  if (!isNativeApp()) return () => {};
  return listen(DietNative, 'openRegister', (event) => callback(toLocalDay(event?.date)));
}

const SHORTCUT_TARGETS = ['register', 'photo', 'report'];

export function onAppShortcut(callback) {
  if (typeof callback !== 'function') throw new TypeError('onAppShortcut espera uma função');
  if (!isNativeApp()) return () => {};
  return listen(DietNative, 'appShortcut', (event) => {
    if (SHORTCUT_TARGETS.includes(event?.target)) callback(event.target);
  });
}

export function onAppResume(callback) {
  if (typeof callback !== 'function') throw new TypeError('onAppResume espera uma função');
  if (isNativeApp()) return listen(App, 'resume', () => callback());
  if (typeof document === 'undefined') return () => {};
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') callback();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  return () => document.removeEventListener('visibilitychange', onVisibilityChange);
}

export function onAppPause(callback) {
  if (typeof callback !== 'function') throw new TypeError('onAppPause espera uma função');
  if (isNativeApp()) return listen(App, 'pause', () => callback());
  if (typeof document === 'undefined') return () => {};
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') callback();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  return () => document.removeEventListener('visibilitychange', onVisibilityChange);
}

export async function getDeviceLockStatus() {
  if (!isNativeApp()) return { available: false, reason: 'unsupported' };
  try {
    return normalizeLockStatus(await DietNative.getDeviceLockStatus());
  } catch {
    return { available: false, reason: 'unavailable' };
  }
}

export async function authenticateWithDevice(prompt) {
  if (!isNativeApp()) return { result: 'failed', reason: 'unsupported' };
  try {
    return normalizeAuthResult(await DietNative.authenticateWithDevice(normalizePrompt(prompt ?? {})));
  } catch {
    return { result: 'failed', reason: 'error' };
  }
}

export async function setSecureScreen(on) {
  if (!isNativeApp()) return false;
  try {
    await DietNative.setSecureScreen({ enabled: on === true });
    return true;
  } catch {
    return false;
  }
}

export async function getSigningDigest() {
  if (!isNativeApp()) return null;
  try {
    const { sha256 } = await DietNative.getSigningDigest();
    return typeof sha256 === 'string' && /^[0-9a-f]{64}$/i.test(sha256) ? sha256.toLowerCase() : null;
  } catch {
    return null;
  }
}

export async function openExternalUrl(url) {
  let target = null;
  try {
    target = new URL(url);
  } catch {
    // Trata abaixo, junto com os outros endereços recusados.
  }
  if (target?.protocol !== 'https:') throw new TypeError(`Endereço inválido para abrir no navegador: ${url}`);
  if (isNativeApp()) {
    await DietNative.openUrl({ url: target.href });
    return;
  }
  const opened = globalThis.window?.open?.(target.href, '_blank', 'noopener,noreferrer');
  // Com "noopener" o navegador devolve null mesmo quando abre: só a falta de window.open é erro.
  if (opened === undefined) throw new Error('Não foi possível abrir o endereço.');
}

export async function getNativeInfo() {
  if (!isNativeApp()) return null;
  try {
    const { version, build } = await App.getInfo();
    return { version: String(version), build: String(build) };
  } catch {
    return null;
  }
}

export async function setCloudAuth(session) {
  if (!isNativeApp()) return;
  const { apiKey, tokenUrl, refreshToken } = session ?? {};
  const complete = [apiKey, tokenUrl, refreshToken].every((value) => typeof value === 'string' && value !== '');
  try {
    await DietNative.setCloudAuth({ session: complete ? { apiKey, tokenUrl, refreshToken } : null });
  } catch {
    // Uma versão antiga do app Android não tem este método: o login continua valendo na interface.
  }
}

export async function authorizeDrive({ interactive = false } = {}) {
  if (!isNativeApp()) return normalizeDriveAuth('unavailable');
  const channel = openTokenChannel(window);
  try {
    const { status } = await DietNative.authorizeDrive({ interactive: interactive === true, channel: channel.name });
    return normalizeDriveAuth(status, channel.take());
  } catch {
    // Uma versão antiga do app Android não tem este método.
    return normalizeDriveAuth('unavailable');
  } finally {
    channel.close();
  }
}

export async function clearDriveToken() {
  if (!isNativeApp()) return;
  try {
    await DietNative.clearDriveToken();
  } catch {
    // Sem o método (app antigo) não há token guardado para tirar.
  }
}

// O retorno tátil (src/lib/haptics.js) recebe a ponte daqui, em vez de importá-la.
setNativeHaptics({ isNativeApp, performHaptic });
