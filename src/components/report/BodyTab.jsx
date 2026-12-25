import { Scale } from 'lucide-react';
import { hasMeasures } from '../../lib/measures.js';
import { hasWeight } from '../../lib/weight.js';
import MeasuresCard from '../MeasuresCard.jsx';
import { useWeightGoal } from '../use-weight-goal.js';
import WeightChart from '../WeightChart.jsx';
import WeightGoalCard from '../WeightGoalCard.jsx';
import { MissingNote } from './report-ui.jsx';

// Aba Corpo. Só o gráfico de peso segue o período do topo; a meta e as medidas usam todos os
// registros. Cada cartão some sozinho quando não tem o que mostrar: a frase aparece se faltar tudo
// ou se as pesagens ficaram todas fora do período.
// Um cartão novo entra na lista abaixo e, se tiver dados próprios, também em `empty`.
export default function BodyTab({ entries, periodEntries, today, onSettingsChange }) {
  const { hasGoal, points } = useWeightGoal({ entries, today });
  const weighed = points.length > 0;
  const empty = !weighed && !hasGoal && !entries.some(hasMeasures);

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
      <WeightGoalCard entries={entries} today={today} onSettingsChange={onSettingsChange} />
      <MeasuresCard entries={entries} />
    </>
  );
}
