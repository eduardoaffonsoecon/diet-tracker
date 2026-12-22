import { useEffect, useState } from 'react';
import { autoFillHealth, healthKeysOf, healthSuggestion, isHealthFieldEmpty, withoutAutoFill } from '../lib/health.js';
import { canReadHealthDay } from './health-data.js';
import { useSteps } from './steps-context.js';

const NONE = [];

// Preenchimento automático do Registrar com o Samsung Health (só no app Android, com permissão de
// ler sono, exercício ou peso). Assim que os dados do dia chegam, os campos vazios recebem o que o
// relógio registrou; o que a pessoa escolheu e o que já está gravado nunca mudam (regras em
// lib/health.js, autoFillHealth). Nada é salvo sozinho: os valores entram no registro quando a
// pessoa toca em Salvar.
//
// Quando os dados mudam com o formulário aberto (de volta ao app depois de um treino), os campos
// ainda preenchidos por aqui acompanham, e os vazios são preenchidos. Um campo que a pessoa mexe
// deixa de ser "do Samsung Health" e não é mais preenchido nesta sessão (markHealthEdited).
//
// Recebe o formulário (fields, setFields) e o registro gravado no mesmo formato (saved). Devolve:
// - auto: { sleep?, exercise?, weight? } com os valores que estão no formulário por causa daqui;
// - suggestion: os dados do dia (lib/health.js, healthSuggestion), ou null;
// - userFields: o formulário sem o preenchimento automático (o que a pessoa mudou de fato);
// - offered: tipos e durações de exercício já preenchidos (continuam entre as opções);
// - touch(patch): chamado a cada alteração feita pela pessoa.
export function useHealthAutofill({ date, today, fields, setFields, saved }) {
  const { isNative, healthPermissions, daySummaries, loadDaySummary, healthEdited, markHealthEdited } = useSteps();
  const readable = isNative && canReadHealthDay(healthPermissions) && date <= today;
  const summary = readable ? daySummaries[date] : undefined;
  const edited = healthEdited[date] ?? NONE;
  const [auto, setAuto] = useState({});
  const [offered, setOffered] = useState({ exercise: [], exerciseMinutes: [] });
  const [applied, setApplied] = useState(undefined);

  useEffect(() => {
    if (readable) loadDaySummary(date);
  }, [date, loadDaySummary, readable]);

  // Dados novos do dia: aplica já, durante a renderização (sem um quadro com os campos vazios).
  const suggestion = healthSuggestion(summary);
  if (summary !== applied) {
    setApplied(summary);
    const next = autoFillHealth({ fields, saved, auto, edited, suggestion });
    setFields(next.fields);
    setAuto(next.auto);
    if (next.auto.exercise) {
      const { exercise, exerciseMinutes } = next.auto.exercise;
      setOffered((o) => ({
        exercise: o.exercise.includes(exercise) ? o.exercise : [...o.exercise, exercise],
        exerciseMinutes: o.exerciseMinutes.includes(exerciseMinutes)
          ? o.exerciseMinutes
          : [...o.exerciseMinutes, exerciseMinutes],
      }));
    }
  }

  const touch = (patch) => {
    const keys = healthKeysOf(patch);
    if (!keys.length) return;
    markHealthEdited(date, keys);
    if (keys.some((key) => key in auto)) {
      setAuto((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key))));
    }
  };

  // Depois de salvar, o formulário é montado de novo e o valor gravado deixa de ser "preenchido".
  const pending = Object.fromEntries(Object.entries(auto).filter(([key]) => isHealthFieldEmpty(saved, key)));

  return {
    auto: pending,
    suggestion,
    userFields: withoutAutoFill(fields, pending, saved),
    offered,
    touch,
  };
}
