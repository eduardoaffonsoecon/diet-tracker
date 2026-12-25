import { ChevronDown } from 'lucide-react';
import { useId, useMemo } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { cx } from '../lib/cx.js';
import {
  buildMonths,
  formatChange,
  formatOneDecimal,
  formatRate,
  formatSigned,
  monthLabel,
  monthShortLabel,
  shiftMonth,
} from '../lib/long-term.js';
import {
  INDEX_COMPONENTS,
  buildRoutineIndex,
  indexPoint,
  indexReadings,
  monthContributions,
} from '../lib/routine-index.js';
import { useSettings } from './settings-context.js';
import { useSteps } from './steps-context.js';
import { BRAND, CHART, tone } from './theme.js';
import CountUp from './CountUp.jsx';
import { Card } from './ui.jsx';

const AXIS_TICK = { fill: CHART.axis, fontSize: 11 };
// Meses mostrados no gráfico: os últimos dois anos.
const CHART_MONTHS = 24;

// Uma linha por mês de calendário: um mês sem índice entra com null, e a linha se interrompe ali.
function chartRows(series) {
  const last = series.latest.key;
  const rows = [];
  for (let key = series.points[0].key; key <= last; key = shiftMonth(key, 1)) {
    rows.push(indexPoint(series, key) ?? { key, index: null });
  }
  return rows.slice(-CHART_MONTHS);
}

// Marcas do eixo em números redondos, sempre passando pelo 100: no máximo cinco intervalos.
function axisTicks(values) {
  const min = Math.min(100, ...values);
  const max = Math.max(100, ...values);
  const step = [5, 10, 20, 25, 50, 100].find((size) => Math.ceil(max / size) - Math.floor(min / size) <= 5) ?? 200;
  const ticks = [];
  for (let tick = Math.floor(min / step) * step; tick < max + step; tick += step) ticks.push(tick);
  return ticks;
}

function IndexTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className={cx(CHART.tooltip, 'backdrop-blur-sm')}>
      <p className="font-semibold text-zinc-200">{monthLabel(point.key)}</p>
      {point.index === null ? (
        <p className="mt-0.5 text-zinc-400">Poucos registros: sem índice</p>
      ) : (
        <p className="mt-0.5 text-zinc-400">
          Índice: <span className="font-semibold tabular-nums text-zinc-200">{formatOneDecimal(point.index)}</span>
          {point.inProgress && ' (prévia)'}
        </p>
      )}
    </div>
  );
}

// Uma leitura (no mês, no ano, em 12 meses) ou por que ela ainda não existe.
function Reading({ label, reading }) {
  const missing =
    reading.reason === 'early'
      ? `a partir de ${monthShortLabel(reading.availableFrom)}`
      : `sem base em ${monthShortLabel(reading.against)}`;
  return (
    <div className="rounded-2xl bg-white/4 px-2.5 py-2.5 min-[22.5rem]:px-3">
      <dt className="text-xs font-medium text-zinc-400">{label}</dt>
      <dd className="mt-0.5">
        {reading.value === null ? (
          <span className="block text-xs leading-tight text-zinc-400">{missing}</span>
        ) : (
          <span className="whitespace-nowrap text-[0.9375rem] font-bold tabular-nums text-zinc-100 min-[22.5rem]:text-lg">
            {formatChange(reading.value)}
          </span>
        )}
      </dd>
    </div>
  );
}

// Índice de rotina no relatório: um número mensal em base 100, com as variações no mês, no ano e
// em 12 meses, o gráfico e a metodologia aberta. As contas estão em lib/routine-index.js. É sempre a
// série inteira, sem período, e não aparece enquanto nenhum mês tem registros suficientes.
export default function RoutineIndexCard({ entries, today }) {
  const titleId = useId();
  const settings = useSettings();
  const { steps } = useSteps();
  const series = useMemo(
    () => buildRoutineIndex(buildMonths({ entries, steps, settings, today })),
    [entries, steps, settings, today],
  );
  const { latest, base } = series;
  if (!latest || latest.index === null) return null;

  const readings = indexReadings(series);
  const contributions = monthContributions(series);
  const rows = chartRows(series);
  const points = rows.filter((row) => row.index !== null);
  const ticks = axisTicks(points.map((point) => point.index));
  const baseLabel =
    base.keys.length === 1
      ? monthShortLabel(base.keys[0])
      : `média de ${monthShortLabel(base.keys[0])} a ${monthShortLabel(base.keys.at(-1))}`;

  return (
    <Card aria-labelledby={titleId} data-routine-index>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 id={titleId} className="font-bold text-zinc-100">
          Índice de rotina
        </h3>
        <span className="text-right text-xs text-zinc-400">
          {monthLabel(latest.key)}
          {latest.inProgress && ' · prévia'}
        </span>
      </div>

      <p className="text-3xl font-extrabold tabular-nums tracking-tight text-zinc-50">
        <CountUp value={latest.index} decimals={1} fixed id="routine-index" />
      </p>
      <p className="text-xs text-zinc-400">
        Base 100 = {baseLabel}
        {base.provisional && ' (provisória)'}
      </p>

      {points.length > 1 && (
        <div
          role="img"
          aria-label={`Índice por mês: ${points
            .map((point) => `${monthShortLabel(point.key)}, ${formatOneDecimal(point.index)}`)
            .join('; ')}`}
          className="mt-3 motion-safe:animate-draw-right"
        >
          <LineChart
            responsive
            style={{ width: '100%', height: 160 }}
            data={rows}
            margin={{ top: 8, right: 12, bottom: 0, left: -18 }}
            accessibilityLayer={false}
          >
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis
              dataKey="key"
              tickFormatter={monthShortLabel}
              tick={AXIS_TICK}
              tickLine={false}
              axisLine={false}
              minTickGap={16}
            />
            <YAxis domain={[ticks[0], ticks.at(-1)]} ticks={ticks} tick={AXIS_TICK} tickLine={false} axisLine={false} />
            <ReferenceLine y={100} stroke={CHART.axis} strokeDasharray="4 4" />
            <Tooltip content={<IndexTooltip />} />
            <Line
              dataKey="index"
              type="linear"
              stroke={tone(BRAND.gold)}
              strokeWidth={2.5}
              dot={{ r: 3, fill: tone(BRAND.gold), strokeWidth: 0 }}
              activeDot={{ r: 5 }}
              isAnimationActive={false}
            />
          </LineChart>
        </div>
      )}

      <dl className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(4.5rem,28%)),1fr))] gap-2">
        <Reading label="No mês" reading={readings.month} />
        <Reading label="No ano" reading={readings.year} />
        <Reading label="12 meses" reading={readings.twelve} />
      </dl>

      <details className="group mt-3 border-t border-white/6 pt-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-zinc-300 [&::-webkit-details-marker]:hidden">
          Como é calculado
          <ChevronDown
            size={16}
            aria-hidden
            className="text-zinc-400 transition-transform group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <p className="text-xs leading-relaxed text-zinc-400">
          A nota do mês é a média ponderada dos percentuais abaixo; o índice é essa nota dividida pela do período-base,
          vezes 100. Mede a rotina, não o resultado: o peso corporal não entra. Meses com menos de 10 dias registrados,
          ou com menos da metade dos dias, ficam sem índice.
        </p>
        <ul className="mt-2 divide-y divide-white/6 text-sm">
          {INDEX_COMPONENTS.map(({ key, label, weight, measure }) => {
            const pull = contributions?.find((item) => item.key === key)?.points ?? null;
            return (
              <li key={key} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0 text-zinc-300">
                  {label} <span className="text-xs text-zinc-400">· vale {weight}%</span>
                  <span className="block text-xs text-zinc-400">{measure}</span>
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  <span className="block font-semibold text-zinc-100">{formatRate(latest.scores[key])}</span>
                  {pull !== null && <span className="block text-xs text-zinc-400">{formatSigned(pull)} no índice</span>}
                </span>
              </li>
            );
          })}
        </ul>
      </details>
    </Card>
  );
}
