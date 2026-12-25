// Progresso do dia no cabeçalho da aba Registrar (components/DayHeader.jsx): quantos hábitos do dia
// já foram cumpridos e a frase que resume isso.
//
// `arcs`: um item por hábito, na ordem do anel: { key, hex, done, missed }. `done` é o hábito
// cumprido (dieta seguida, sono de 6 h ou mais, exercício feito, estudo feito); `missed`, respondido
// mas não cumprido (escapou da dieta, dormiu menos de 6 h): aparece no anel, mas não conta.
// Um hábito novo (os personalizados, por exemplo) entra como mais um item da lista.

export function dayProgress(arcs) {
  const total = arcs.length;
  const done = arcs.filter((arc) => arc.done).length;
  return { done, total, complete: total > 0 && done === total };
}

// "3 de 4 hábitos hoje" (ou sem o "hoje", nos outros dias) e "Dia completo".
export function dayPhrase({ done, total, complete }, isToday) {
  if (complete) return 'Dia completo';
  return `${done} de ${total} ${total === 1 ? 'hábito' : 'hábitos'}${isToday ? ' hoje' : ''}`;
}
