import { addDays, formatDayMonth, toISODate } from './dates.js';

// Ligação com o relógio: o caminho é relógio → Samsung Health → Health Connect → Áureo. O app só enxerga o
// Health Connect (getHealthLink, em native/index.js), mas a hora do último dado de cada tipo basta para dizer
// onde o caminho parou e o que fazer. Aqui ficam as regras e os textos; a tela é WatchLinkDialog.jsx.

// O que o relógio mede sozinho, na ordem da tela. O peso só aparece se a pessoa o conectou.
export const LINK_TYPES = [
  { type: 'steps', name: 'Passos' },
  { type: 'heart', name: 'Batimentos' },
  { type: 'sleep', name: 'Sono' },
  { type: 'exercise', name: 'Exercício' },
  { type: 'weight', name: 'Peso', optional: true },
];

const HOUR = 60 * 60 * 1000;
// Passos e batimentos existem todo dia: mais do que isso sem nada novo é sinal de que algo parou. Sono e
// exercício não: quem não dormiu com o relógio, ou não treinou, não tem nada para receber.
const FRESH = 24 * HOUR;

const pad = (n) => String(n).padStart(2, '0');

// "hoje às 14:02", "ontem às 22:10" ou "18/12 às 07:30".
export function momentLabel(at, now = new Date()) {
  const date = new Date(at);
  const day = toISODate(date);
  const today = toISODate(now);
  const when = day === today ? 'hoje' : day === addDays(today, -1) ? 'ontem' : formatDayMonth(day);
  return `${when} às ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const joinNames = (names) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : (names[0] ?? '');

// Uma linha por tipo: { type, name, state, text }. state: 'ok' (chegou há pouco), 'old' (chegou, faz tempo),
// 'empty' (nada em 30 dias), 'off' (sem permissão) ou 'failed' (a leitura deu erro).
export function linkRows(link, now = new Date()) {
  return LINK_TYPES.filter(({ type, optional }) => !optional || link.types[type].granted).map(({ type, name }) => {
    const { granted, at, samsung, failed } = link.types[type];
    if (!granted) return { type, name, state: 'off', text: 'Não permitido no Áureo' };
    if (failed) return { type, name, state: 'failed', text: 'O Health Connect não respondeu' };
    if (at === null) return { type, name, state: 'empty', text: 'Nada nos últimos 30 dias' };
    const label = momentLabel(at, now);
    const text = `${label[0].toUpperCase()}${label.slice(1)}${samsung ? '' : ' · de outro app'}`;
    return { type, name, state: now - at <= FRESH ? 'ok' : 'old', text };
  });
}

// O que está acontecendo e o que fazer: { key, tone, title, text, actions }. Vale o primeiro problema do
// caminho, de trás para a frente: sem o anterior resolvido, o seguinte não se resolve. actions: as ações da
// tela, a principal primeiro ('connect', 'aureoPermissions', 'samsungPermissions', 'samsung', 'store', 'retry').
// `refused`: o pedido de permissão já foi feito e não mudou nada (o Android para de mostrá-lo).
export function linkAdvice(link, { now = new Date(), refused = false } = {}) {
  if (!link) {
    return {
      key: 'unknown',
      tone: 'warn',
      title: 'Não deu para conferir agora',
      text: 'O Health Connect não respondeu. Tente de novo em instantes.',
      actions: ['retry'],
    };
  }
  if (!link.samsungHealth) {
    return {
      key: 'missing',
      tone: 'warn',
      title: 'Falta o Samsung Health',
      text: 'É ele que recebe os dados do relógio. Instale neste celular e entre com a sua conta.',
      actions: ['store'],
    };
  }
  const core = LINK_TYPES.filter(({ optional }) => !optional);
  const off = core.filter(({ type }) => !link.types[type].granted);
  // Quem não quis o sono ou o exercício ainda quer saber por que os passos pararam: esses dois só são
  // cobrados no fim, quando o resto está chegando.
  const permission = () => {
    return {
      key: 'permission',
      tone: 'warn',
      title: `Falta permitir: ${joinNames(off.map(({ name }) => name.toLowerCase()))}`,
      text: refused
        ? 'O Android não mostra mais o pedido. Abra as permissões e ligue o que falta para o Áureo.'
        : 'O Áureo ainda não pode ler esses dados.',
      actions: [refused ? 'aureoPermissions' : 'connect'],
    };
  };
  if (off.some(({ type }) => type === 'steps' || type === 'heart')) return permission();
  if (core.some(({ type }) => link.types[type].failed)) return linkAdvice(null);

  const { steps, heart } = link.types;
  const fresh = ({ at }) => at !== null && now - at <= FRESH;
  if (core.every(({ type }) => !link.types[type].samsung)) {
    return {
      key: 'silent',
      tone: 'warn',
      title: 'O Samsung Health ainda não mandou nada',
      text: 'Ele precisa de permissão para gravar. Toque abaixo, escolha Samsung Health e permita tudo. Depois, abra o Samsung Health uma vez.',
      actions: ['samsungPermissions', 'samsung'],
    };
  }
  if (!fresh(steps) && !fresh(heart)) {
    return {
      key: 'stopped',
      tone: 'warn',
      title: 'Os dados pararam de chegar',
      text: 'Abra o Samsung Health, puxe a tela inicial para baixo e espere o relógio sincronizar. Depois, volte aqui.',
      actions: ['samsung', 'samsungPermissions'],
    };
  }
  if (heart.at === null) {
    return {
      key: 'heart',
      tone: 'warn',
      title: 'Só faltam os batimentos',
      text: 'Confira se o Samsung Health pode gravar a frequência cardíaca: toque abaixo e permita tudo. Depois, abra o Samsung Health e puxe a tela inicial para baixo. No relógio, a medida precisa estar em "Medir sempre".',
      actions: ['samsungPermissions', 'samsung'],
    };
  }
  if (!fresh(heart)) {
    return {
      key: 'heart',
      tone: 'warn',
      title: 'Os batimentos estão atrasados',
      text: 'O relógio guarda a medida contínua e manda aos poucos, para poupar bateria. Para receber agora, abra o Samsung Health e puxe a tela inicial para baixo.',
      actions: ['samsung', 'samsungPermissions'],
    };
  }
  if (!fresh(steps)) {
    return {
      key: 'steps',
      tone: 'warn',
      title: steps.at === null ? 'Só faltam os passos' : 'Os passos estão atrasados',
      text: 'Abra o Samsung Health e puxe a tela inicial para baixo. Se não resolver, confira se ele pode gravar os passos.',
      actions: ['samsung', 'samsungPermissions'],
    };
  }
  if (off.length) return permission();
  return {
    key: 'ok',
    tone: 'ok',
    title: 'Está tudo chegando',
    text: 'Se algo parecer atrasado, abra o Samsung Health e puxe a tela inicial para baixo.',
    actions: ['samsung'],
  };
}

// Os nomes do que chegou entre duas conferências ("passos e batimentos"), ou null se nada mudou.
export function linkArrivals(before, after) {
  if (!before || !after) return null;
  const names = LINK_TYPES.filter(({ type }) => (after.types[type].at ?? 0) > (before.types[type].at ?? 0)).map(
    ({ name }) => name.toLowerCase(),
  );
  return names.length ? joinNames(names) : null;
}

// Vale oferecer a conferência no cartão de hoje? Sem nenhum passo hoje ou, com os batimentos permitidos, sem
// nenhum hoje nem ontem (a medida automática pode demorar). Devolve o texto curto, ou null.
export function linkDoubt({ steps, heart, heartAllowed, today }) {
  if (!steps[today]?.count) return 'Nada do relógio hoje.';
  if (heartAllowed && !heart[today] && !heart[addDays(today, -1)]) return 'Batimentos ainda não chegaram.';
  return null;
}
