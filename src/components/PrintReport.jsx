import { ArrowLeft, Printer } from 'lucide-react';
import { useEffect, useEffectEvent, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../lib/cx.js';
import { formatDayMonth } from '../lib/dates.js';
import { formatMeasure, formatMeasureChange } from '../lib/measures.js';
import { formatDecimal, formatInteger, generatedLabel, plural } from '../lib/report-summary.js';
import { formatSteps } from '../lib/steps.js';
import { formatWeight, formatWeightChange } from '../lib/weight.js';
import { BUTTON, HABITS } from './theme.js';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

// Na impressão, só esta página: o app (#root, avisos e diálogos) some e o fundo fica branco.
// Fica num <style> do próprio componente, então só vale enquanto a versão para imprimir está aberta.
const PRINT_CSS = `
@media print {
  @page { size: A4 portrait; margin: 14mm 12mm; }
  html, body { background: #fff !important; color-scheme: light; }
  body { overflow: visible !important; }
  body > :not([data-print-view]) { display: none !important; }
}
`;

const days = (n) => plural(n, 'dia', 'dias');

// Folha dourada do ícone do app (public/favicon.svg).
function Leaf({ id }) {
  return (
    <svg viewBox="0 0 512 512" className="h-9 w-9 shrink-0" aria-hidden focusable="false">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="112" y1="400" x2="380" y2="140">
          <stop offset="0" stopColor="#a87b0f" />
          <stop offset="0.5" stopColor="#d4a017" />
          <stop offset="1" stopColor="#f7d774" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill="#0a0a0a" />
      <g transform="translate(10 -14)">
        <path d="M140 372C140 228 236 140 380 140C380 284 292 372 140 372Z" fill={`url(#${id})`} />
        <path d="M170 342L300 212" stroke="#0a0a0a" strokeWidth="20" strokeLinecap="round" />
        <path d="M140 372L112 400" stroke={`url(#${id})`} strokeWidth="26" strokeLinecap="round" />
      </g>
    </svg>
  );
}

// Número em preto com a unidade em ouro velho (gold-700: 6,9:1 sobre o branco).
function Metric({ label, value, unit, hint, bar }) {
  return (
    <div className="break-inside-avoid rounded-xl border border-zinc-200 px-3 py-2.5">
      <dt className="text-xs font-bold text-zinc-600">{label}</dt>
      <dd className="mt-0.5">
        <span className="text-2xl font-extrabold tabular-nums tracking-tight text-zinc-950">{value}</span>
        {unit && (
          <span
            className={cx('text-sm font-bold text-gold-700', unit === '%' || unit.startsWith('/') ? 'ml-0.5' : 'ml-1')}
          >
            {unit}
          </span>
        )}
        {bar && (
          <span
            aria-hidden
            className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-zinc-100 [print-color-adjust:exact]"
          >
            <span
              className="block h-full rounded-full"
              style={{ width: `${bar.value}%`, backgroundColor: bar.color }}
            />
          </span>
        )}
        {hint && <span className="mt-1 block text-xs text-zinc-600">{hint}</span>}
      </dd>
    </div>
  );
}

function SectionTitle({ children }) {
  return (
    <h2 className="mb-3 flex items-center gap-2 text-sm font-extrabold uppercase tracking-[0.14em] text-gold-800">
      <span aria-hidden className="h-3.5 w-1 rounded-full bg-gold-400 [print-color-adjust:exact]" />
      {children}
    </h2>
  );
}

const Missing = () => (
  <>
    <span aria-hidden className="text-zinc-500">
      –
    </span>
    <span className="sr-only">sem informação</span>
  </>
);

// Versão para imprimir (ou salvar em PDF pelo diálogo de impressão): fundo branco, texto preto e
// detalhes dourados, com o resumo do período, a tabela dos dias e as anotações.
// Na tela, abre por cima do app como um diálogo, com "Voltar" e "Imprimir"; Esc também fecha.
export default function PrintReport({ summary, rows, onClose }) {
  const titleId = useId();
  const leafId = `print-leaf-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const panelRef = useRef(null);

  const onKeyDown = useEffectEvent((event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...panelRef.current.querySelectorAll(FOCUSABLE)];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !panelRef.current.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  // Mesmo comportamento do ConfirmDialog: o resto da página fica inerte, o foco começa no botão de
  // imprimir e volta para onde estava ao fechar.
  useEffect(() => {
    const previous = document.activeElement;
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    panelRef.current.querySelector('[data-autofocus]').focus();
    const handleKeyDown = (event) => onKeyDown(event);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      root?.removeAttribute('inert');
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  const { adherence, streak, cheats, exercise, study, steps, weight, measures, period } = summary;
  const highlights = [...summary.insights, ...summary.facts];
  const notes = rows.filter((row) => row.note);
  // Complementos das metas: minutos de exercício e horas de estudo.
  const extra = {
    exercise: exercise.days ? `${formatInteger(exercise.minutes)} min, média de ${exercise.avgMinutes} min` : null,
    study: study.avgHours > 0 ? `média de ${formatDecimal(study.avgHours)} h` : null,
  };
  const habitColor = {
    diet: HABITS.diet.hex,
    sleep: HABITS.sleep.hex,
    exercise: HABITS.exercise.hex,
    study: HABITS.study.hex,
  };

  return createPortal(
    <div
      data-print-view
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-zinc-950/97 backdrop-blur-sm print:static print:overflow-visible print:bg-white print:backdrop-blur-none"
    >
      <style>{PRINT_CSS}</style>
      <div
        data-print-toolbar
        className="sticky top-0 z-10 border-b border-white/8 bg-ink/90 pt-[env(safe-area-inset-top)] backdrop-blur-xl print:hidden"
      >
        <div className="mx-auto flex max-w-[52rem] items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className={cx('flex h-11 items-center gap-2 rounded-2xl px-4 text-sm font-semibold', BUTTON.secondary)}
          >
            <ArrowLeft size={18} aria-hidden /> Voltar
          </button>
          <button
            type="button"
            data-autofocus
            onClick={() => window.print()}
            className={cx(
              'flex h-11 items-center gap-2 rounded-2xl px-4 text-sm font-bold transition active:scale-[0.98] motion-reduce:transition-none',
              BUTTON.primary,
            )}
          >
            <Printer size={18} strokeWidth={2.4} aria-hidden /> Imprimir ou salvar PDF
          </button>
        </div>
      </div>

      <article className="mx-auto my-6 max-w-[52rem] rounded-2xl bg-white px-6 py-8 text-zinc-900 shadow-2xl shadow-black/60 sm:px-10 print:m-0 print:max-w-none print:rounded-none print:p-0 print:shadow-none">
        <header className="border-b-2 border-gold-400 pb-5 [print-color-adjust:exact]">
          <div className="flex items-center gap-3">
            <Leaf id={leafId} />
            <p className="text-xs font-extrabold uppercase tracking-[0.3em] text-gold-800">Diet Tracker</p>
          </div>
          <h1 id={titleId} className="mt-4 text-3xl font-extrabold tracking-tight text-zinc-950">
            Resumo de {period.fullLabel}
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            {days(period.days)} · {summary.recorded} com registro · {generatedLabel(summary)}
          </p>
        </header>

        <section className="mt-6" aria-labelledby={`${titleId}-summary`}>
          <SectionTitle>
            <span id={`${titleId}-summary`}>Resumo do período</span>
          </SectionTitle>
          <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 print:grid-cols-4">
            {adherence.map((habit) => (
              <Metric
                key={habit.key}
                label={habit.label}
                value={habit.percent}
                unit="%"
                hint={[`${habit.days} de ${days(summary.recorded)}`, extra[habit.key]].filter(Boolean).join(' · ')}
                bar={{ value: habit.percent, color: habitColor[habit.key] }}
              />
            ))}
            <Metric
              label="Sequência"
              value={streak.current}
              unit={streak.current === 1 ? 'dia' : 'dias'}
              hint={`recorde: ${days(streak.record)}`}
            />
            <Metric
              label="Refeições livres"
              value={formatDecimal(cheats.avgPerWeek)}
              unit="/sem"
              hint={`${cheats.total} no período · limite ${cheats.limit}/sem${
                cheats.weeks ? ` · ${cheats.weeksOk} de ${plural(cheats.weeks, 'semana', 'semanas')} no limite` : ''
              }`}
            />
            {steps && (
              <Metric
                label="Passos"
                value={formatSteps(steps.average)}
                unit="/dia"
                hint={`${steps.atGoal} de ${days(steps.days)} na meta de ${formatSteps(steps.goal)}`}
              />
            )}
            {weight && (
              <Metric
                label="Peso"
                value={weight.count > 1 ? formatWeightChange(weight.change) : formatWeight(weight.current)}
                unit="kg"
                hint={
                  weight.count > 1
                    ? `${formatWeight(weight.first)} → ${formatWeight(weight.current)} kg · ${weight.count} pesagens`
                    : '1 pesagem no período'
                }
              />
            )}
          </dl>
        </section>

        {measures && (
          <section className="mt-6 break-inside-avoid" aria-labelledby={`${titleId}-measures`}>
            <SectionTitle>
              <span id={`${titleId}-measures`}>Medidas</span>
            </SectionTitle>
            <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 print:grid-cols-5">
              {measures.map((measure) => (
                <Metric
                  key={measure.key}
                  label={measure.label}
                  value={formatMeasure(measure.value)}
                  unit="cm"
                  hint={
                    measure.change === null
                      ? `em ${formatDayMonth(measure.date)}`
                      : `${formatMeasureChange(measure.change)} cm desde ${formatDayMonth(measure.since)}`
                  }
                />
              ))}
            </dl>
          </section>
        )}

        {highlights.length > 0 && (
          <section className="mt-6 break-inside-avoid">
            <SectionTitle>Destaques</SectionTitle>
            <ul className="space-y-1.5 text-sm leading-snug text-zinc-800">
              {highlights.map((text) => (
                <li key={text} className="flex gap-2.5">
                  <span
                    aria-hidden
                    className="mt-1.5 h-2 w-2 shrink-0 rotate-45 bg-gold-500 [print-color-adjust:exact]"
                  />
                  {text}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="mt-6">
          <SectionTitle>Dia a dia</SectionTitle>
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full min-w-[40rem] border-collapse text-left text-[13px] print:min-w-0 print:text-[11px]">
              <caption className="sr-only">Registros de {period.label}, um dia por linha</caption>
              <thead>
                <tr className="border-b-2 border-gold-400 bg-gold-50 text-xs text-zinc-700 [print-color-adjust:exact]">
                  {['Data', 'Dieta', 'Exercício', 'Sono', 'Estudo', 'Refeição livre', 'Peso (kg)', 'Passos'].map(
                    (h, i) => (
                      <th key={h} scope="col" className={cx('px-2 py-2 font-bold', i >= 6 && 'text-right')}>
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.date} className="break-inside-avoid border-b border-zinc-200 align-top">
                    <th scope="row" className="whitespace-nowrap px-2 py-1.5 font-semibold tabular-nums text-zinc-900">
                      {row.label}
                    </th>
                    {row.recorded ? (
                      <>
                        <td className="px-2 py-1.5">
                          {row.diet ? (
                            <span className="text-base font-bold leading-none text-gold-700">
                              <span aria-hidden>✓</span>
                              <span className="sr-only">cumprida</span>
                            </span>
                          ) : (
                            <span className="text-base font-bold leading-none text-rose-700">
                              <span aria-hidden>✕</span>
                              <span className="sr-only">não cumprida</span>
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-1.5">{row.exercise || <Missing />}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{row.sleep || <Missing />}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{row.study || <Missing />}</td>
                        <td className="px-2 py-1.5">{row.cheat || <Missing />}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{row.weight || <Missing />}</td>
                      </>
                    ) : (
                      <td colSpan={6} className="px-2 py-1.5 italic text-zinc-500">
                        sem registro
                      </td>
                    )}
                    <td className="px-2 py-1.5 text-right tabular-nums">{row.steps || <Missing />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {notes.length > 0 && (
          <section className="mt-6">
            <SectionTitle>Anotações</SectionTitle>
            <dl className="space-y-2 text-sm">
              {notes.map((row) => (
                <div
                  key={row.date}
                  className="break-inside-avoid border-l-2 border-gold-300 pl-3 [print-color-adjust:exact]"
                >
                  <dt className="text-xs font-bold tabular-nums text-zinc-600">{row.label}</dt>
                  <dd className="whitespace-pre-line text-zinc-800">{row.note}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <footer className="mt-8 flex items-center justify-between border-t border-zinc-200 pt-3 text-xs text-zinc-600">
          <span className="font-bold text-zinc-800">Diet Tracker</span>
          <span>{generatedLabel(summary)}</span>
        </footer>
      </article>
    </div>,
    document.body,
  );
}
