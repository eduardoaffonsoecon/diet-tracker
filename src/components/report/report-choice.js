import { useState } from 'react';

// A aba e o período escolhidos no Relatório. Ficam na memória, não no armazenamento: sair do
// Relatório e voltar não os perde, e o app aberto de novo começa no Resumo, com 14 dias.
const chosen = { tab: 'summary', range: 14 };

export function useReportChoice(key) {
  const [value, setValue] = useState(() => chosen[key]);
  const choose = (next) => {
    chosen[key] = next;
    setValue(next);
  };
  return [value, choose];
}
