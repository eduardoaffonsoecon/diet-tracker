// Textos do guia das poses (usados no guia, na câmera e no cartão de fotos).
import { Clock, Scan, Shirt, Smartphone, Sun } from 'lucide-react';

// Como ficar em cada pose (o texto acompanha a silhueta: ela sozinha é decorativa).
export const POSE_HINTS = {
  front: 'De frente para a câmera, pés na largura dos ombros e braços um pouco afastados do corpo.',
  side: 'De perfil, braços relaxados ao lado do corpo e olhando para a frente.',
};

// Para as fotos saírem sempre iguais, e a diferença que aparece ser só a do corpo.
export const PHOTO_TIPS = [
  { Icon: Sun, title: 'Mesmo lugar, mesma luz', text: 'Sempre no mesmo canto, com a luz na sua frente.' },
  { Icon: Smartphone, title: 'Celular na altura do peito', text: 'Apoiado em pé, reto, a uns 2 metros de você.' },
  { Icon: Scan, title: 'Corpo inteiro no quadro', text: 'Da cabeça aos pés, dentro da silhueta.' },
  { Icon: Shirt, title: 'Mesma roupa', text: 'Justa ou de treino, a mesma em todas as fotos.' },
  { Icon: Clock, title: 'Mesmo horário', text: 'De manhã, em jejum, é o mais fiel.' },
];
