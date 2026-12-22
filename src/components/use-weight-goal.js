import { useMemo } from 'react';
import { hasWeight, parseWeightInput, weightError } from '../lib/weight.js';
import { goalMessages, hasWeightGoal, projectWeightGoal, weighIns } from '../lib/weight-goal.js';
import { useSettings } from './settings-context.js';

// Meta de peso na tela: a meta dos ajustes, as pesagens e a previsão (lib/weight-goal.js), com as
// frases prontas. Usado pelo cartão do relatório, pelo resumo do dia de pesagem e pelos Ajustes.
//
// `entries`: os registros (lista, ou o mapa data → registro do formulário). `draft`: { date, weight } com o texto do
// campo de peso do formulário aberto; um peso válido ali já conta como a pesagem daquele dia (e
// um campo vazio tira a pesagem gravada), para o resumo acompanhar o que está sendo digitado.
export function useWeightGoal({ entries, today, draft = null }) {
  const goal = useSettings().weightGoal;
  const draftDate = draft?.date ?? null;
  const draftText = draft?.weight ?? '';
  const points = useMemo(() => {
    const list = entries instanceof Map ? [...entries.values()] : [...entries];
    if (draftDate === null) return weighIns(list);
    const kg = weightError(draftText) ? null : parseWeightInput(draftText);
    const others = list.filter((entry) => entry.date !== draftDate);
    // Texto inválido no campo: vale o que está gravado no dia.
    const saved = weightError(draftText) ? list.find((entry) => entry.date === draftDate && hasWeight(entry)) : null;
    if (kg !== null) others.push({ date: draftDate, weight: kg });
    else if (saved) others.push(saved);
    return weighIns(others);
  }, [entries, draftDate, draftText]);
  const projection = useMemo(() => projectWeightGoal({ points, goal, today }), [points, goal, today]);
  const messages = useMemo(() => goalMessages(projection, today), [projection, today]);
  return { goal, hasGoal: hasWeightGoal(goal), points, latest: points.at(-1) ?? null, projection, messages };
}
