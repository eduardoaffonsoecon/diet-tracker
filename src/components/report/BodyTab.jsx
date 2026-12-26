import { Scale } from 'lucide-react';
import { hasMeasures } from '../../lib/measures.js';
import { hasWeight } from '../../lib/weight.js';
import HeartCard from '../HeartCard.jsx';
import HeartDayCard from '../HeartDay.jsx';
import HeartPatternCard from '../HeartPatternCard.jsx';
import MeasuresCard from '../MeasuresCard.jsx';
import { useHeart } from '../steps-context.js';
import { useWeightGoal } from '../use-weight-goal.js';
import WeightChart from '../WeightChart.jsx';
import WeightGoalCard from '../WeightGoalCard.jsx';
import { MissingNote } from './report-ui.jsx';

// Aba Corpo. O gráfico de peso e os batimentos seguem o período do topo; a meta e as medidas usam
// todos os registros. Cada cartão some sozinho quando não tem o que mostrar: a frase aparece se faltar tudo
// ou se as pesagens ficaram todas fora do período.
// Um cartão novo entra na lista abaixo e, se tiver dados próprios, também em `empty`.
export default function BodyTab({ entries, periodEntries, range, today, onSettingsChange }) {
  const { hasGoal, points } = useWeightGoal({ entries, today });
  const heart = useHeart();
  const weighed = points.length > 0;
  const empty = !weighed && !hasGoal && !entries.some(hasMeasures) && Object.keys(heart).length === 0;

  if (empty) {
    return (
      <MissingNote Icon={Scale} data-body-empty>
        Registre seu peso ou suas medidas em Registrar para acompanhar a evolução aqui.
      </MissingNote>
    );
  }

  return (
    <>
      {weighed && !periodEntries.some(hasWeight) && (
        <MissingNote Icon={Scale} data-no-weigh-in>
          Nenhuma pesagem neste período. Escolha um maior para ver o gráfico.
        </MissingNote>
      )}
      <WeightChart entries={entries} periodEntries={periodEntries} today={today} />
      <HeartDayCard today={today} />
      <HeartCard range={range} today={today} />
      <HeartPatternCard range={range} today={today} />
      <WeightGoalCard entries={entries} today={today} onSettingsChange={onSettingsChange} />
      <MeasuresCard entries={entries} />
    </>
  );
}
