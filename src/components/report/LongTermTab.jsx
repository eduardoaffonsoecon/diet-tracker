import LongHistoryCard from '../LongHistoryCard.jsx';
import PrivateYearCard from '../PrivateYearCard.jsx';
import RoutineIndexCard from '../RoutineIndexCard.jsx';

// Aba Longo prazo: sempre a série inteira, sem seguir o período. É a única aba com o registro privado,
// que fica só neste aparelho e fora do resumo compartilhado e do CSV.
export default function LongTermTab({ entries, today }) {
  return (
    <>
      <RoutineIndexCard entries={entries} today={today} />
      <LongHistoryCard entries={entries} today={today} />
      <PrivateYearCard today={today} />
    </>
  );
}
