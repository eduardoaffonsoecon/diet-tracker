import { Flame, Heart, Lock, Sparkles, Star } from 'lucide-react';

// Cor do registro privado: pérola, um branco quente que combina com o preto e o dourado do app. Fica
// longe do rosa de alerta (rose-400, MISSED em theme.js) e do dourado cheio da dieta; onde aparece
// ao lado deles, o desenho do ícone também identifica. Segue o mesmo formato dos hábitos em theme.js:
// `text` e `light` para textos, `badge` para o ícone, `solid` para o que está marcado, `hex` e
// `gradient` para barras e SVGs; `toggle` é o interruptor ligado, com o botão preto (o branco
// sumiria sobre a pérola). Contraste sobre o cartão: private-theme.test.js.
const SOLID = 'bg-linear-to-br from-pearl-100 via-pearl-200 to-pearl-400 text-zinc-950';
export const PRIVATE_TONE = {
  hex: '#ece2cb',
  text: 'text-pearl-300',
  light: 'text-pearl-200',
  badge: 'bg-pearl-300/15 text-pearl-200',
  solid: SOLID,
  toggle: `${SOLID} [&>span]:bg-zinc-950`,
  gradient: ['#fcfaf4', '#d8c8a4'],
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
