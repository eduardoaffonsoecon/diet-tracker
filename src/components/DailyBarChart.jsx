import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Bar, BarChart, LabelList, Rectangle, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { cx } from '../lib/cx.js';
import { formatDayMonth, formatFull, formatWeekdayName } from '../lib/dates.js';
import { CHART } from './theme.js';

// Mesmos valores dos outros gráficos do app (CHART, de theme.js): eixos em zinc-400, 11px.
const AXIS_TICK = { fill: CHART.axis, fontSize: 11 };
const DAY_WIDTH = 34;

// Trilha de cada dia (CHART.track, raio 6). Num dia sem registro ela fica tracejada,
// para não se confundir com um dia registrado sem o hábito (barra vazia).
function Track({ x, y, width, height, payload, className }) {
  if (payload?.recorded === false) {
    return (
      <Rectangle
        className={className}
        x={x + 0.5}
        y={y + 0.5}
        width={width - 1}
        height={height - 1}
        radius={6}
        fill="none"
        stroke="rgba(255,255,255,0.12)"
        strokeDasharray="3 3"
      />
    );
  }
  return <Rectangle className={className} x={x} y={y} width={width} height={height} radius={6} fill={CHART.track} />;
}

// "7", "8"… e o mês no dia 1º (e no primeiro dia do gráfico, para dar contexto).
const tickLabel = (d, index) => (d.endsWith('-01') || index === 0 ? formatDayMonth(d) : String(Number(d.slice(8))));

function ChartTooltip({ active, payload, describe, emptyLabel }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className={cx(CHART.tooltip, 'backdrop-blur-sm')}>
      <p className="font-semibold text-zinc-200">{formatFull(point.date)}</p>
      <p className="text-zinc-400">{point.recorded === false ? emptyLabel : describe(point)}</p>
    </div>
  );
}

// Gráfico de barras por dia, com rolagem horizontal quando há muitos dias.
// Abre já rolado até o dia mais recente; a borda esquerda esmaece enquanto há dias escondidos.
// Não há eixo Y (ele sumiria na rolagem): os valores aparecem em cima das barras (valueLabel)
// ou pela legenda de cores. Cada dia tem uma trilha, e os dias sem registro ficam só com ela.
// Para leitores de tela, o SVG fica oculto e uma tabela (sr-only) traz a data e o valor de cada dia.
// `reference` ({ value, color }): linha tracejada horizontal, como a meta de passos; `intro`: conteúdo
// entre o título e o gráfico; `emptyLabel`: texto dos dias sem dado.
export default function DailyBarChart({
  title,
  aside,
  valueHeader,
  data,
  dataKey,
  colorFor,
  describe,
  domain,
  valueLabel,
  defs,
  reference,
  intro,
  emptyLabel = 'Sem registro',
  children,
}) {
  const captionId = useId();
  const scrollRef = useRef(null);
  const [scroll, setScroll] = useState({ scrollable: false, atStart: true });
  const width = Math.max(data.length * DAY_WIDTH, 280);
  // O Recharts não desenha a trilha de valores null: no gráfico eles viram 0 (sem barra).
  const plotted = useMemo(() => data.map((d) => ({ ...d, plotValue: d[dataKey] ?? 0 })), [data, dataKey]);

  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const next = { scrollable: el.scrollWidth > el.clientWidth + 1, atStart: el.scrollLeft < 4 };
    setScroll((prev) => (prev.scrollable === next.scrollable && prev.atStart === next.atStart ? prev : next));
  }, []);

  // Ao montar (e quando muda o período), vai até o dia mais recente.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [data.length]);

  // Mede de novo quando muda a largura da área ou do gráfico (e na primeira observação).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [measure]);

  return (
    <figure>
      <figcaption id={captionId} className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="font-bold text-zinc-100">{title}</h3>
        {aside}
      </figcaption>
      {intro}
      {defs}
      {/* Rolável pelo teclado só quando há o que rolar. O conteúdo está na tabela abaixo. */}
      <div
        ref={scrollRef}
        onScroll={measure}
        tabIndex={scroll.scrollable ? 0 : undefined}
        role={scroll.scrollable ? 'group' : undefined}
        aria-labelledby={scroll.scrollable ? captionId : undefined}
        className={cx(
          'thin-scrollbar -mx-1 overflow-x-auto rounded-xl pb-1 outline-hidden focus-visible:ring-2 focus-visible:ring-gold-300/85',
          scroll.scrollable && !scroll.atStart && '[mask-image:linear-gradient(to_right,transparent,black_24px)]',
        )}
      >
        <div style={{ width, minWidth: '100%' }} aria-hidden className="motion-safe:animate-draw-up">
          <BarChart
            responsive
            accessibilityLayer={false}
            data={plotted}
            style={{ width: '100%', height: 168 }}
            margin={{ top: valueLabel ? 18 : 6, right: 4, bottom: 0, left: 4 }}
          >
            <XAxis
              dataKey="date"
              tickFormatter={tickLabel}
              tick={AXIS_TICK}
              axisLine={false}
              tickLine={false}
              interval={0}
              angle={0}
              textAnchor="middle"
              height={22}
            />
            <YAxis hide domain={domain} />
            <Tooltip
              cursor={{ fill: CHART.track, stroke: 'none' }}
              content={<ChartTooltip describe={describe} emptyLabel={emptyLabel} />}
              isAnimationActive={false}
            />
            <Bar
              dataKey="plotValue"
              radius={6}
              maxBarSize={22}
              background={Track}
              isAnimationActive={false}
              shape={(bar) => <Rectangle {...bar} fill={colorFor(bar.payload)} />}
            >
              {valueLabel && (
                <LabelList
                  dataKey="plotValue"
                  position="top"
                  formatter={valueLabel}
                  style={{ fill: CHART.axis, fontSize: 11, fontWeight: 600 }}
                />
              )}
            </Bar>
            {reference && (
              <ReferenceLine
                y={reference.value}
                stroke={reference.color}
                strokeOpacity={0.9}
                strokeWidth={1.5}
                strokeDasharray="5 4"
                ifOverflow="extendDomain"
              />
            )}
          </BarChart>
        </div>
      </div>
      {/* Num div sr-only: a <table> não encolhe a 1px e alargaria a página no celular. */}
      <div className="sr-only">
        <table>
          <thead>
            <tr>
              <th scope="col">Data</th>
              <th scope="col">{valueHeader ?? title}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.date}>
                <th scope="row">
                  {formatWeekdayName(d.date)}, {formatFull(d.date)}
                </th>
                <td>{d.recorded === false ? emptyLabel : describe(d)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {children}
    </figure>
  );
}
