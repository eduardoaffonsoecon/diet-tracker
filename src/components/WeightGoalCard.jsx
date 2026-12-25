import { CircleAlert, CircleCheck, Info, Pencil, Target, Trophy } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { cx } from '../lib/cx.js';
import { formatDayMonth, formatFull } from '../lib/dates.js';
import { dayNumber, dayTicks, formatWeight, fromDayNumber } from '../lib/weight.js';
import { GOAL_FIT_WINDOWS, goalChart, remainingLabel } from '../lib/weight-goal.js';
import GoalSheet from './GoalSheet.jsx';
import { GoalProgress } from './GoalSummary.jsx';
import { BODY, BRAND, BUTTON, CHART, tone } from './theme.js';
import { Card } from './ui.jsx';
import { useWeightGoal } from './use-weight-goal.js';

const kg = (value) => `${formatWeight(value)} kg`;

// Cores do gráfico: as pesagens e a previsão são o mesmo peso (platina; a previsão tracejada, com a
// faixa em volta); a tendência é a linha de contexto do gráfico de peso (cinza tracejado); a meta é
// dourada. Cada série também se distingue sem cor: pontos, traço e rótulo.
const TREND_COLOR = '#71717a';
const DASH = '5 4';
const AXIS_TICK = { fill: CHART.axis, fontSize: 11 };
const OUTER_OPACITY = 0.1;
const INNER_OPACITY = 0.14;
// Acima disso os pontos se sobrepõem no celular: fica só a linha.
const MAX_DOTS = 30;
// A partir daqui o eixo do tempo mostra meses ("mar/27") em vez de dias ("08/03").
const MONTH_TICKS_FROM_DAYS = 150;
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const monthTick = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;

function Swatch({ kind }) {
  if (kind === 'dot') return <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tone(BODY.hex) }} />;
  if (kind === 'band') {
    return (
      <svg width="14" height="10" className="shrink-0" aria-hidden focusable="false">
        <rect width="14" height="10" rx="2" fill={tone(BODY.hex)} opacity={OUTER_OPACITY + INNER_OPACITY} />
        <line x1="0" y1="5" x2="14" y2="5" stroke={tone(BODY.hex)} strokeWidth="2" strokeDasharray="4 2" />
      </svg>
    );
  }
  return (
    <svg width="14" height="2" className="shrink-0" aria-hidden focusable="false">
      <line
        x1="0"
        y1="1"
        x2="14"
        y2="1"
        stroke={kind === 'goal' ? tone(BRAND.gold) : TREND_COLOR}
        strokeWidth="2"
        strokeDasharray={kind === 'goal' ? undefined : '4 2'}
      />
    </svg>
  );
}

function GoalTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  const date = formatFull(point.date ?? fromDayNumber(point.day));
  if (typeof point.weight === 'number') {
    return (
      <div className={cx(CHART.tooltip, 'backdrop-blur-sm')}>
        <p className="font-semibold text-zinc-200">{date}</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-zinc-400">
          <Swatch kind="dot" /> Peso:{' '}
          <span className="font-semibold tabular-nums text-zinc-200">{kg(point.weight)}</span>
        </p>
      </div>
    );
  }
  if (!point.outer) return null;
  return (
    <div className={cx(CHART.tooltip, 'backdrop-blur-sm')}>
      <p className="font-semibold text-zinc-200">Previsão para {date}</p>
      <p className="mt-0.5 flex items-center gap-1.5 text-zinc-400">
        <Swatch kind="band" /> Entre{' '}
        <span className="font-semibold tabular-nums text-zinc-200">
          {formatWeight(point.outer[0])} e {kg(point.outer[1])}
        </span>
      </p>
      <p className="text-zinc-400">
        Centro da faixa: <span className="tabular-nums text-zinc-300">{kg(point.mid)}</span>
      </p>
    </div>
  );
}

const NOTE_STYLE = {
  good: { Icon: CircleCheck, className: 'text-teal-300' },
  warn: { Icon: CircleAlert, className: 'text-orange-300' },
  neutral: { Icon: Info, className: 'text-zinc-400' },
};

function Note({ tone, children }) {
  const { Icon, className } = NOTE_STYLE[tone];
  return (
    <li className="flex items-start gap-2 rounded-2xl bg-white/4 px-3 py-2.5 text-xs leading-snug text-zinc-300">
      <Icon size={15} strokeWidth={2.2} className={cx('mt-px shrink-0', className)} aria-hidden />
      <span>{children}</span>
    </li>
  );
}

// Gráfico da meta: as pesagens recentes, a reta de tendência, o caminho previsto com a faixa
// provável abrindo em leque, a linha da meta e as marcas de hoje e da data desejada.
function GoalChart({ chart, projection }) {
  const captionId = useId();
  const { target, eta, fit, direction } = projection;
  const { rows, x, y, todayDay, deadlineDay, projected } = chart;
  const history = rows.filter((row) => typeof row.weight === 'number');
  const forecast = rows.filter((row) => row.outer && row.day > todayDay);
  const span = x.to - x.from;
  const tick = (day) =>
    span >= MONTH_TICKS_FROM_DAYS ? monthTick(fromDayNumber(day)) : formatDayMonth(fromDayNumber(day));
  // O rótulo da meta fica do lado da linha em que o peso não passa: abaixo dela para quem quer
  // perder peso (as pesagens vêm de cima), acima para quem quer ganhar.
  const goalLabelPosition = direction > 0 ? 'insideBottomLeft' : 'insideTopLeft';
  const etaDay = eta ? dayNumber(eta.date) : null;
  const etaFrom = eta ? Math.max(dayNumber(eta.early), x.from) : null;
  const etaTo = eta ? Math.min(eta.late ? dayNumber(eta.late) : x.to, x.to) : null;
  // De que lado da linha vertical fica o texto (insideTopRight ancora o fim do texto na linha, ou
  // seja, o texto fica à esquerda dela). Com as duas marcas, cada texto aponta para longe da outra
  // linha, se couber (`room`: a largura do texto como fração do gráfico); senão, para o lado da
  // metade mais vazia.
  const share = (day) => (day - x.from) / span;
  const side = (day, other, room) => {
    const apart = other !== null && other !== day;
    if (apart && day < other && share(day) > room) return 'insideTopRight';
    if (apart && day > other && share(day) < 1 - room) return 'insideTopLeft';
    return share(day) > 0.5 ? 'insideTopRight' : 'insideTopLeft';
  };

  return (
    <figure className="mt-4" data-goal-chart>
      <figcaption id={captionId} className="sr-only">
        Gráfico da meta de peso: {history.length} {history.length === 1 ? 'pesagem' : 'pesagens'} desde{' '}
        {formatDayMonth(history[0].date)}, a linha da meta em {kg(target)}
        {projected &&
          ` e a previsão pelo ritmo ${fit.days >= GOAL_FIT_WINDOWS[0] - 7 ? 'das últimas semanas' : 'recente'}`}
        {eta && `, com a faixa provável de chegada destacada sobre a linha da meta`}.
      </figcaption>
      {/* O gráfico é uma imagem nomeada pela legenda; os valores estão na tabela logo abaixo. */}
      <div className="-mx-1 motion-safe:animate-draw-right" role="img" aria-labelledby={captionId}>
        <ComposedChart
          responsive
          accessibilityLayer={false}
          data={rows}
          style={{ width: '100%', height: 216 }}
          margin={{ top: 8, right: 10, bottom: 0, left: 0 }}
        >
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis
            dataKey="day"
            type="number"
            domain={[x.from, x.to]}
            ticks={dayTicks(x.from, x.to)}
            tickFormatter={tick}
            tick={AXIS_TICK}
            axisLine={{ stroke: CHART.axisLine }}
            tickLine={false}
            tickMargin={8}
            padding={{ left: 10, right: 10 }}
          />
          <YAxis
            domain={y.domain}
            ticks={y.ticks}
            tickFormatter={(value) => value.toLocaleString('pt-BR')}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            width={30}
          />
          <Tooltip
            cursor={{ stroke: CHART.cursor, strokeWidth: 1 }}
            content={<GoalTooltip />}
            isAnimationActive={false}
          />
          {projected && (
            <>
              <Area
                dataKey="outer"
                type="linear"
                stroke="none"
                fill={tone(BODY.hex)}
                fillOpacity={OUTER_OPACITY}
                activeDot={false}
                isAnimationActive={false}
              />
              <Area
                dataKey="inner"
                type="linear"
                stroke="none"
                fill={tone(BODY.hex)}
                fillOpacity={INNER_OPACITY}
                activeDot={false}
                isAnimationActive={false}
              />
            </>
          )}
          <ReferenceLine
            x={todayDay}
            stroke={CHART.cursor}
            strokeDasharray="2 3"
            label={{ value: 'hoje', position: side(todayDay, deadlineDay, 0.12), fill: CHART.axis, fontSize: 10 }}
          />
          {deadlineDay !== null && (
            <ReferenceLine
              x={deadlineDay}
              stroke={tone(BRAND.gold)}
              strokeOpacity={0.55}
              strokeDasharray="2 3"
              label={{
                value: `data desejada`,
                position: side(deadlineDay, todayDay, 0.3),
                fill: CHART.axis,
                fontSize: 10,
                dy: 13,
              }}
            />
          )}
          <ReferenceLine
            y={target}
            stroke={tone(BRAND.gold)}
            strokeWidth={1.5}
            label={{
              value: `meta ${formatWeight(target)}`,
              position: goalLabelPosition,
              fill: tone(BRAND.goldLight),
              fontSize: 11,
              fontWeight: 700,
            }}
          />
          {projected && (
            <Line
              dataKey="trend"
              type="linear"
              connectNulls
              stroke={TREND_COLOR}
              strokeWidth={2}
              strokeDasharray={DASH}
              strokeLinecap="round"
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
          )}
          {projected && (
            <Line
              dataKey="mid"
              type="linear"
              stroke={tone(BODY.hex)}
              strokeWidth={2}
              strokeDasharray={DASH}
              strokeLinecap="round"
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
          )}
          <Line
            dataKey="weight"
            type="linear"
            connectNulls
            stroke={tone(BODY.hex)}
            strokeWidth={2}
            strokeLinejoin="round"
            dot={
              history.length <= MAX_DOTS
                ? { r: 4, fill: tone(BODY.hex), stroke: 'var(--color-surface)', strokeWidth: 2 }
                : false
            }
            activeDot={{ r: 5, fill: tone(BODY.hex), stroke: 'var(--color-surface)', strokeWidth: 2 }}
            isAnimationActive={false}
          />
          {eta && etaTo > etaFrom && (
            <ReferenceLine
              segment={[
                { x: etaFrom, y: target },
                { x: etaTo, y: target },
              ]}
              stroke={tone(BRAND.gold)}
              strokeWidth={7}
              strokeOpacity={0.5}
              strokeLinecap="round"
            />
          )}
          {eta && etaDay <= x.to && (
            <ReferenceDot
              x={etaDay}
              y={target}
              r={5}
              fill={tone(BRAND.goldLight)}
              stroke="var(--color-surface)"
              strokeWidth={2}
            />
          )}
        </ComposedChart>
      </div>
      {/* Num div sr-only: a <table> não encolhe a 1px e alargaria a página no celular. */}
      <div className="sr-only">
        <table>
          <caption>Pesagens e previsão</caption>
          <thead>
            <tr>
              <th scope="col">Data</th>
              <th scope="col">Peso</th>
              <th scope="col">Faixa prevista</th>
            </tr>
          </thead>
          <tbody>
            {history.map((row) => (
              <tr key={row.day}>
                <th scope="row">{formatFull(row.date)}</th>
                <td>{kg(row.weight)}</td>
                <td />
              </tr>
            ))}
            {forecast
              .filter((_, index) => index % 4 === 3 || index === forecast.length - 1)
              .map((row) => (
                <tr key={row.day}>
                  <th scope="row">{formatFull(fromDayNumber(row.day))}</th>
                  <td />
                  <td>
                    entre {formatWeight(row.outer[0])} e {kg(row.outer[1])}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400" aria-hidden>
        <span className="flex items-center gap-1.5">
          <Swatch kind="dot" /> Pesagens
        </span>
        {projected && (
          <>
            <span className="flex items-center gap-1.5">
              <Swatch kind="trend" /> Tendência
            </span>
            <span className="flex items-center gap-1.5">
              <Swatch kind="band" /> Previsão e faixa provável
            </span>
          </>
        )}
        <span className="flex items-center gap-1.5">
          <Swatch kind="goal" /> Meta
        </span>
      </div>
    </figure>
  );
}

// De onde vem a previsão, em uma linha.
function basis(fit) {
  const weeks = Math.max(1, Math.round(fit.days / 7));
  return `Previsão pela tendência das ${fit.n} pesagens ${weeks === 1 ? 'da última semana' : `das últimas ${weeks} semanas`}. A faixa é de 80%, e a parte mais forte, de 50%.`;
}

// Cartão "Meta de peso" do relatório: a meta, o progresso desde o ponto de partida, a previsão de
// chegada pelo ritmo recente (com a faixa provável) e o gráfico. Usa todas as pesagens, não só as
// do período escolhido no relatório. Sem meta, convida a definir uma (quando já há pesagens).
export default function WeightGoalCard({ entries, today, onSettingsChange }) {
  const titleId = useId();
  const [editing, setEditing] = useState(false);
  const { goal, hasGoal, points, projection, messages } = useWeightGoal({ entries, today });
  const chart = useMemo(
    () => (hasGoal ? goalChart(projection, points, today) : null),
    [hasGoal, projection, points, today],
  );
  if (!onSettingsChange || (!hasGoal && !points.length)) return null;

  const save = (next) => {
    setEditing(false);
    onSettingsChange({ weightGoal: next });
  };
  const sheet = editing && (
    <GoalSheet goal={goal} points={points} today={today} onSave={save} onClose={() => setEditing(false)} />
  );

  if (!hasGoal) {
    return (
      <Card aria-labelledby={titleId} data-goal-card>
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gold-400/10 text-gold-300 ring-1 ring-inset ring-gold-400/15">
            <Target size={22} strokeWidth={2} aria-hidden />
          </span>
          <div className="min-w-0 flex-1 basis-24">
            <h3 id={titleId} className="font-bold text-zinc-100">
              Meta de peso
            </h3>
            <p className="text-xs leading-snug text-zinc-400">
              Diga aonde quer chegar e veja a previsão pelo seu ritmo.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className={cx(BUTTON.secondary, 'min-h-11 shrink-0 rounded-2xl px-4 text-sm font-bold transition-colors')}
          >
            Definir<span className="sr-only"> meta</span>
          </button>
        </div>
        {sheet}
      </Card>
    );
  }

  const { status, current, start, progress, fit, deadline } = projection;
  const reached = status === 'reached';
  const remaining = remainingLabel(projection);
  const showChart = chart && (chart.projected || chart.rows.filter((row) => typeof row.weight === 'number').length > 1);

  return (
    <Card highlight aria-labelledby={titleId} data-goal-card data-goal-status={status}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 id={titleId} className="flex items-center gap-2 font-bold text-zinc-100">
          <Target size={18} strokeWidth={2.2} className="text-gold-300" aria-hidden />
          Meta de peso
        </h3>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="relative inline-flex h-9 items-center gap-1.5 rounded-full bg-white/6 px-3 text-xs font-bold text-zinc-200 transition-colors before:absolute before:-inset-1 before:content-[''] hover:bg-white/10"
        >
          <Pencil size={13} strokeWidth={2.4} aria-hidden />
          Editar<span className="sr-only"> meta de peso</span>
        </button>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-3xl font-extrabold tracking-tight text-zinc-50">
            {formatWeight(goal.target)}
            <span className="ml-1 text-base font-bold text-gold-200/70">kg</span>
          </p>
          <p className="text-xs text-zinc-400">{deadline ? `Até ${formatFull(deadline.date)}` : 'Sem data definida'}</p>
        </div>
        {remaining && (
          <p
            className={cx(
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-bold tabular-nums',
              reached ? 'bg-gold-400/15 text-gold-200' : 'bg-white/6 text-zinc-200',
            )}
          >
            {reached && <Trophy size={15} strokeWidth={2.2} aria-hidden />}
            {remaining}
          </p>
        )}
      </div>

      {current && (
        <div className="mt-3">
          <GoalProgress value={progress} />
          <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs tabular-nums text-zinc-400">
            <span>
              Início: {kg(start.weight)}
              {start.date && ` · ${formatDayMonth(start.date)}`}
            </span>
            <span>
              Atual: <span className="font-semibold text-zinc-200">{kg(current.weight)}</span>
              {!reached && ` · ${Math.round(progress * 100)}% do caminho`}
            </span>
          </p>
        </div>
      )}

      <div className="mt-4 border-t border-white/6 pt-3" data-goal-forecast>
        <p className="text-balance text-[15px] font-bold leading-snug text-zinc-100">{messages.headline}</p>
        {messages.detail && <p className="mt-1 text-xs leading-snug text-zinc-400">{messages.detail}</p>}
      </div>

      {showChart && <GoalChart chart={chart} projection={projection} />}

      {messages.notes.length > 0 && (
        <ul className="mt-3 space-y-2" data-goal-notes>
          {messages.notes.map((note) => (
            <Note key={note.kind} tone={note.tone}>
              {note.text}
            </Note>
          ))}
        </ul>
      )}

      {chart?.projected && <p className="mt-3 px-1 text-[11px] leading-snug text-zinc-400">{basis(fit)}</p>}
      {sheet}
    </Card>
  );
}
