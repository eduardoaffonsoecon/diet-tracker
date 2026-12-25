import { useId, useMemo } from 'react';
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { cx } from '../lib/cx.js';
import { addDays, formatDayMonth, formatFull, formatWeekdayName, todayISO } from '../lib/dates.js';
import { heartAxis, heartChartData, peakPattern, summarizeHeart } from '../lib/heart.js';
import { dayTicks, fromDayNumber } from '../lib/weight.js';
import { useHeart } from './steps-context.js';
import { CHART, HEART, tone } from './theme.js';
import { Card } from './ui.jsx';

const COLOR = tone(HEART.hex);
const AXIS_TICK = { fill: CHART.axis, fontSize: 11 };
const MARK = { fill: COLOR, stroke: 'var(--color-surface)', strokeWidth: 2 };
// Acima disso os pontos se sobrepõem no celular: fica só a linha (o ponto aparece no toque).
const MAX_DOTS = 20;

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function HeartTooltip({ active, payload }) {
  const point = payload?.[0]?.payload;
  if (!active || !point || point.avg === null) return null;
  return (
    <div className={cx(CHART.tooltip, 'backdrop-blur-sm')}>
      <p className="font-semibold text-zinc-200">{formatFull(point.date)}</p>
      <p className="mt-0.5 flex items-center gap-1.5 text-zinc-400">
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: COLOR }} /> Média:{' '}
        <span className="font-semibold tabular-nums text-zinc-200">{point.avg} bpm</span>
      </p>
      <p className="tabular-nums text-zinc-400">
        De {point.min} a {point.max} bpm{point.maxAt && ` (pico às ${point.maxAt})`}
      </p>
    </div>
  );
}

function Tile({ label, value, when, className }) {
  return (
    <div className={cx('rounded-2xl bg-white/4 px-3 py-2.5', className)}>
      <dt className="text-xs font-medium text-zinc-400">{label}</dt>
      <dd className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="whitespace-nowrap text-lg font-bold tabular-nums text-zinc-100">
          {value}
          <span className="ml-0.5 text-xs font-semibold text-zinc-400"> bpm</span>
        </span>{' '}
        <span className="text-xs tabular-nums text-zinc-400">{when}</span>
      </dd>
    </div>
  );
}

// Batimentos do período (medidos pelo relógio, sincronizados pelo app Android): a média, a menor e a
// maior média diária, o maior pico (com o dia e a hora) e a linha dia a dia, interrompida nos dias sem medida. Só os números: nada aqui diz
// se um valor é bom ou ruim. Sem dado no período, não aparece. `range`: número de dias ou 'all'.
export default function HeartCard({ range, today = todayISO() }) {
  const titleId = useId();
  const captionId = useId();
  const heart = useHeart();
  const from = range === 'all' ? null : addDays(today, -(range - 1));
  const summary = useMemo(() => summarizeHeart(heart, from, today), [heart, from, today]);
  const points = useMemo(() => heartChartData(heart, from, today), [heart, from, today]);
  const pattern = useMemo(() => peakPattern(heart, from, today), [heart, from, today]);
  if (!summary) return null;

  const { days, average, lowest, highest, peak } = summary;
  const [first, last] = [points[0], points.at(-1)];
  const axis = heartAxis(points);
  const dot = ({ key, cx: x, cy: y, payload }) =>
    payload.avg !== null && (days <= MAX_DOTS || payload.alone) ? (
      <circle key={key} cx={x} cy={y} r={4} {...MARK} />
    ) : null;

  return (
    <Card aria-labelledby={titleId} data-heart-card>
      <div className="mb-3 flex items-center justify-between">
        <h3 id={titleId} className="font-bold text-zinc-100">
          Batimentos
        </h3>
        <span className="text-xs text-zinc-400">{plural(days, 'dia', 'dias')} com medida</span>
      </div>

      <p className="text-3xl font-extrabold tracking-tight tabular-nums text-zinc-50">
        {average}
        <span className="ml-1 text-base font-bold tracking-normal text-gold-200/70">bpm</span>
      </p>
      <p className="text-xs text-zinc-400">Média medida pelo relógio</p>

      {days > 1 && (
        <>
          <figure className="mt-4">
            <figcaption id={captionId} className="sr-only">
              Gráfico da média diária dos batimentos de {formatDayMonth(first.date)} a {formatDayMonth(last.date)},
              entre {lowest.avg} e {highest.avg} bpm.
            </figcaption>
            {/* O gráfico é uma imagem nomeada pela legenda; os valores de cada dia estão na tabela. */}
            <div className="-mx-1 motion-safe:animate-draw-right" role="img" aria-labelledby={captionId}>
              <LineChart
                responsive
                accessibilityLayer={false}
                data={points}
                style={{ width: '100%', height: 148 }}
                margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
              >
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis
                  dataKey="day"
                  type="number"
                  domain={['dataMin', 'dataMax']}
                  ticks={dayTicks(first.day, last.day)}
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
                  tick={AXIS_TICK}
                  axisLine={false}
                  tickLine={false}
                  width={30}
                />
                <Tooltip
                  cursor={{ stroke: CHART.cursor, strokeWidth: 1 }}
                  content={<HeartTooltip />}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="avg"
                  type="linear"
                  stroke={COLOR}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  dot={dot}
                  activeDot={{ r: 5, ...MARK }}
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
                    <th scope="col">Média</th>
                    <th scope="col">Mínima</th>
                    <th scope="col">Máxima</th>
                    <th scope="col">Hora do pico</th>
                  </tr>
                </thead>
                <tbody>
                  {points
                    .filter((point) => point.avg !== null)
                    .map((point) => (
                      <tr key={point.date}>
                        <th scope="row">
                          {formatWeekdayName(point.date)}, {formatFull(point.date)}
                        </th>
                        <td>{point.avg} bpm</td>
                        <td>{point.min} bpm</td>
                        <td>{point.max} bpm</td>
                        <td>{point.maxAt ?? 'sem informação'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </figure>
        </>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-2">
        {days > 1 && (
          <>
            <Tile label="Menor média" value={lowest.avg} when={formatDayMonth(lowest.date)} />
            <Tile label="Maior média" value={highest.avg} when={formatDayMonth(highest.date)} />
          </>
        )}
        <Tile
          label="Maior pico"
          value={peak.max}
          when={`${formatDayMonth(peak.date)}${peak.at ? ` às ${peak.at}` : ''}`}
          className="col-span-2"
        />
      </dl>
      {pattern && (
        <p className="mt-2.5 text-xs text-zinc-400" data-peak-pattern>
          O pico costuma vir {pattern.label}: {pattern.count} de {pattern.days} dias.
        </p>
      )}
    </Card>
  );
}
