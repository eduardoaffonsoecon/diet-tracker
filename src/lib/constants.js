// Valor padrão: o limite efetivo vem dos ajustes (lib/settings.js, useSettings() nos componentes).
export const CHEAT_LIMIT_PER_WEEK = 2;

export const EXERCISE_TYPES = [
  { value: 'Caminhada', label: 'Caminhada' },
  { value: 'Musculação', label: 'Musculação' },
  { value: 'Pilates', label: 'Pilates' },
  { value: 'Fisioterapia', label: 'Fisioterapia' },
];

// Exercício sem tipo no formulário (registro com minutos e sem tipo, ou um exercício do Samsung
// Health sem tipo no app, como corrida ou natação): aparece como "Outro" e é gravado com exercise: null.
export const GENERIC_EXERCISE = '(outro)';

export const EXERCISE_DURATIONS = [
  { value: 30, label: '30 min' },
  { value: 45, label: '45 min' },
  { value: 60, label: '60 min' },
];

// Os valores (value) são os gravados nos registros e não mudam; os rótulos são só para a tela,
// com espaço antes do "h" e meia-risca (–) nos intervalos.
export const SLEEP_OPTIONS = [
  { value: '<6h', label: '< 6 h', hint: 'Sono insuficiente' },
  { value: '6-8h', label: '6–8 h', hint: 'Sono adequado' },
  { value: '>8h', label: '> 8 h', hint: 'Sono excelente' },
];

export const STUDY_OPTIONS = [
  { value: '<2h', label: '< 2 h', hours: 1 },
  { value: '2-4h', label: '2–4 h', hours: 3 },
  { value: '>4h', label: '> 4 h', hours: 5 },
];

export const SLEEP_OK = ['6-8h', '>8h'];

export const RANGE_OPTIONS = [
  { value: 7, label: '7d' },
  { value: 14, label: '14d' },
  { value: 30, label: '30d' },
  { value: 60, label: '60d' },
  { value: 'all', label: 'Tudo' },
];
