import { cx } from '../lib/cx.js';
import { MarkBadge, PrivateIcon } from './private-ui.jsx';
import { PRIVATE_TONE } from './private-theme.js';
import { usePrivateDays } from './use-private-log.js';

// O registro privado no calendário do Histórico: a marca no canto do dia e a linha no detalhe.
// O nome lido no dia vem de usePrivateDays().describe (use-private-log.js).

// Marca pequena no canto superior esquerdo do dia (o X de "não cumprida" fica no direito e o
// ponto da refeição livre, embaixo). O desenho é o ícone escolhido para o registro.
// `dark`: o dia está selecionado sobre um fundo claro (dourado ou rosa).
export function PrivateDayMark({ icon, dark = false }) {
  return (
    <PrivateIcon
      icon={icon}
      filled
      data-private-mark
      size={10}
      strokeWidth={2.6}
      className={cx(
        'pointer-events-none absolute left-1 top-1 print:hidden',
        dark ? 'text-zinc-950/75' : PRIVATE_TONE.light,
      )}
    />
  );
}

// Linha do detalhe do dia: o nome do registro e "Marcado". Só aparece nos dias marcados.
// `standalone`: fora da lista de hábitos (dia sem registro), a linha traz a própria lista.
export function PrivateDetailRow({ day, standalone = false }) {
  const { has, icon, label } = usePrivateDays();
  if (!has(day)) return null;
  const row = (
    <li data-private-detail className="flex min-h-12 items-center gap-3 px-3 py-2 print:hidden">
      <MarkBadge icon={icon} size="sm" />
      <span className="min-w-0 flex-1 text-sm text-zinc-400 [overflow-wrap:anywhere]">{label}</span>
      <span className={cx('text-right text-sm font-semibold', PRIVATE_TONE.light)}>Marcado</span>
    </li>
  );
  return standalone ? <ul className="mt-2 overflow-hidden rounded-2xl bg-white/4 print:hidden">{row}</ul> : row;
}
