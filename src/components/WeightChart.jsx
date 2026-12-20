import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react';
import { useId, useMemo } from 'react';
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDayMonth, formatFull, formatWeekdayName } from '../lib/dates.js';
import {
  MOVING_AVERAGE_DAYS,
  dayTicks,
  formatWeight,
  formatWeightChange,
  fromDayNumber,
  weightAxis,
  weightReport,
} from '../lib/weight.js';
import { cx } from '../lib/cx.js';
import { BODY, CHART, SURFACE } from './theme.js';
import { Card } from './ui.jsx';

// A média móvel é contexto para a linha do peso (platina): cinza médio e tracejado, sem competir
// com ela e distinto dela também sem cor. zinc-500, 4:1 sobre o cartão.
const AVERAGE_COLOR = '#71717a';
const AVERAGE_DASH = '5 4';
const AXIS_TICK = { fill: CHART.axis, fontSize: 11 };
const AVERAGE_LABEL = `Média de ${MOVING_AVERAGE_DAYS} dias`;
// Acima disso os pontos se sobrepõem no celular: fica só a linha (o ponto aparece no toque).
const MAX_DOTS = 20;

const kg = (value) => `${formatWeight(value)} kg`;

function Swatch({ color, line }) {
  return line ? (
    <svg width="14" height="2" className="shrink-0" aria-hidden focusable="false">
      <line x1="0" y1="1" x2="14" y2="1" stroke={color} strokeWidth="2" strokeDasharray="4 2" />
    </svg>
  ) : (
    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
  );
}

function WeightTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className={cx(CHART.tooltip, 'backdrop-blur-sm')}>
      <p className="font-semibold text-zinc-200">{formatFull(point.date)}</p>
      <p className="mt-0.5 flex items-center gap-1.5 text-zinc-400">
        <Swatch color={BODY.hex} /> Peso:{' '}
        <span className="font-semibold tabular-nums text-zinc-200">{kg(point.weight)}</span>
      </p>
      <p className="flex items-center gap-1.5 text-zinc-400">
        <Swatch color={AVERAGE_COLOR} line /> {AVERAGE_LABEL}:{' '}
        <span className="font-semibold tabular-nums text-zinc-200">{kg(point.average)}</span>
      </p>
    </div>
  );
}

function ExtremeTile({ label, point }) {
  return (
    <div className="rounded-2xl bg-white/4 px-3 py-2.5">
      <dt className="text-xs font-medium text-zinc-400">{label}</dt>
      <dd className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="whitespace-nowrap text-lg font-bold tabular-nums text-zinc-100">
          {formatWeight(point.weight)}
          <span className="ml-0.5 text-xs font-semibold text-zinc-400"> kg</span>
        </span>
        <span className="text-xs tabular-nums text-zinc-400">{formatDayMonth(point.date)}</span>
      </dd>
    </div>
  );
}

// Seção "Peso" do relatório: peso atual, variação, gráfico com a média móvel, mínimo e máximo.
// Não aparece quando o período não tem nenhuma pesagem.
export default function WeightChart({ entries, periodEntries }) {
  const titleId = useId();
  const captionId = useId();
  const { points, summary } = useMemo(() => weightReport(entries, periodEntries), [entries, periodEntries]);
  if (!summary) return null;

  const { count, first, current, change, min, max } = summary;
  const hasLine = count > 1;
  const Arrow = change < 0 ? ArrowDownRight : change > 0 ? ArrowUpRight : ArrowRight;
  const axis = hasLine ? weightAxis(points) : null;
  const ticks = hasLine ? dayTicks(first.day, current.day) : [];

  return (
    <Card aria-labelledby={titleId}>
      <div className="mb-3 flex items-center justify-between">
        <h3 id={titleId} className="font-bold text-zinc-100">
          Peso
        </h3>
        <span className="text-xs text-zinc-400">
          {count} {count === 1 ? 'pesagem' : 'pesagens'} no período
        </span>
      </div>

      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-3xl font-extrabold tracking-tight text-zinc-50">
            {formatWeight(current.weight)}
            <span className="ml-1 text-base font-bold text-gold-200/70">kg</span>
          </p>
          <p className="text-xs text-zinc-400">Atual · {formatDayMonth(current.date)}</p>
        </div>
        <div className="text-right">
          <p className="inline-flex items-center gap-1 rounded-full bg-white/6 px-2.5 py-1 text-sm font-bold tabular-nums text-zinc-200">
            <span className="sr-only">Variação no período: </span>
            {hasLine ? (
              <>
                <Arrow size={16} strokeWidth={2.4} className="text-zinc-400" aria-hidden />
                {formatWeightChange(change)} kg
              </>
            ) : (
              <>
                <span aria-hidden>—</span>
                <span className="sr-only">sem outra pesagem para comparar</span>
              </>
            )}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            {hasLine ? `Variação desde ${formatDayMonth(first.date)}` : 'Variação no período'}
          </p>
        </div>
      </div>

      {hasLine ? (
        <figure className="mt-4">
          <figcaption id={captionId} className="sr-only">
            Gráfico do peso de {formatDayMonth(first.date)} a {formatDayMonth(current.date)}, de {kg(first.weight)} a{' '}
            {kg(current.weight)}, com a {AVERAGE_LABEL.toLowerCase()}.
          </figcaption>
          {/* O gráfico é uma imagem nomeada pela legenda; os valores de cada pesagem estão na tabela. */}
          <div className="-mx-1" role="img" aria-labelledby={captionId}>
            <LineChart
              responsive
              accessibilityLayer={false}
              data={points}
              style={{ width: '100%', height: 184 }}
              margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
            >
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis
                dataKey="day"
                type="number"
                domain={['dataMin', 'dataMax']}
                ticks={ticks}
                tickFormatter={(day) => formatDayMonth(fromDayNumber(day))}
                tick={AXIS_TICK}
                axisLine={{ stroke: CHART.axisLine }}
                tickLine={false}
                tickMargin={8}
                padding={{ left: 12, right: 12 }}
              />
              <YAxis
                domain={axis.domain}
                ticks={axis.ticks}
                tickFormatter={(value) => value.toLocaleString('pt-BR')}
                tick={AXIS_TICK}
                axisLine={false}
                tickLine={false}
                width={30}
              />
              <Tooltip
                cursor={{ stroke: CHART.cursor, strokeWidth: 1 }}
                content={<WeightTooltip />}
                isAnimationActive={false}
              />
              <Line
                dataKey="average"
                type="monotone"
                stroke={AVERAGE_COLOR}
                strokeWidth={2}
                strokeDasharray={AVERAGE_DASH}
                strokeLinecap="round"
                dot={false}
                activeDot={false}
                isAnimationActive={false}
              />
              <Line
                dataKey="weight"
                type="linear"
                stroke={BODY.hex}
                strokeWidth={2}
                strokeLinejoin="round"
                dot={count <= MAX_DOTS ? { r: 4, fill: BODY.hex, stroke: SURFACE.card, strokeWidth: 2 } : false}
                activeDot={{ r: 5, fill: BODY.hex, stroke: SURFACE.card, strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </LineChart>
          </div>
          {/* Num div sr-only: a <table> não encolhe a 1px e alargaria a página no celular. */}
          <div className="sr-only">
            <table>
              <thead>
                <tr>
                  <th scope="col">Data</th>
                  <th scope="col">Peso</th>
                  <th scope="col">{AVERAGE_LABEL}</th>
                </tr>
              </thead>
              <tbody>
                {points.map((point) => (
                  <tr key={point.date}>
                    <th scope="row">
                      {formatWeekdayName(point.date)}, {formatFull(point.date)}
                    </th>
                    <td>{kg(point.weight)}</td>
                    <td>{kg(point.average)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400" aria-hidden>
            <span className="flex items-center gap-1.5">
              <Swatch color={BODY.hex} /> Peso
            </span>
            <span className="flex items-center gap-1.5">
              <Swatch color={AVERAGE_COLOR} line /> {AVERAGE_LABEL}
            </span>
          </div>
        </figure>
      ) : (
        <p className="mt-4 text-balance rounded-2xl border border-dashed border-white/10 px-4 py-3 text-center text-xs text-zinc-400">
          Só uma pesagem no período. Registre o peso em outros dias para ver a evolução.
        </p>
      )}

      <dl className="mt-3 grid grid-cols-2 gap-2">
        <ExtremeTile label="Mínimo" point={min} />
        <ExtremeTile label="Máximo" point={max} />
      </dl>
    </Card>
  );
}
