import { ArrowDownRight, ArrowRight, ArrowUpRight, Ruler } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { cx } from '../lib/cx.js';
import { formatDayMonth, formatFull, formatWeekdayName } from '../lib/dates.js';
import { formatMeasure, formatMeasureChange, measureAxis, measureHistory, measureRecords } from '../lib/measures.js';
import { dayTicks, fromDayNumber } from '../lib/weight.js';
import { BODY, CHART, tone } from './theme.js';
import { Card } from './ui.jsx';

const AXIS_TICK = { fill: CHART.axis, fontSize: 11 };
const cm = (value) => `${formatMeasure(value)} cm`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function MeasureTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className={cx(CHART.tooltip, 'backdrop-blur-sm')}>
      <p className="font-semibold text-zinc-200">{formatFull(point.date)}</p>
      <p className="mt-0.5 flex items-center gap-1.5 text-zinc-400">
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tone(BODY.hex) }} /> {label}:{' '}
        <span className="font-semibold tabular-nums text-zinc-200">{cm(point.value)}</span>
      </p>
    </div>
  );
}

// Variação de uma medida desde um registro de referência: o número e de onde ele partiu.
function ChangeTile({ label, delta, from }) {
  return (
    <div className="rounded-2xl bg-white/4 px-3 py-2.5">
      <dt className="text-xs font-medium text-zinc-400">{label}</dt>
      <dd className="mt-0.5">
        {delta === null ? (
          <>
            <span className="text-lg font-bold text-zinc-100" aria-hidden>
              —
            </span>
            <span className="sr-only">sem outro registro para comparar</span>
            <span className="block text-xs text-zinc-400">só um registro</span>
          </>
        ) : (
          <>
            <span className="whitespace-nowrap text-lg font-bold tabular-nums text-zinc-100">
              {formatMeasureChange(delta)}
              <span className="ml-0.5 text-xs font-semibold text-zinc-400"> cm</span>
            </span>
            <span className="block text-xs tabular-nums text-zinc-400">
              era {formatMeasure(from.value)} em {formatDayMonth(from.date)}
            </span>
          </>
        )}
      </dd>
    </div>
  );
}

// Evolução de uma medida: os registros ligados por uma linha (como o peso em pesagens semanais).
function MeasureChart({ measure }) {
  const captionId = useId();
  const { points, first, latest, label } = measure;
  const axis = measureAxis(points);
  return (
    <figure className="mt-3" data-measure-chart>
      <figcaption id={captionId} className="sr-only">
        Gráfico de {label.toLowerCase()}: {points.length} registros de {formatDayMonth(first.date)} a{' '}
        {formatDayMonth(latest.date)}, de {cm(first.value)} a {cm(latest.value)}.
      </figcaption>
      {/* O gráfico é uma imagem nomeada pela legenda; os valores estão na tabela logo abaixo. */}
      <div className="-mx-1" role="img" aria-labelledby={captionId}>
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
            ticks={dayTicks(first.day, latest.day)}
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
            content={<MeasureTooltip label={label} />}
            isAnimationActive={false}
          />
          <Line
            dataKey="value"
            type="linear"
            stroke={tone(BODY.hex)}
            strokeWidth={2}
            strokeLinejoin="round"
            dot={
              points.length <= 20
                ? { r: 4, fill: tone(BODY.hex), stroke: 'var(--color-surface)', strokeWidth: 2 }
                : false
            }
            activeDot={{ r: 5, fill: tone(BODY.hex), stroke: 'var(--color-surface)', strokeWidth: 2 }}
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
              <th scope="col">{label}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.date}>
                <th scope="row">
                  {formatWeekdayName(point.date)}, {formatFull(point.date)}
                </th>
                <td>{cm(point.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

// Uma célula de variação da lista: "−1,5" ou um travessão quando não há com o que comparar.
function Delta({ value }) {
  return (
    <span className={cx('text-right tabular-nums', value === null ? 'text-zinc-400' : 'text-zinc-300')}>
      {value === null ? '—' : formatMeasureChange(value)}
    </span>
  );
}

// O que a linha de uma medida diz a um leitor de tela (a lista em colunas é só visual).
const spokenChange = (value) => (value === null ? 'sem registro para comparar' : `${formatMeasureChange(value)} cm`);
const spokenRow = (item) =>
  `${item.label}: ${cm(item.latest.value)}, desde o anterior: ${spokenChange(item.sincePrevious)}, desde o primeiro: ${spokenChange(item.sinceFirst)}`;

const GRID = 'grid grid-cols-[minmax(0,1fr)_3.75rem_3.5rem_3.5rem] items-center gap-x-1.5';

// Cartão "Medidas" do relatório: cada medida corporal ao longo do tempo. A lista traz o valor
// atual de todas e a variação desde o registro anterior e desde o primeiro; tocar em uma linha
// mostra o gráfico e os detalhes dela. Usa todos os registros, não só os do período escolhido.
// Não aparece enquanto não houver nenhuma medida.
export default function MeasuresCard({ entries }) {
  const titleId = useId();
  const history = useMemo(() => measureHistory(entries), [entries]);
  const days = useMemo(() => measureRecords(entries).length, [entries]);
  const [selectedKey, setSelectedKey] = useState(null);
  if (!history.length) return null;

  const measure = history.find((item) => item.key === selectedKey) ?? history[0];
  const { latest, previous, first, sincePrevious, sinceFirst } = measure;
  const Arrow = sincePrevious < 0 ? ArrowDownRight : sincePrevious > 0 ? ArrowUpRight : ArrowRight;

  return (
    <Card aria-labelledby={titleId} data-measures-card>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 id={titleId} className="flex items-center gap-2 font-bold text-zinc-100">
          <Ruler size={18} strokeWidth={2.2} className={BODY.text} aria-hidden />
          Medidas
        </h3>
        <span className="text-xs text-zinc-400">{plural(days, 'dia com medidas', 'dias com medidas')}</span>
      </div>

      <div data-measure-detail={measure.key}>
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-zinc-400">{measure.label}</p>
            <p className="mt-0.5 text-3xl font-extrabold tracking-tight text-zinc-50">
              {formatMeasure(latest.value)}
              <span className="ml-1 text-base font-bold text-gold-200/70">cm</span>
            </p>
            <p className="text-xs text-zinc-400">Atual · {formatDayMonth(latest.date)}</p>
          </div>
          <div className="text-right">
            <p className="inline-flex items-center gap-1 rounded-full bg-white/6 px-2.5 py-1 text-sm font-bold tabular-nums text-zinc-200">
              <span className="sr-only">Variação desde o registro anterior: </span>
              {previous ? (
                <>
                  <Arrow size={16} strokeWidth={2.4} className="text-zinc-400" aria-hidden />
                  {formatMeasureChange(sincePrevious)} cm
                </>
              ) : (
                <>
                  <span aria-hidden>—</span>
                  <span className="sr-only">sem registro anterior para comparar</span>
                </>
              )}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              {previous ? `Desde o registro de ${formatDayMonth(previous.date)}` : 'Primeiro registro'}
            </p>
          </div>
        </div>

        {measure.points.length > 1 ? (
          <MeasureChart measure={measure} />
        ) : (
          <p className="mt-4 text-balance rounded-2xl border border-dashed border-white/10 px-4 py-3 text-center text-xs text-zinc-400">
            Só um registro de {measure.label.toLowerCase()}. A evolução aparece a partir do próximo.
          </p>
        )}

        <dl className="mt-3 grid grid-cols-2 gap-2">
          <ChangeTile label="Desde o anterior" delta={sincePrevious} from={previous} />
          <ChangeTile label="Desde o primeiro" delta={sinceFirst} from={first} />
        </dl>
      </div>

      <div className="mt-4 border-t border-white/6 pt-3">
        <div className={cx(GRID, 'px-3 pb-1.5 text-[11px] font-semibold text-zinc-400')} aria-hidden>
          <span>Medida</span>
          <span className="text-right">Atual</span>
          <span className="text-right">Anterior</span>
          <span className="text-right">Primeiro</span>
        </div>
        <ul aria-label="Todas as medidas, em centímetros: atual e variação" className="space-y-1">
          {history.map((item) => {
            const selected = item.key === measure.key;
            return (
              <li key={item.key}>
                <button
                  type="button"
                  aria-pressed={selected}
                  aria-label={spokenRow(item)}
                  onClick={() => setSelectedKey(item.key)}
                  className={cx(
                    GRID,
                    'min-h-11 w-full rounded-xl px-3 py-2 text-left text-sm transition-colors motion-reduce:transition-none',
                    selected ? 'bg-white/8 ring-1 ring-inset ring-slate-300/25' : 'hover:bg-white/4',
                  )}
                >
                  <span className={cx('truncate font-semibold', selected ? 'text-zinc-50' : 'text-zinc-200')}>
                    {item.label}
                  </span>
                  <span className="text-right font-bold tabular-nums text-zinc-100">
                    {formatMeasure(item.latest.value)}
                  </span>
                  <Delta value={item.sincePrevious} />
                  <Delta value={item.sinceFirst} />
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 px-1 text-[11px] leading-snug text-zinc-400">
          Em centímetros: o valor atual e a variação desde o registro anterior e desde o primeiro. Toque em uma medida
          para ver o gráfico dela.
        </p>
      </div>
    </Card>
  );
}
