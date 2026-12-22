/**
 * Ponte entre a interface web e o app Android (Capacitor + plugin nativo DietNative, em
 * android/app/src/main/java/com/diettracker/app/DietNativePlugin.kt).
 *
 * Contrato (a interface importa exatamente estes nomes):
 *
 *   isNativeApp(): boolean
 *     true só dentro do app Android.
 *
 *   getHealthStatus(): Promise<'unavailable' | 'not_installed' | 'needs_update' | 'needs_permission' | 'granted'>
 *     Situação do Health Connect: sem suporte no aparelho, não instalado, desatualizado (Android 13 ou anterior),
 *     sem permissão de ler passos, ou pronto para ler.
 *   requestHealthPermission(): Promise<mesmo status>
 *     Pede a leitura de passos (e a leitura em segundo plano, quando o aparelho tem esse recurso) e devolve o
 *     status depois do pedido. Se o Health Connect não estiver pronto, só devolve o status: use openHealthSettings.
 *     Depois de duas recusas o Android não mostra mais o pedido; o status continua 'needs_permission'.
 *   openHealthSettings(): Promise<void>
 *     Abre a Play Store para instalar/atualizar o Health Connect, ou as permissões do app dentro dele.
 *     Rejeita se nenhuma dessas telas puder ser aberta.
 *   readDailySteps(startISO, endISO): Promise<Record<'AAAA-MM-DD', number>>
 *     Total de passos por dia local, de startISO a endISO (inclusivos; aceita 'AAAA-MM-DD', ISO completo ou Date).
 *     Dias sem dado podem faltar. Sem permissão (ou fora do app), devolve {}. Rejeita em erros do Health Connect
 *     (ex.: limite de consultas) e com datas inválidas (TypeError).
 *
 *   getNotificationStatus(): Promise<'unavailable' | 'prompt' | 'denied' | 'granted'>
 *   requestNotificationPermission(): Promise<mesmo status>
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
 *   onAppResume(callback): () => void
 *     Chama callback quando o app volta ao primeiro plano (no navegador, quando a aba volta a ficar visível).
 *     Devolve a função que cancela.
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
 * Fora do app Android (navegador): isNativeApp() é false, os status são 'unavailable', readDailySteps devolve {},
 * scheduleWalkReminders devolve { scheduled: 0, conditional: false }, openHealthSettings e setCloudAuth não fazem
 * nada e getNativeInfo devolve null. Nada disso lança erro.
 */
import { App } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { normalizePlan, sanitizeDailySteps, toDateRange } from './plan.js';

const DietNative = registerPlugin('DietNative');

const HEALTH_STATUSES = ['unavailable', 'not_installed', 'needs_update', 'needs_permission', 'granted'];
const NOTIFICATION_STATUSES = ['unavailable', 'prompt', 'denied', 'granted'];

const pick = (value, allowed) => (allowed.includes(value) ? value : 'unavailable');

export function isNativeApp() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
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

export async function openHealthSettings() {
  if (!isNativeApp()) return;
  await DietNative.openHealthSettings();
}

export async function readDailySteps(startISO, endISO) {
  if (!isNativeApp()) return {};
  const range = toDateRange(startISO, endISO);
  if (!range) throw new TypeError(`Período inválido para os passos: ${startISO} a ${endISO}`);
  const { days } = await DietNative.readDailySteps(range);
  return sanitizeDailySteps(days);
}

export async function getNotificationStatus() {
  if (!isNativeApp()) return 'unavailable';
  try {
    const { status } = await DietNative.getNotificationStatus();
    return pick(status, NOTIFICATION_STATUSES);
  } catch {
    return 'unavailable';
  }
}

export async function requestNotificationPermission() {
  if (!isNativeApp()) return 'unavailable';
  try {
    const { status } = await DietNative.requestNotificationPermission();
    return pick(status, NOTIFICATION_STATUSES);
  } catch {
    return getNotificationStatus();
  }
}

export async function scheduleWalkReminders(plan) {
  if (!isNativeApp()) return { scheduled: 0, conditional: false };
  const { scheduled, conditional } = await DietNative.scheduleWalkReminders(normalizePlan(plan));
  return { scheduled: Number(scheduled) || 0, conditional: conditional === true };
}

export function onAppResume(callback) {
  if (typeof callback !== 'function') throw new TypeError('onAppResume espera uma função');
  if (isNativeApp()) {
    let removed = false;
    let handle = null;
    App.addListener('resume', () => callback())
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
  if (typeof document === 'undefined') return () => {};
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') callback();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  return () => document.removeEventListener('visibilitychange', onVisibilityChange);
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
