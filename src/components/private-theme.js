import { Flame, Heart, Lock, Sparkles, Star } from 'lucide-react';

// Cor do registro privado: rosé, do rosa-claro ao coral, só com tons que já estão em palette.css
// (rose) e theme.css (coral). É mais claro e suave que o rosa de alerta (rose-400, MISSED em
// theme.js) e, onde aparece ao lado dele ou do ponto coral da refeição livre, o desenho do ícone
// é o que identifica. Segue o mesmo formato dos hábitos em theme.js: `text` e `light` para
// textos, `badge` para o ícone, `solid` para o que está marcado, `hex` e `gradient` para barras e
// SVGs. Contraste sobre o cartão: private-theme.test.js.
export const PRIVATE_TONE = {
  hex: '#fda4af',
  text: 'text-rose-300',
  light: 'text-rose-200',
  badge: 'bg-rose-300/15 text-rose-200',
  solid: 'bg-linear-to-br from-rose-200 via-rose-300 to-coral-400 text-zinc-950',
  gradient: ['#fecdd3', '#fa9d8a'],
};

// Os ícones que a pessoa pode escolher para o registro (as chaves são as de PRIVATE_ICONS, em
// lib/private-prefs.js), com o nome lido pelos leitores de tela.
export const PRIVATE_ICON_SET = {
  star: { Icon: Star, name: 'Estrela' },
  heart: { Icon: Heart, name: 'Coração' },
  flame: { Icon: Flame, name: 'Chama' },
  sparkles: { Icon: Sparkles, name: 'Brilhos' },
  lock: { Icon: Lock, name: 'Cadeado' },
};

// O desenho do ícone escolhido (a estrela, se a chave não existir).
export const privateIcon = (key) => (PRIVATE_ICON_SET[key] ?? PRIVATE_ICON_SET.star).Icon;
