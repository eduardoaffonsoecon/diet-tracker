import { ChevronRight, Eye, EyeOff } from 'lucide-react';
import { lazy, Suspense, useId, useMemo, useState } from 'react';
import { cx } from '../lib/cx.js';
import DrivePlace from './DrivePlace.jsx';
import {
  MONTH_SHORT,
  formatAverage,
  formatDay,
  lastOf,
  relativeDay,
  selectableYears,
  yearOverview,
} from '../lib/private-stats.js';
import { Fact, LockNote, MarkBadge, MonthBars, YearSwitcher } from './private-ui.jsx';
import { BUTTON } from './theme.js';
import { Card } from './ui.jsx';
import { usePrivateLog, usePrivatePrefs } from './use-private-log.js';

// A tela de histórico só é baixada quando alguém a abre.
const PrivateHistory = lazy(() => import('./PrivateHistory.jsx'));

const yearOf = (date) => Number(date.slice(0, 4));
const shortDay = (date) => `${Number(date.slice(8, 10))} ${MONTH_SHORT[Number(date.slice(5, 7)) - 1]}`;

// De quando a quando vale a média, por extenso.
function averageHint(overview) {
  if (!overview.rhythm) return null;
  if (overview.sinceFirst) return `desde ${formatDay(overview.from)}`;
  return overview.isCurrentYear ? 'de janeiro até hoje' : 'no ano inteiro';
}

// Cartão "{nome} em {ano}" do Relatório (o nome é o que a pessoa deu ao registro privado): total
// de dias marcados no ano, doze barras mensais, média por mês e o último dia marcado, com a porta
// de entrada para o histórico completo.
// Conta o ano-calendário inteiro: não segue o período escolhido no topo do relatório.
// Tudo é calculado neste aparelho, a partir do registro privado (lib/private-log.js); nada daqui
// entra no resumo compartilhado, na versão para imprimir nem no CSV.
export default function PrivateYearCard({ today }) {
  const titleId = useId();
  const bodyId = useId();
  const { enabled, hideNumbers, label, icon } = usePrivatePrefs();
  const { dates } = usePrivateLog();
  const [picked, setPicked] = useState(null);
  const [revealed, setRevealed] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const past = useMemo(() => dates.filter((date) => date <= today), [dates, today]);
  const years = useMemo(() => selectableYears(past, today), [past, today]);
  const year = years.includes(picked) ? picked : yearOf(today);
  const overview = useMemo(() => yearOverview(past, year, today), [past, year, today]);

  if (!enabled) return null;
  const empty = past.length === 0;

  const visible = !hideNumbers || revealed;
  const last = overview.isCurrentYear ? lastOf(past) : overview.last;
  const perMonth = overview.rhythm ? formatAverage(overview.rhythm.perMonth) : null;

  return (
    <Card aria-labelledby={titleId} data-private-report className="print:hidden">
      <div className="flex items-start gap-3">
        <MarkBadge icon={icon} size="sm" className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="font-bold leading-tight text-zinc-100 [overflow-wrap:anywhere]">
            {label} em {year}
          </h3>
          <p className="mt-0.5 text-xs leading-snug text-zinc-400">
            Dias marcados no ano inteiro, de janeiro a dezembro. Não segue o período acima.
          </p>
        </div>
        {visible && years.length > 1 && <YearSwitcher years={years} year={year} onChange={setPicked} />}
      </div>

      {hideNumbers && (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-white/4 py-1.5 pl-3.5 pr-1.5">
          <p className="min-w-0 text-sm text-zinc-300">{revealed ? 'Números à mostra' : 'Números ocultos'}</p>
          <button
            type="button"
            onClick={() => setRevealed((value) => !value)}
            aria-expanded={revealed}
            aria-controls={revealed ? bodyId : undefined}
            className={cx(
              'flex h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition-colors motion-reduce:transition-none',
              BUTTON.secondary,
            )}
          >
            {revealed ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
            {revealed ? 'Ocultar' : 'Mostrar'}
          </button>
        </div>
      )}

      {visible && (
        <div id={bodyId} data-private-numbers className="mt-4">
          {empty ? (
            <p className="text-sm leading-relaxed text-zinc-300">
              Nenhum dia marcado ainda. Para marcar, use o cartão Registro privado em Registrar.
            </p>
          ) : (
            <>
              <p data-year-total className="flex items-baseline gap-1.5">
                <span className="text-4xl font-extrabold leading-none tracking-tight tabular-nums text-zinc-50">
                  {overview.count}
                </span>
                <span className="text-base font-bold text-gold-200/70">
                  {overview.count === 1 ? 'dia marcado' : 'dias marcados'}
                </span>
                <span className="sr-only"> em {year}</span>
              </p>

              <div className="mt-4">
                <MonthBars overview={overview} />
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-2">
                <Fact
                  name="per-month"
                  label="Média por mês"
                  value={perMonth ?? '—'}
                  unit={perMonth === null ? null : perMonth === '1' ? 'dia' : 'dias'}
                  hint={averageHint(overview)}
                />
                <Fact
                  name="last"
                  label={overview.isCurrentYear ? 'Último' : `Último de ${year}`}
                  value={last === null ? '—' : overview.isCurrentYear ? relativeDay(last, today) : shortDay(last)}
                  hint={last === null ? null : formatDay(last, yearOf(last) !== yearOf(today))}
                />
              </dl>
            </>
          )}

          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className={cx(
              'mt-4 flex h-12 w-full items-center justify-center gap-1.5 rounded-2xl font-semibold transition-colors motion-reduce:transition-none',
              BUTTON.secondary,
            )}
          >
            {empty ? 'Marcar dias passados' : 'Ver histórico'}
            <ChevronRight size={18} strokeWidth={2.4} aria-hidden />
          </button>
        </div>
      )}

      <LockNote className="mt-3">
        <DrivePlace
          off="Fica neste aparelho, fora do banco de dados. O backup leva junto."
          on="Fica neste aparelho e no seu Google Drive."
        />{' '}
        Não entra no resumo compartilhado nem no CSV.
      </LockNote>

      {historyOpen && visible && (
        <Suspense fallback={null}>
          <PrivateHistory today={today} initialYear={year} onClose={() => setHistoryOpen(false)} />
        </Suspense>
      )}
    </Card>
  );
}
