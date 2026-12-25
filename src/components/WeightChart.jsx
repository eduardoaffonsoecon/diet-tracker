import { ArrowDownRight, ArrowRight, ArrowUpRight, Scale } from 'lucide-react';
import { useId, useMemo } from 'react';
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDayMonth, formatFull, formatWeekdayName, todayISO } from '../lib/dates.js';
import {
  MOVING_AVERAGE_DAYS,
  TREND_MIN_POINTS,
  dayTicks,
  formatWeight,
  formatWeightChange,
  fromDayNumber,
  hasWeight,
  weightAxis,
  weightReport,
} from '../lib/weight.js';
import { describeNextWeighIn } from '../lib/weighin.js';
import { cx } from '../lib/cx.js';
import CountUp from './CountUp.jsx';
import NextWeighIn from './NextWeighIn.jsx';
import { useSettings } from './settings-context.js';
import { BODY, CHART, tone } from './theme.js';
import { Card } from './ui.jsx';

// A linha de contexto (média móvel ou tendência) acompanha a linha do peso (platina): cinza médio
// e tracejado, sem competir com ela e distinta dela também sem cor. zinc-500, 4:1 sobre o cartão.
const AVERAGE_COLOR = '#71717a';
const AVERAGE_DASH = '5 4';
const AXIS_TICK = { fill: CHART.axis, fontSize: 11 };
// Linha de contexto conforme a cadência das pesagens do período (lib/weight.js):
// quase diárias, a média móvel de 7 dias; semanais ou espaçadas, a reta de tendência (quando há
// pesagens suficientes para uma).
const CONTEXT = {
  average: { key: 'average', label: `Média de ${MOVING_AVERAGE_DAYS} dias`, curve: 'monotone' },
  trend: { key: 'trend', label: 'Tendência', curve: 'linear' },
};
// Acima disso os pontos se sobrepõem no celular: fica só a linha (o ponto aparece no toque).
const MAX_DOTS = 20;

// O que falta para o ritmo aparecer (summary.paceNeeds).
const PACE_NEEDS = {
  period: 'em um período maior',
  count: `a partir da ${TREND_MIN_POINTS}ª pesagem`,
  span: 'a partir de 2 semanas',
};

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

function WeightTooltip({ active, payload, context }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className={cx(CHART.tooltip, 'backdrop-blur-sm')}>
      <p className="font-semibold text-zinc-200">{formatFull(point.date)}</p>
      <p className="mt-0.5 flex items-center gap-1.5 text-zinc-400">
        <Swatch color={tone(BODY.hex)} /> Peso:{' '}
        <span className="font-semibold tabular-nums text-zinc-200">{kg(point.weight)}</span>
      </p>
      {context && (
        <p className="flex items-center gap-1.5 text-zinc-400">
          <Swatch color={AVERAGE_COLOR} line /> {context.label}:{' '}
          <span className="font-semibold tabular-nums text-zinc-200">{kg(point[context.key])}</span>
        </p>
      )}
    </div>
  );
}

// Número do resumo: rótulo, valor em destaque (com a unidade menor) e um detalhe, à direita do
// valor ou, com `stacked`, na linha de baixo (textos que não cabem ao lado no celular).
// `spoken` troca o valor para leitores de tela (ex.: o travessão de "sem dados").
function Tile({ label, value, unit, detail, spoken, stacked = false }) {
  return (
    <div className="rounded-2xl bg-white/4 px-3 py-2.5">
      <dt className="text-xs font-medium text-zinc-400">{label}</dt>
      <dd className={cx('mt-0.5', !stacked && 'flex flex-wrap items-baseline justify-between gap-x-2')}>
        <span className="whitespace-nowrap text-lg font-bold tabular-nums text-zinc-100">
          <span aria-hidden={spoken ? true : undefined}>{value}</span>
          {spoken && <span className="sr-only">{spoken}</span>}
          {unit && <span className="ml-0.5 text-xs font-semibold text-zinc-400"> {unit}</span>}
        </span>{' '}
        <span className={cx('text-xs tabular-nums text-zinc-400', stacked && 'block')}>{detail}</span>
      </dd>
    </div>
  );
}

// Seção "Peso" do relatório: peso atual, variação desde a pesagem anterior, gráfico, variação no
// período, ritmo por semana, mínimo, máximo e a próxima pesagem. O gráfico se adapta à cadência
// das pesagens do período: quase diárias, a média móvel de 7 dias; semanais ou espaçadas, os
// pontos ligados e a reta de tendência. Não aparece quando o período não tem nenhuma pesagem.
export default function WeightChart({ entries, periodEntries, today = todayISO() }) {
  const titleId = useId();
  const captionId = useId();
  const { weighInDay } = useSettings();
  const { points, summary, cadence } = useMemo(() => weightReport(entries, periodEntries), [entries, periodEntries]);
  const next = useMemo(
    () =>
      describeNextWeighIn(
        today,
        weighInDay,
        entries.some((e) => e.date === today && hasWeight(e)),
      ),
    [entries, today, weighInDay],
  );
  if (!summary) return null;

  const { count, first, current, change, min, max, previous, sincePrevious, pace, paceNeeds } = summary;
  const hasLine = count > 1;
  const context = cadence.kind === 'daily' ? CONTEXT.average : pace !== null ? CONTEXT.trend : null;
  const Arrow = sincePrevious < 0 ? ArrowDownRight : sincePrevious > 0 ? ArrowUpRight : ArrowRight;
  const axis = hasLine ? weightAxis(points, context ? ['weight', context.key] : ['weight']) : null;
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

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-3xl font-extrabold tracking-tight text-zinc-50">
            <CountUp value={current.weight} decimals={1} fixed id="weight:current" />
            <span className="ml-1 text-base font-bold text-gold-200/70">kg</span>
          </p>
          <p className="text-xs text-zinc-400">Atual · {formatDayMonth(current.date)}</p>
        </div>
        <div className="text-right">
          {/* O número da semana para quem se pesa uma vez por semana: a variação desde a pesagem
              anterior, mesmo que ela seja de antes do período. */}
          <p className="inline-flex items-center gap-1 rounded-full bg-white/6 px-2.5 py-1 text-sm font-bold tabular-nums text-zinc-200">
            <span className="sr-only">Variação desde a pesagem anterior: </span>
            {previous ? (
              <>
                <Arrow size={16} strokeWidth={2.4} className="text-zinc-400" aria-hidden />
                {formatWeightChange(sincePrevious)} kg
              </>
            ) : (
              <>
                <span aria-hidden>—</span>
                <span className="sr-only">sem pesagem anterior para comparar</span>
              </>
            )}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            {previous ? `Desde a pesagem de ${formatDayMonth(previous.date)}` : 'Primeira pesagem'}
          </p>
        </div>
      </div>

      {hasLine ? (
        <figure className="mt-4">
          <figcaption id={captionId} className="sr-only">
            Gráfico do peso de {formatDayMonth(first.date)} a {formatDayMonth(current.date)}, de {kg(first.weight)} a{' '}
            {kg(current.weight)}
            {context === CONTEXT.average && `, com a ${context.label.toLowerCase()}`}
            {context === CONTEXT.trend && `, com a linha de tendência: ${formatWeightChange(pace)} kg por semana`}.
          </figcaption>
          {/* O gráfico é uma imagem nomeada pela legenda; os valores de cada pesagem estão na tabela. */}
          <div className="-mx-1 motion-safe:animate-draw-right" role="img" aria-labelledby={captionId}>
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
                content={<WeightTooltip context={context} />}
                isAnimationActive={false}
              />
              {context && (
                <Line
                  dataKey={context.key}
                  type={context.curve}
                  stroke={AVERAGE_COLOR}
                  strokeWidth={2}
                  strokeDasharray={AVERAGE_DASH}
                  strokeLinecap="round"
                  dot={false}
                  activeDot={false}
                  isAnimationActive={false}
                />
              )}
              <Line
                dataKey="weight"
                type="linear"
                stroke={tone(BODY.hex)}
                strokeWidth={2}
                strokeLinejoin="round"
                dot={
                  count <= MAX_DOTS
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
                  <th scope="col">Peso</th>
                  {context && <th scope="col">{context.label}</th>}
                </tr>
              </thead>
              <tbody>
                {points.map((point) => (
                  <tr key={point.date}>
                    <th scope="row">
                      {formatWeekdayName(point.date)}, {formatFull(point.date)}
                    </th>
                    <td>{kg(point.weight)}</td>
                    {context && <td>{kg(point[context.key])}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {context && (
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400" aria-hidden>
              <span className="flex items-center gap-1.5">
                <Swatch color={tone(BODY.hex)} /> Peso
              </span>
              <span className="flex items-center gap-1.5">
                <Swatch color={AVERAGE_COLOR} line /> {context.label}
              </span>
            </div>
          )}
        </figure>
      ) : (
        <p className="mt-4 text-balance rounded-2xl border border-dashed border-white/10 px-4 py-3 text-center text-xs text-zinc-400">
          Só uma pesagem no período.{' '}
          {previous ? 'Escolha um período maior para ver o gráfico.' : 'A evolução aparece a partir da próxima.'}
        </p>
      )}

      <dl className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(6.5rem,40%)),1fr))] gap-2">
        {hasLine ? (
          <Tile
            stacked
            label="No período"
            value={formatWeightChange(change)}
            unit="kg"
            detail={`desde ${formatDayMonth(first.date)}`}
          />
        ) : (
          <Tile stacked label="No período" value="—" spoken="sem outra pesagem para comparar" detail="só uma pesagem" />
        )}
        {pace !== null ? (
          <Tile stacked label="Ritmo" value={formatWeightChange(pace)} unit="kg" detail="por semana" />
        ) : (
          <Tile
            stacked
            label="Ritmo"
            value="—"
            spoken="ainda sem pesagens para calcular"
            detail={PACE_NEEDS[paceNeeds]}
          />
        )}
        <Tile label="Mínimo" value={formatWeight(min.weight)} unit="kg" detail={formatDayMonth(min.date)} />
        <Tile label="Máximo" value={formatWeight(max.weight)} unit="kg" detail={formatDayMonth(max.date)} />
      </dl>

      <p className="mt-3 flex items-center gap-2 px-1 text-xs text-zinc-400" data-next-weigh-in>
        <Scale size={14} strokeWidth={2.2} className={cx('shrink-0', BODY.text)} aria-hidden />
        <span>
          Próxima pesagem:{' '}
          <strong className="font-semibold text-zinc-200">
            <NextWeighIn next={next} />
          </strong>
        </span>
      </p>
    </Card>
  );
}
