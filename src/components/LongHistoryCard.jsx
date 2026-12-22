import { ChevronDown } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { cx } from '../lib/cx.js';
import { formatDayMonth } from '../lib/dates.js';
import { availableMetrics, collapseEmpty, formatHours, monthRows, yearRows } from '../lib/history-view.js';
import {
  MONTH_NAMES,
  YEAR_PERIODS,
  buildMonths,
  compareYears,
  formatChange,
  formatOneDecimal,
  formatRate,
  monthLabel,
  monthName,
  monthShortLabel,
  monthsInTwoYears,
  yearComparisonStart,
  yearPeriodLabel,
} from '../lib/long-term.js';
import { buildRetrospective, retrospectiveYears } from '../lib/retrospective.js';
import { buildRoutineIndex } from '../lib/routine-index.js';
import { formatSteps } from '../lib/steps.js';
import { formatWeight, formatWeightChange } from '../lib/weight.js';
import { useSettings } from './settings-context.js';
import { useSteps } from './steps-context.js';
import { BODY, HABITS, tone } from './theme.js';
import { Card, Segmented } from './ui.jsx';

const VIEWS = [
  { value: 'months', label: 'Meses' },
  { value: 'years', label: 'Anos' },
  { value: 'review', label: 'Retrospectiva' },
];
// Meses mostrados antes de "Ver todos".
const FIRST_MONTHS = 12;

const BAR_COLORS = {
  diet: tone(HABITS.diet.hex),
  exercise: tone(HABITS.exercise.hex),
  sleep: tone(HABITS.sleep.hex),
  steps: tone(HABITS.exercise.hex),
  study: tone(HABITS.study.hex),
  cheats: tone(HABITS.cheat.hex),
  weight: tone(BODY.hex),
};

const plural = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// Um seletor nativo com o rótulo em cima (`inline`: só para leitores de tela).
function Picker({ label, value, onChange, children, inline = false }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={inline ? 'sr-only' : 'mb-1.5 block text-xs font-medium text-zinc-400'}>
        {label}
      </label>
      <span className="relative block">
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="min-h-11 w-full appearance-none rounded-2xl border-0 bg-white/5 pr-10 pl-3.5 text-sm font-semibold text-zinc-100 ring-1 ring-inset ring-white/8"
        >
          {children}
        </select>
        <ChevronDown
          size={16}
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-zinc-400"
        />
      </span>
    </div>
  );
}

// ---- Mês a mês ----

// Um ou mais meses seguidos sem nenhum registro.
function GapRow({ row }) {
  return (
    <li className="py-2.5 text-xs text-zinc-400" data-history-gap>
      {row.count === 1
        ? `${capitalize(monthLabel(row.from))}: sem registros`
        : `${capitalize(monthLabel(row.from))} a ${monthLabel(row.to)}: ${row.count} meses sem registros`}
    </li>
  );
}

function MonthRow({ row, color }) {
  const days = `${row.recorded} de ${plural(row.days, 'dia', 'dias')}`;
  return (
    <li className="grid grid-cols-[4.25rem_1fr_5.25rem] items-center gap-3 py-2.5" data-history-month={row.key}>
      <span className="leading-tight">
        <span className="block text-sm font-semibold text-zinc-200">
          <span aria-hidden>{monthShortLabel(row.key)}</span>
          <span className="sr-only">{monthLabel(row.key)}</span>
        </span>
        <span className="block text-[11px] tabular-nums text-zinc-400">
          <span aria-hidden>
            {row.recorded}/{row.days} dias
          </span>
          <span className="sr-only">{days} com registro</span>
        </span>
      </span>
      <span aria-hidden className="relative h-2 overflow-hidden rounded-full bg-white/5">
        {row.fill !== null && (
          <span
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ width: `${row.fill * 100}%`, backgroundColor: color, opacity: row.solid ? 1 : 0.4 }}
          />
        )}
      </span>
      <span className="text-right leading-tight">
        <span className={cx('block text-sm font-bold tabular-nums', row.solid ? 'text-zinc-50' : 'text-zinc-400')}>
          {row.text}
        </span>
        <span className="block text-[11px] tabular-nums text-zinc-400">
          {row.change ?? (row.solid ? (row.inProgress ? 'até hoje' : ' ') : 'poucos dados')}
        </span>
      </span>
    </li>
  );
}

function MonthsView({ months }) {
  const metrics = availableMetrics(months);
  const [selected, setSelected] = useState('diet');
  const [all, setAll] = useState(false);
  const metric = metrics.find((item) => item.key === selected) ?? metrics[0];
  if (!metric) return null;
  const rows = monthRows(months, metric);
  const visible = collapseEmpty(all ? rows : rows.slice(0, FIRST_MONTHS));
  return (
    <>
      <Picker label="O que ver" value={metric.key} onChange={setSelected}>
        {metrics.map((item) => (
          <option key={item.key} value={item.key}>
            {item.label}
          </option>
        ))}
      </Picker>
      <p className="mt-2 text-xs text-zinc-400">
        {metric.note}. Abaixo de cada valor, a variação sobre o mês anterior.
      </p>
      <ul aria-label={`${metric.label}, mês a mês`} className="mt-1 divide-y divide-white/6">
        {visible.map((row) =>
          row.gap ? (
            <GapRow key={row.key} row={row} />
          ) : (
            <MonthRow key={row.key} row={row} color={BAR_COLORS[metric.key]} />
          ),
        )}
      </ul>
      {rows.length > FIRST_MONTHS && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="mt-1 min-h-11 w-full rounded-2xl text-sm font-semibold text-gold-300 hover:bg-white/4"
        >
          {all ? 'Ver só os últimos 12' : `Ver todos os ${rows.length} meses`}
        </button>
      )}
    </>
  );
}

// ---- Ano contra ano ----

function YearsView({ data, months }) {
  const [kind, setKind] = useState('ytd');
  const options = monthsInTwoYears(months, data.today);
  const [chosen, setChosen] = useState(null);
  const month = options.includes(chosen) ? chosen : (options[0] ?? null);
  const comparison = compareYears({ ...data, kind, month: kind === 'ytd' ? null : month });
  const start = yearComparisonStart(months);

  if (!options.length) {
    return (
      <p className="rounded-2xl bg-white/4 px-4 py-4 text-sm leading-relaxed text-zinc-300">
        A comparação entre anos aparece quando o mesmo mês tiver registros em dois anos: a partir de {monthLabel(start)}
        .
      </p>
    );
  }

  const { previous, latest } = comparison;
  const poor = comparison.ready ? [previous, latest].filter((row) => !row.comparable) : [];
  return (
    <>
      <Segmented label="Período comparado" options={YEAR_PERIODS} value={kind} onChange={setKind} />
      {kind !== 'ytd' && options.length > 1 && (
        <div className="mt-3">
          <Picker
            label={kind === 'month' ? 'Mês comparado' : 'Três meses terminados em'}
            value={month}
            onChange={(value) => setChosen(Number(value))}
          >
            {options.map((option) => (
              <option key={option} value={option}>
                {capitalize(MONTH_NAMES[option - 1])}
              </option>
            ))}
          </Picker>
        </div>
      )}
      <p className="mt-3 text-sm font-semibold text-zinc-200">{capitalize(yearPeriodLabel(comparison))}</p>
      {comparison.ready ? (
        <>
          <table className="mt-1 w-full text-sm">
            <thead>
              <tr className="text-xs text-zinc-400">
                <th scope="col" className="py-2 text-left font-medium">
                  Medida
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  {previous.year}
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  {latest.year}
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Variação
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6">
              <tr>
                <th scope="row" className="py-2.5 pr-2 text-left font-medium text-zinc-300">
                  Dias registrados
                </th>
                <td className="py-2.5 text-right tabular-nums text-zinc-400">{previous.recorded}</td>
                <td className="py-2.5 text-right font-bold tabular-nums text-zinc-50">{latest.recorded}</td>
                <td className="py-2.5 text-right tabular-nums text-zinc-400">de {latest.days}</td>
              </tr>
              {yearRows(comparison).map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="py-2.5 pr-2 text-left font-medium text-zinc-300">
                    {row.label}
                  </th>
                  <td className="whitespace-nowrap py-2.5 pl-1 text-right tabular-nums text-zinc-400">
                    {row.previous}
                  </td>
                  <td className="whitespace-nowrap py-2.5 pl-2 text-right font-bold tabular-nums text-zinc-50">
                    {row.latest}
                  </td>
                  <td className="whitespace-nowrap py-2.5 pl-2 text-right tabular-nums text-zinc-300">
                    {row.change ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {poor.length > 0 && (
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              {poor.map((row) => row.year).join(' e ')} com poucos registros neste período: os números aparecem, mas a
              variação não é calculada.
            </p>
          )}
        </>
      ) : (
        <p className="mt-2 text-sm text-zinc-400">Este período ainda não tem registros em dois anos seguidos.</p>
      )}
    </>
  );
}

// ---- Retrospectiva ----

function Fact({ label, value, detail, wide = false }) {
  return (
    <div className={cx('rounded-2xl bg-white/4 px-3.5 py-3', wide && 'col-span-2')}>
      <dt className="text-xs font-medium text-zinc-400">{label}</dt>
      <dd className="mt-1">
        <span className="block text-lg font-bold leading-tight tabular-nums text-zinc-50">{value}</span>
        {detail && <span className="mt-0.5 block text-xs leading-snug text-zinc-400">{detail}</span>}
      </dd>
    </div>
  );
}

const span = ({ start, end }) =>
  start === end ? formatDayMonth(start) : `${formatDayMonth(start)} a ${formatDayMonth(end)}`;

function ReviewView({ data, months, series }) {
  const years = retrospectiveYears(months, data.today);
  const [chosen, setChosen] = useState(null);
  const year = years.includes(chosen) ? chosen : years.at(-1);
  const review = buildRetrospective({ ...data, year, months, index: series });
  const { stats, weight, index, bestMonth, hardestMonth, dietStreak, topExercise } = review;
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-4xl font-extrabold tabular-nums tracking-tight text-gold-300">{year}</p>
        </div>
        {years.length > 1 && (
          <Picker inline label="Ano da retrospectiva" value={year} onChange={(value) => setChosen(Number(value))}>
            {[...years].reverse().map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Picker>
        )}
      </div>
      <p className="mt-0.5 text-sm text-zinc-400">
        {stats.recorded === 0
          ? 'Nenhum registro neste ano.'
          : `${plural(stats.recorded, 'dia registrado', 'dias registrados')} de ${stats.days}${review.inProgress ? ', até hoje' : ''}`}
      </p>
      {stats.recorded > 0 && (
        <dl className="mt-4 grid grid-cols-2 gap-2">
          <Fact
            label="Dieta"
            value={formatRate(stats.diet.rate)}
            detail={`${plural(stats.diet.days, 'dia cumprido', 'dias cumpridos')}`}
          />
          <Fact
            label="Maior sequência"
            value={plural(dietStreak.length, 'dia', 'dias')}
            detail={dietStreak.length > 0 ? `na dieta, ${span(dietStreak)}` : 'na dieta'}
          />
          <Fact
            label="Exercício"
            value={plural(stats.exercise.days, 'dia', 'dias')}
            detail={
              topExercise
                ? `${formatHours(stats.exercise.minutes)} no total, mais ${topExercise.name.toLowerCase()}`
                : null
            }
          />
          <Fact
            label="Sono de 6 h ou mais"
            value={formatRate(stats.sleep.rate)}
            detail={
              stats.sleep.informed > 0 ? `de ${plural(stats.sleep.informed, 'noite', 'noites')}` : 'não informado'
            }
          />
          {stats.steps.total > 0 && (
            <Fact
              wide
              label="Passos"
              value={formatSteps(stats.steps.total)}
              detail={`Média de ${formatSteps(stats.steps.average)} por dia. Melhor dia: ${formatSteps(stats.steps.best.count)}, em ${formatDayMonth(stats.steps.best.date)}`}
            />
          )}
          {weight && (
            <Fact
              wide
              label="Peso"
              value={
                weight.count > 1
                  ? `${formatWeight(weight.first.weight)} → ${formatWeight(weight.last.weight)} kg`
                  : `${formatWeight(weight.last.weight)} kg`
              }
              detail={
                weight.count > 1
                  ? `${formatWeightChange(weight.change)} kg entre ${formatDayMonth(weight.first.date)} e ${formatDayMonth(weight.last.date)}`
                  : `Uma pesagem, em ${formatDayMonth(weight.last.date)}`
              }
            />
          )}
          {bestMonth ? (
            <>
              <Fact label="Melhor mês" value={capitalize(monthName(bestMonth.key))} detail="pela nota de rotina" />
              <Fact
                label="Mês mais difícil"
                value={capitalize(monthName(hardestMonth.key))}
                detail="pela nota de rotina"
              />
            </>
          ) : (
            <Fact
              wide
              label="Melhor mês"
              value="Ainda não dá para dizer"
              detail="Precisa de pelo menos dois meses fechados com metade dos dias registrados."
            />
          )}
          {index && (
            <Fact
              wide
              label="Índice de rotina"
              value={formatOneDecimal(index.end.value)}
              detail={
                index.change === null
                  ? `em ${monthLabel(index.end.key)}`
                  : `${formatChange(index.change)} desde ${monthLabel(index.start.key)}`
              }
            />
          )}
        </dl>
      )}
    </>
  );
}

// Histórico de longo prazo no relatório: mês a mês, ano contra ano e a retrospectiva do ano. As
// contas estão em lib/long-term.js e lib/retrospective.js. Não segue o período escolhido no topo: é
// sempre a série inteira.
export default function LongHistoryCard({ entries, today }) {
  const titleId = useId();
  const settings = useSettings();
  const { steps } = useSteps();
  const [view, setView] = useState('months');
  const data = useMemo(() => ({ entries, steps, settings, today }), [entries, steps, settings, today]);
  const months = useMemo(() => buildMonths(data), [data]);
  const series = useMemo(() => buildRoutineIndex(months), [months]);
  if (!months.length) return null;

  return (
    <Card aria-labelledby={titleId} data-long-history>
      <h3 id={titleId} className="font-bold text-zinc-100">
        Longo prazo
      </h3>
      <p className="mb-3 text-xs text-zinc-400">Todo o seu histórico, desde {monthLabel(months[0].key)}</p>
      <Segmented label="Visão do histórico" options={VIEWS} value={view} onChange={setView} />
      <div className="mt-4">
        {view === 'months' && <MonthsView months={months} />}
        {view === 'years' && <YearsView data={data} months={months} />}
        {view === 'review' && <ReviewView data={data} months={months} series={series} />}
      </div>
    </Card>
  );
}
