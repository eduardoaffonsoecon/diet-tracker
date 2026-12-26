// Monta as páginas A4 do PDF do(a) nutricionista a partir dos números de nutrition-report.js: a capa com
// o essencial, onde mais escapou, a rotina, as anotações e a tabela dos dias. Devolve as páginas de
// page.js, que viram o arquivo (writer.js) e a prévia na tela.
import { MARK_ACCENT, MARK_OFFSET_Y, MARK_SIZE, MARK_STROKES } from '../brand.js';
import { formatDayMonth, formatFull } from '../dates.js';
import { formatOneDecimal, formatPoints, formatSigned } from '../long-term.js';
import { formatMeasure, formatMeasureChange } from '../measures.js';
import { noteDate } from '../nutrition-report.js';
import { plural } from '../report-summary.js';
import { formatSteps } from '../steps.js';
import { formatWeight, formatWeightChange } from '../weight.js';
import {
  COLORS as C,
  LINE,
  bars,
  chartTitle,
  chips,
  columns,
  dayCalendar,
  dayMap,
  findings,
  legend,
  pairedBars,
  paragraph,
  stack,
  tile,
  weightChart,
} from './blocks.js';
import { PAGE_HEIGHT, PAGE_WIDTH, createPage } from './page.js';
import { fitText, wrapText } from './text.js';

export const PDF_TITLE = 'Relatório de alimentação e rotina';
const MARGIN = 40;
const WIDTH = PAGE_WIDTH - MARGIN * 2;
const GUTTER = 28;
const HALF = (WIDTH - GUTTER) / 2;
const TOP = 48;
const BOTTOM = PAGE_HEIGHT - 50;
const BAND = 148;
const BAND_GOLD = '#d9b23c';
const MAX_NOTES = 60;
const MAX_THEMES = 6;
const HALF_MAP_WEEKS = 17; // até aqui o mapa dos dias cabe em meia página

const days = (n) => plural(n, 'dia', 'dias');

// ---- Fluxo: põe os blocos na página e abre outra quando não cabe ----

function createFlow() {
  const pages = [createPage()];
  const flow = {
    pages,
    y: TOP,
    get page() {
      return pages.at(-1);
    },
    breakPage() {
      pages.push(createPage());
      flow.y = TOP;
    },
    // Abre página se `height` não couber no que resta desta.
    ensure(height) {
      if (flow.y + height > BOTTOM && flow.y > TOP) flow.breakPage();
    },
    gap(height) {
      if (flow.y > TOP) flow.y += height;
    },
    add(block) {
      flow.ensure(block.height);
      block.draw(flow.page, MARGIN, flow.y);
      flow.y += block.height;
    },
    // Dois blocos lado a lado; um sozinho fica na metade da esquerda.
    pair(left, right) {
      const height = Math.max(left?.height ?? 0, right?.height ?? 0);
      flow.ensure(height);
      left?.draw(flow.page, MARGIN, flow.y);
      right?.draw(flow.page, MARGIN + HALF + GUTTER, flow.y);
      flow.y += height;
    },
    // Título de seção, que nunca fica sozinho no pé da página: `next` é a altura do que vem logo depois.
    section(title, hint, next = 60) {
      const text = hint ? paragraph(hint, WIDTH, { size: 9, fill: C.soft }) : null;
      const height = 27 + (text ? text.height : 0) + 12;
      flow.gap(26);
      flow.ensure(height + next);
      flow.page.rect(MARGIN, flow.y, 22, 2.5, { radius: 1.2, fill: C.gold });
      flow.page.text(title, MARGIN, flow.y + 20, { size: 14, weight: 800, fill: C.ink });
      text?.draw(flow.page, MARGIN, flow.y + 26);
      flow.y += height;
    },
  };
  return flow;
}

// Em pares, na ordem: [a, b, c] vira (a, b) e (c, nada).
function pairs(flow, blocks, gap = 22) {
  const list = blocks.filter(Boolean);
  for (let i = 0; i < list.length; i += 2) {
    if (i) flow.gap(gap);
    flow.pair(list[i], list[i + 1]);
  }
}

const pairHeight = (blocks) =>
  Math.max(
    0,
    ...blocks
      .filter(Boolean)
      .slice(0, 2)
      .map((block) => block.height),
  );

const chart = (title, hint, blocks, width = HALF) => stack([chartTitle(title, hint, width), ...blocks], 9);

// ---- Capa ----

function drawMark(page, x, y, size) {
  const k = size / MARK_SIZE;
  for (const { points, width, accent } of MARK_STROKES) {
    page.polyline(
      points.map(([px, py]) => [x + px * k, y + (py + MARK_OFFSET_Y) * k]),
      { stroke: accent ? MARK_ACCENT : BAND_GOLD, width: width * k },
    );
  }
}

function drawCover(flow, report) {
  const { page } = flow;
  const { stats, period } = report;
  page.rect(0, 0, PAGE_WIDTH, BAND, { fill: C.black });
  drawMark(page, MARGIN - 7, 24, 34);
  page.text('ÁUREO', MARGIN + 30, 42, { size: 9, weight: 700, fill: BAND_GOLD, spacing: 2, middle: true });
  page.text(PDF_TITLE, MARGIN, 92, { size: 20, weight: 800, fill: C.white });
  page.text(period.fullLabel, MARGIN, 111, { size: 10.5, weight: 700, fill: '#e9e4d6' });
  page.text(
    `${stats.recorded} de ${days(period.days)} com registro · gerado em ${formatFull(report.generatedOn)}`,
    MARGIN,
    126,
    { size: 8.5, fill: '#a8a294' },
  );
  if (stats.diet.rate !== null) {
    const cx = PAGE_WIDTH - MARGIN - 44;
    const rate = Math.round(stats.diet.rate);
    page.circle(cx, 64, 38, { stroke: '#2f2b22', width: 8 });
    page.arc(cx, 64, 38, 0, rate / 100, { stroke: BAND_GOLD, width: 8 });
    page.text(`${rate}%`, cx, 64, { size: 19, weight: 800, fill: C.white, align: 'center', middle: true });
    page.text('dos dias na dieta', cx, 126, { size: 8.5, fill: '#e9e4d6', align: 'center' });
  }
  flow.y = BAND + 20;
}

function tilesOf({ stats, change, weight, heart, settings, cheats }) {
  const versus = (value) => (value ? `${value} vs. período anterior` : null);
  const goal = weight?.goal;
  return [
    weight && {
      label: 'Peso',
      value: formatWeight(weight.summary.current.weight),
      unit: 'kg',
      detail:
        weight.summary.count > 1
          ? `${formatWeightChange(weight.summary.change)} kg em ${weight.summary.count} pesagens`
          : `pesagem de ${formatDayMonth(weight.summary.current.date)}`,
      change: goal ? `meta ${formatWeight(goal.target)}` : null,
    },
    {
      label: 'Refeições livres',
      value: formatOneDecimal(cheats.avgPerWeek),
      unit: 'por semana',
      detail: `limite de ${settings.cheatLimit}`,
      change: `${cheats.count} no período`,
    },
    stats.sleep.informed > 0 && {
      label: 'Sono de 6 h ou mais',
      value: `${Math.round(stats.sleep.rate)}%`,
      unit: 'das noites',
      detail:
        versus(change?.sleep ? formatPoints(change.sleep) : null) ??
        `${stats.sleep.okDays} de ${stats.sleep.informed} informadas`,
    },
    {
      label: 'Exercício',
      value: formatOneDecimal(stats.exercise.perWeek ?? 0),
      unit: 'dias por semana',
      detail:
        versus(change?.exercise ? formatSigned(change.exercise) : null) ?? `${days(stats.exercise.days)} no período`,
    },
    stats.steps.average !== null && {
      label: 'Passos',
      value: formatSteps(stats.steps.average),
      unit: 'por dia',
      detail: stats.steps.goal ? `meta de ${formatSteps(stats.steps.goal)}` : null,
      change: stats.steps.goal ? `batida em ${stats.steps.atGoal} de ${stats.steps.days}` : null,
    },
    heart && {
      label: 'Batimentos',
      value: String(heart.average),
      unit: 'bpm em média',
      detail: `pico de ${heart.peak.max} em ${formatDayMonth(heart.peak.date)}`,
      change: heart.peak.at ? `às ${heart.peak.at}` : null,
    },
  ].filter(Boolean);
}

function addTiles(flow, tiles) {
  const gap = 8;
  const perRow = tiles.length === 4 ? 2 : 3;
  for (let i = 0; i < tiles.length; i += perRow) {
    const group = tiles.slice(i, i + perRow);
    const width = (WIDTH - gap * (group.length - 1)) / group.length;
    if (i) flow.y += gap;
    flow.ensure(66);
    group.forEach((item, n) => tile(item, width).draw(flow.page, MARGIN + n * (width + gap), flow.y));
    flow.y += 66;
  }
}

function addFindings(flow, { wins, slips }) {
  const gap = 12;
  const width = (WIDTH - gap) / 2;
  const left = findings(
    { title: 'O que foi bem', items: wins, color: C.gold, empty: 'Ainda há poucos registros para apontar um padrão.' },
    width,
  );
  const right = findings(
    { title: 'O que mais escapou', items: slips, color: C.rose, empty: 'Nada fora do combinado no período.' },
    width,
  );
  const height = Math.max(left.height, right.height);
  flow.gap(14);
  flow.ensure(height);
  left.draw(flow.page, MARGIN, flow.y, height);
  right.draw(flow.page, MARGIN + width + gap, flow.y, height);
  flow.y += height;
}

function addWeight(flow, { weight }) {
  if (!weight || weight.points.length < 2) return;
  const { first, current, change, count } = weight.summary;
  const block = weightChart(weight.points, WIDTH, { goal: weight.goal?.target ?? null });
  const parts = [
    `De ${formatWeight(first.weight)} para ${formatWeight(current.weight)} kg (${formatWeightChange(change)} kg) em ${count} pesagens`,
  ];
  if (weight.goal) parts.push(`meta de ${formatWeight(weight.goal.target)} kg`);
  flow.section('Peso', `${parts.join(' · ')}.`, block.height);
  flow.add(block);
}

// ---- Onde mais escapou ----

function missesChart({ misses }) {
  if (!misses.length) return null;
  return chart('O que mais ficou de fora', 'Da que mais escapou para a que menos escapou.', [
    bars(
      misses.map(({ label, missed, base, unit, rate }, i) => ({
        label,
        value: rate / 100,
        note: `${missed} de ${base} ${base === 1 ? unit.replace(/s$/, '') : unit}`,
        color: i === 0 ? C.rose : C.gray,
      })),
      HALF,
    ),
  ]);
}

function weekdayChart({ weekdays, worstWeekday, stats }) {
  if (stats.recorded === stats.diet.days || stats.recorded < 14) return null;
  return chart('Dias fora da dieta, por dia da semana', 'Quantos ficaram de fora, de quantos registrados.', [
    columns(
      weekdays.map((day) => ({
        label: day.short,
        value: day.missedRate,
        text: day.total ? `${day.missed}/${day.total}` : null,
        color: day === worstWeekday ? C.rose : C.gray,
        strong: day === worstWeekday,
      })),
      HALF,
      { height: 118, max: Math.max(50, ...weekdays.map((d) => d.missedRate ?? 0)), barWidth: 22 },
    ),
  ]);
}

function companionsChart({ companions }) {
  if (!companions.length) return null;
  const [{ offDays, keptDays }] = companions.toSorted((a, b) => b.offDays + b.keptDays - a.offDays - a.keptDays);
  return chart('O que veio junto dos dias difíceis', 'Mostra o que aconteceu no mesmo dia, não a causa.', [
    legend(
      [
        { color: C.rose, label: `fora da dieta (${offDays})` },
        { color: C.gold, label: `na dieta (${keptDays})` },
      ],
      HALF,
    ),
    pairedBars(companions, HALF),
  ]);
}

function calendarChart({ calendar, period }, width) {
  const daily = period.days <= 62;
  const title = daily ? 'O período, dia a dia' : 'O período inteiro, dia a dia';
  const block = daily ? dayCalendar(calendar, width) : dayMap(calendar, width);
  return chart(
    title,
    daily ? null : 'Uma semana por coluna, de domingo a sábado.',
    [
      block,
      legend(
        [
          { color: C.goldPale, label: 'na dieta' },
          { color: C.rose, label: 'fora' },
          { color: C.white, outline: C.gray, label: 'sem registro' },
          { color: C.ink, label: 'refeição livre', dot: true },
        ],
        width,
      ),
    ],
    width,
  );
}

function evolutionChart({ evolution }, width) {
  const { points, unit } = evolution;
  if (points.filter((p) => p.rate !== null).length < 2) return null;
  const known = points.filter((p) => p.rate !== null);
  const worst = known.reduce((a, b) => (b.rate < a.rate ? b : a));
  return chart(
    unit === 'week' ? 'Dieta, semana a semana' : 'Dieta, mês a mês',
    unit === 'week' ? 'Dias na dieta, em %. A data é o início da semana.' : 'Dias na dieta, em % dos registrados.',
    [
      columns(
        points.map((p) => ({
          label: p.label,
          value: p.rate,
          text: p.rate === null ? null : `${p.rate}%`,
          color: C.gold,
          strong: p === worst && known.some((other) => other.rate !== worst.rate),
        })),
        width,
        { height: 104, max: 100 },
      ),
    ],
    width,
  );
}

function cheatsChart({ cheats }) {
  if (!cheats.count) return null;
  const { shown, limit, weeks, foods } = cheats;
  const max = Math.max(limit + 1, ...shown.map((week) => week.cheats));
  const over = shown.some((week) => week.cheats > limit);
  return chart(
    'Refeições livres por semana',
    `${weeks.length > shown.length ? `As ${shown.length} semanas mais recentes. ` : ''}Linha tracejada: limite de ${limit}.`,
    [
      columns(
        shown.map((week) => ({
          label: formatDayMonth(week.weekStart),
          value: week.cheats,
          text: String(week.cheats),
          color: week.cheats > limit ? C.rose : C.gold,
          strong: week.cheats > limit,
        })),
        HALF,
        { height: 112, max, limit },
      ),
      over &&
        legend(
          [
            { color: C.gold, label: 'dentro do limite' },
            { color: C.rose, label: 'acima do limite' },
          ],
          HALF,
        ),
      foods.length > 0 && paragraph('O que mais apareceu', HALF, { size: 8, weight: 700, fill: C.soft }),
      foods.length > 0 &&
        chips(
          foods.map((food) => `${food.label} ${food.count}×`),
          HALF,
        ),
    ].filter(Boolean),
  );
}

// ---- Rotina e corpo ----

function sleepChart({ sleepBands, stats }) {
  const { informed } = stats.sleep;
  if (!informed) return null;
  return chart('Sono', `${plural(informed, 'noite informada', 'noites informadas')}.`, [
    bars(
      sleepBands.map((band) => ({
        label: { '< 6 h': 'Menos de 6 h', '6–8 h': 'De 6 a 8 h', '> 8 h': 'Mais de 8 h' }[band.label] ?? band.label,
        value: band.days / informed,
        note: plural(band.days, 'noite', 'noites'),
        color: band.ok ? C.gold : C.rose,
      })),
      HALF,
    ),
  ]);
}

function exerciseChart({ stats }) {
  const { types, days: count, avgMinutes } = stats.exercise;
  if (!count) return null;
  return chart('Exercício', `${days(count)}, com ${avgMinutes} min em média.`, [
    bars(
      types.slice(0, 5).map((type) => ({
        label: type.name,
        value: type.days / types[0].days,
        note: `${days(type.days)} · ${Math.round(type.minutes / type.days)} min`,
        color: C.gold,
      })),
      HALF,
    ),
  ]);
}

// Linhas "rótulo ... valor", com um fio entre elas.
function facts(title, hint, rows) {
  const step = 20;
  return chart(title, hint, [
    {
      height: rows.length * step,
      draw: (page, x, y) =>
        rows.forEach(([label, value, note], i) => {
          const middle = y + i * step + step / 2;
          if (i) page.line(x, y + i * step, x + HALF, y + i * step, { stroke: C.line, width: 0.7 });
          page.text(label, x, middle, { size: 9, fill: C.text, middle: true });
          const w = note
            ? page.text(note, x + HALF, middle, { size: 8, fill: C.soft, align: 'right', middle: true }) + 8
            : 0;
          page.text(value, x + HALF - w, middle, { size: 9, weight: 700, fill: C.ink, align: 'right', middle: true });
        }),
    },
  ]);
}

function measuresTable({ measures }) {
  if (!measures.length) return null;
  return facts(
    'Medidas',
    'A mais recente e a mudança no período.',
    measures.map((m) => [
      m.label,
      `${formatMeasure(m.latest.value)} cm`,
      m.sinceFirst === null ? formatDayMonth(m.latest.date) : `${formatMeasureChange(m.sinceFirst)} cm`,
    ]),
  );
}

// Tipos de exercício com o pico na tabela dos batimentos: os que mais se repetem.
const MAX_WORKOUTS = 3;

function heartTable({ heart }) {
  if (!heart) return null;
  const { average, lowest, highest, peak, pattern, typical, workouts } = heart;
  const rows = [
    ['Média do período', `${average} bpm`],
    ['Menor média de um dia', `${lowest.avg} bpm`, formatDayMonth(lowest.date)],
    ['Maior média de um dia', `${highest.avg} bpm`, formatDayMonth(highest.date)],
    ['Maior pico', `${peak.max} bpm`, `${formatDayMonth(peak.date)}${peak.at ? ` às ${peak.at}` : ''}`],
  ];
  if (pattern) rows.push(['O pico costuma vir', pattern.label, `${pattern.count} de ${days(pattern.days)}`]);
  if (typical?.busy) {
    const { hour, avg } = typical.busy;
    rows.push(['Hora que mais acelera', `${hour}h às ${hour + 1}h`, `média de ${avg} bpm`]);
  }
  for (const { label, count, average: mean, top } of workouts.slice(0, MAX_WORKOUTS)) {
    rows.push([`Pico médio: ${label}`, `${mean} bpm`, `${count === 1 ? '1 vez' : `${count} vezes`}, até ${top.max}`]);
  }
  return facts('Batimentos', `Medidos pelo relógio em ${days(heart.days)}.`, rows);
}

// ---- Anotações ----

function themeBlock(theme, max) {
  const barWidth = 150;
  const label = 190;
  const examples = theme.examples.map((note) =>
    paragraph(`“${fitText(note.text, 8.5, 500, (WIDTH - label) * 1.8)}” (${noteDate(note.date)})`, WIDTH - label, {
      size: 8.5,
      fill: C.soft,
      maxLines: 2,
    }),
  );
  const quotes = stack(examples, 3);
  return {
    height: Math.max(36, quotes.height) + 14,
    draw: (page, x, y) => {
      page.text(theme.label, x, y + 10, { size: 10, weight: 700, fill: C.ink });
      const total = Math.max(6, (barWidth * theme.count) / max);
      const off = (total * theme.offDiet) / theme.count;
      if (off > 0)
        page.rect(x, y + 16, off, 6, { radius: theme.offDiet === theme.count ? [0, 3, 3, 0] : 0, fill: C.rose });
      if (off < total) {
        const left = off > 0 ? off + 1.5 : 0;
        page.rect(x + left, y + 16, total - left, 6, { radius: [0, 3, 3, 0], fill: C.gold });
      }
      const detail = theme.offDiet
        ? ` · ${theme.offDiet} em ${theme.offDiet === 1 ? 'dia' : 'dias'} fora da dieta`
        : '';
      page.text(`${plural(theme.count, 'anotação', 'anotações')}${detail}`, x, y + 33, { size: 8, fill: C.soft });
      quotes.draw(page, x + label, y);
    },
  };
}

function addNotes(flow, { notes, themes }) {
  if (!notes.length) return;
  const shown = themes.slice(0, MAX_THEMES);
  if (shown.length) {
    const max = Math.max(...shown.map((theme) => theme.count));
    const blocks = shown.map((theme) => themeBlock(theme, max));
    flow.section(
      'O que se repete nas anotações',
      'Agrupado por palavras parecidas, no próprio celular. Serve para puxar a conversa.',
      blocks[0].height + 20,
    );
    flow.add(
      legend(
        [
          { color: C.rose, label: 'em dias fora da dieta' },
          { color: C.gold, label: 'em dias na dieta' },
        ],
        WIDTH,
      ),
    );
    flow.y += 9;
    for (const block of blocks) flow.add(block);
  }
  const recent = [...notes].reverse().slice(0, MAX_NOTES);
  const hint =
    notes.length > recent.length
      ? `As ${recent.length} mais recentes, de ${notes.length}.`
      : `${plural(notes.length, 'anotação', 'anotações')}, da mais recente para a mais antiga.`;
  flow.section('Anotações do período', hint, 40);
  const left = 78;
  for (const note of recent) {
    const text = paragraph(note.text, WIDTH - left, { size: 9 });
    const height = text.height + 9;
    flow.ensure(height);
    const { page, y } = flow;
    page.circle(MARGIN + 3, y + 5.8, 2.6, { fill: note.diet ? C.gold : C.rose });
    page.text(noteDate(note.date), MARGIN + 12, y + 9, { size: 8.5, weight: 700, fill: C.ink });
    if (!note.diet) page.text('fora da dieta', MARGIN + 12, y + 19, { size: 7, fill: C.soft });
    text.draw(page, MARGIN + left, y);
    flow.y += Math.max(height, note.diet ? 0 : 27);
  }
}

// ---- Tabela dos dias (ou dos meses) ----

function addTable(flow, title, hint, columnsList, rows) {
  const shown = columnsList.filter((col) => col.always || rows.some((r) => col.value(r)));
  const spare = WIDTH - shown.reduce((sum, col) => sum + col.width, 0);
  const grow = shown.reduce((sum, col) => sum + (col.grow ?? 0), 0);
  let x = MARGIN;
  const cols = shown.map((col) => {
    const width = col.width + (grow ? (spare * (col.grow ?? 0)) / grow : 0);
    const placed = { ...col, x, width };
    x += width;
    return placed;
  });
  const header = () => {
    const { page, y } = flow;
    page.rect(MARGIN - 6, y, WIDTH + 12, 18, { radius: 5, fill: C.tile });
    for (const col of cols) {
      const right = col.align === 'right';
      page.text(col.label, right ? col.x + col.width - 6 : col.x, y + 9, {
        size: 7.5,
        weight: 700,
        fill: C.soft,
        align: col.align,
        middle: true,
      });
    }
    flow.y += 21;
  };
  flow.section(title, hint, 60);
  header();
  rows.forEach((r, i) => {
    const cells = cols.map((col) => wrapText(col.value(r) || '–', 8, 500, col.width - 8, 2));
    const height = Math.max(...cells.map((lines) => lines.length)) * 8 * LINE + 5.5;
    if (flow.y + height > BOTTOM) {
      flow.breakPage();
      header();
    } else if (i) {
      flow.page.line(MARGIN, flow.y, MARGIN + WIDTH, flow.y, { stroke: C.line, width: 0.6 });
    }
    cols.forEach((col, c) => {
      const right = col.align === 'right';
      const color = col.dot?.(r);
      if (color) flow.page.circle(col.x + 3, flow.y + 8.4, 2.6, { fill: color });
      cells[c].forEach((line, n) =>
        flow.page.text(line, right ? col.x + col.width - 6 : col.x + (col.dot ? 11 : 0), flow.y + 11.4 + n * 8 * LINE, {
          size: 8,
          weight: col.strong ? 700 : 500,
          fill: cells[c][0] === '–' ? C.gray : col.strong ? C.ink : C.text,
          align: col.align,
        }),
      );
    });
    flow.y += height;
  });
}

function addDays(flow, { rows, months, settings }) {
  if (rows) {
    addTable(
      flow,
      'Dia a dia',
      null,
      [
        { label: 'Dia', width: 58, always: true, strong: true, value: (r) => noteDate(r.date) },
        {
          label: 'Dieta',
          width: 50,
          always: true,
          value: (r) => (r.recorded ? (r.diet ? 'Sim' : 'Não') : '–'),
          dot: (r) => (r.recorded ? (r.diet ? C.gold : C.rose) : null),
        },
        { label: 'Refeição livre', width: 90, grow: 3, value: (r) => r.cheat },
        { label: 'Exercício', width: 96, grow: 1, value: (r) => r.exercise },
        { label: 'Sono', width: 44, value: (r) => r.sleep },
        { label: 'Passos', width: 46, align: 'right', value: (r) => r.steps },
        { label: 'Peso', width: 42, align: 'right', value: (r) => r.weight },
      ],
      [...rows].reverse(),
    );
    return;
  }
  const rate = (value) => (value === null ? '' : `${Math.round(value)}%`);
  addTable(
    flow,
    'Mês a mês',
    `Refeições livres e exercício em média por semana. Limite de refeições livres: ${settings.cheatLimit} por semana.`,
    [
      { label: 'Mês', width: 60, grow: 1, always: true, strong: true, value: (r) => r.label },
      { label: 'Registros', width: 58, align: 'right', always: true, value: ({ stats }) => days(stats.recorded) },
      { label: 'Na dieta', width: 58, align: 'right', always: true, value: ({ stats }) => rate(stats.diet.rate) },
      {
        label: 'Ref. livres',
        width: 62,
        align: 'right',
        always: true,
        value: ({ stats }) => formatOneDecimal(stats.cheats.perWeek),
      },
      { label: 'Sono 6 h+', width: 62, align: 'right', value: ({ stats }) => rate(stats.sleep.rate) },
      { label: 'Exercício', width: 58, align: 'right', value: ({ stats }) => formatOneDecimal(stats.exercise.perWeek) },
      {
        label: 'Passos',
        width: 56,
        align: 'right',
        value: ({ stats }) => (stats.steps.average === null ? '' : formatSteps(stats.steps.average)),
      },
      {
        label: 'Peso médio',
        width: 62,
        align: 'right',
        value: ({ stats }) => (stats.weight ? formatWeight(stats.weight.average) : ''),
      },
    ],
    [...months].reverse(),
  );
}

// ---- Documento ----

function addFooters(pages, { period }) {
  const label = `${PDF_TITLE} · ${formatFull(period.from)} a ${formatFull(period.to)}`;
  pages.forEach((page, i) => {
    const y = PAGE_HEIGHT - 26;
    page.line(MARGIN, y - 12, PAGE_WIDTH - MARGIN, y - 12, { stroke: C.line, width: 0.6 });
    const w = page.text('Áureo', MARGIN, y, { size: 7.5, weight: 800, fill: C.goldText });
    page.text(label, MARGIN + w + 8, y, { size: 7.5, fill: C.soft });
    page.text(`${i + 1} de ${pages.length}`, PAGE_WIDTH - MARGIN, y, {
      size: 7.5,
      weight: 700,
      fill: C.soft,
      align: 'right',
    });
  });
}

export function buildNutritionPages(report) {
  const flow = createFlow();
  drawCover(flow, report);
  addTiles(flow, tilesOf(report));
  addFindings(flow, report);
  addWeight(flow, report);

  const start = [missesChart(report), weekdayChart(report)];
  flow.section('Onde mais escapou', 'Contado só sobre os dias com registro.', pairHeight(start));
  if (report.calendar.length <= HALF_MAP_WEEKS) {
    const rest = [
      companionsChart(report),
      calendarChart(report, HALF),
      evolutionChart(report, HALF),
      cheatsChart(report),
    ];
    pairs(flow, [...start, ...rest]);
  } else {
    // Muitas semanas: o mapa e a evolução pedem a largura inteira.
    pairs(flow, start);
    flow.gap(22);
    flow.add(calendarChart(report, WIDTH));
    flow.gap(22);
    pairs(flow, [companionsChart(report), cheatsChart(report)]);
    const evolution = evolutionChart(report, WIDTH);
    if (evolution) {
      flow.gap(22);
      flow.add(evolution);
    }
  }

  const routine = [sleepChart(report), exerciseChart(report), measuresTable(report), heartTable(report)].filter(
    Boolean,
  );
  if (routine.length) {
    flow.section('Rotina e corpo', null, pairHeight(routine));
    pairs(flow, routine);
  }
  addNotes(flow, report);
  addDays(flow, report);

  const closing = paragraph(
    'Registros feitos pela própria pessoa no Áureo. Passos e batimentos vêm do celular e do relógio e não são medida clínica.',
    WIDTH,
    { size: 7.5, fill: C.soft },
  );
  flow.gap(12);
  flow.add(closing);
  addFooters(flow.pages, report);
  return flow.pages;
}
