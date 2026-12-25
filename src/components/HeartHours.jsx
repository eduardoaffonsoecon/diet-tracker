import { Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceDot, Tooltip, XAxis, YAxis } from 'recharts';
import { hoursAxis, minutesOf } from '../lib/heart-day.js';
import { CHART, HABITS, HEART, tone } from './theme.js';

const COLOR = tone(HEART.hex);
const PEAK = 'var(--color-gold-300)';
const EXERCISE = tone(HABITS.exercise.hex);
const AXIS_TICK = { fill: CHART.axis, fontSize: 11 };
const RING = { stroke: 'var(--color-surface)', strokeWidth: 2 };

const span = (hour) => `${hour}h às ${hour + 1}h`;

function HourTooltip({ active, payload }) {
  const point = payload?.[0]?.payload;
  if (!active || !point?.range) return null;
  return (
    <div className={CHART.tooltip}>
      <p className="font-semibold text-zinc-200">{span(point.hour)}</p>
      <p className="mt-0.5 tabular-nums text-zinc-400">
        Média: <span className="font-semibold text-zinc-200">{point.avg} bpm</span>
      </p>
      <p className="tabular-nums text-zinc-400">
        De {point.range[0]} a {point.range[1]} bpm
      </p>
    </div>
  );
}

// Os batimentos hora a hora: a barra vai da mínima à máxima da hora, e a linha passa pela média. As faixas ao
// fundo são os exercícios, no horário deles, e o ponto dourado, o pico do dia. `hours`: lib/heart-day.js.
export default function HeartHours({ hours, workouts = [], peak = null, caption }) {
  const axis = hoursAxis(hours);
  const data = hours.map((value, hour) => ({
    hour,
    x: hour + 0.5,
    avg: value?.avg ?? null,
    range: value ? [value.min, value.max] : null,
  }));
  return (
    <figure>
      <figcaption className="sr-only">{caption}</figcaption>
      <div className="-mx-1" role="img" aria-label={caption}>
        <ComposedChart
          responsive
          accessibilityLayer={false}
          data={data}
          style={{ width: '100%', height: 176 }}
          margin={{ top: 20, right: 10, bottom: 0, left: 0 }}
        >
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          {workouts.map(({ at, minutes }) => (
            <ReferenceArea
              key={at}
              x1={minutesOf(at) / 60}
              x2={Math.min(24, (minutesOf(at) + Math.max(minutes, 12)) / 60)}
              fill={EXERCISE}
              fillOpacity={0.22}
              radius={4}
            />
          ))}
          <XAxis
            dataKey="x"
            type="number"
            domain={[0, 24]}
            ticks={[0, 6, 12, 18, 24]}
            tickFormatter={(hour) => `${hour}h`}
            tick={AXIS_TICK}
            axisLine={{ stroke: CHART.axisLine }}
            tickLine={false}
            tickMargin={8}
          />
          <YAxis
            domain={axis.domain}
            ticks={axis.ticks}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            width={30}
          />
          <Tooltip cursor={false} content={<HourTooltip />} isAnimationActive={false} />
          <Bar dataKey="range" barSize={7} radius={4} fill={COLOR} fillOpacity={0.4} isAnimationActive={false} />
          <Line
            dataKey="avg"
            type="monotone"
            stroke={COLOR}
            strokeWidth={2}
            strokeLinecap="round"
            dot={false}
            activeDot={{ r: 4, fill: COLOR, ...RING }}
            isAnimationActive={false}
          />
          {peak?.at && (
            <ReferenceDot
              x={minutesOf(peak.at) / 60}
              y={peak.max}
              r={5}
              fill={PEAK}
              {...RING}
              label={{ value: peak.max, position: 'top', offset: 8, className: 'fill-zinc-100 text-xs font-bold' }}
            />
          )}
        </ComposedChart>
      </div>
      <ul aria-hidden className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
        <li className="flex items-center gap-1.5">
          <span className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: COLOR }} /> Média da hora
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-3 w-1.5 rounded-full opacity-40" style={{ backgroundColor: COLOR }} /> Da mínima à máxima
        </li>
        {workouts.length > 0 && (
          <li className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm opacity-30" style={{ backgroundColor: EXERCISE }} /> Exercício
          </li>
        )}
        {peak?.at && (
          <li className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: PEAK }} /> Pico
          </li>
        )}
      </ul>
      {/* Num div sr-only: a <table> não encolhe a 1px e alargaria a página no celular. */}
      <div className="sr-only">
        <table>
          <thead>
            <tr>
              <th scope="col">Hora</th>
              <th scope="col">Média</th>
              <th scope="col">Mínima</th>
              <th scope="col">Máxima</th>
            </tr>
          </thead>
          <tbody>
            {data
              .filter(({ range }) => range)
              .map(({ hour, avg, range }) => (
                <tr key={hour}>
                  <th scope="row">{span(hour)}</th>
                  <td>{avg} bpm</td>
                  <td>{range[0]} bpm</td>
                  <td>{range[1]} bpm</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
