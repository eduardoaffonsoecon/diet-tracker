// Temas que se repetem nas anotações do dia ("fome", "ansiedade", "festa"…), por palavras, no próprio
// aparelho: nada sai daqui para ser lido por outro serviço. É uma ajuda para começar a conversa, não
// uma interpretação: cada tema diz quantas anotações o citam e em quantas o dia foi fora da dieta.
const plain = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

// `words`: começos de palavra, sem acento ("ansi" pega ansioso, ansiedade); com "$" no fim, a palavra
// inteira. Expressões com espaço valem como escritas.
export const NOTE_THEMES = [
  { key: 'hunger', label: 'Fome', words: ['fome$', 'faminto', 'faminta', 'beliscar', 'beliscando', 'belisquei'] },
  {
    key: 'stress',
    label: 'Ansiedade ou estresse',
    words: ['ansi', 'estress', 'stress', 'nervos', 'preocupa', 'tenso$', 'tensa$', 'irritad', 'angusti', 'compuls'],
  },
  {
    key: 'tired',
    label: 'Cansaço ou sono ruim',
    words: ['cansa', 'exaust', 'sono$', 'sonolen', 'insonia', 'dormi mal', 'dormi pouco', 'noite ruim', 'sem energia'],
  },
  {
    key: 'sweets',
    label: 'Doces',
    words: ['doce$', 'doces$', 'docinho', 'chocolate', 'sobremesa', 'sorvete', 'bolo$', 'brigadeiro', 'acucar'],
  },
  {
    key: 'events',
    label: 'Festas e encontros',
    words: ['festa', 'aniversario', 'churrasco', 'casamento', 'confraterniza', 'natal$', 'ano novo', 'reveillon'],
  },
  {
    key: 'alcohol',
    label: 'Bebida alcoólica',
    words: ['cerveja', 'chopp', 'chope', 'vinho', 'drink', 'caipirinha', 'bebi alcool', 'alcool', 'ressaca'],
  },
  {
    key: 'out',
    label: 'Comer fora ou delivery',
    words: ['restaurante', 'ifood', 'delivery', 'lanchonete', 'rodizio', 'fast food', 'comi fora', 'jantei fora'],
  },
  {
    key: 'work',
    label: 'Trabalho e correria',
    words: ['trabalho$', 'reuniao', 'reunioes', 'correria', 'corrido$', 'corrida no trabalho', 'plantao', 'prazo'],
  },
  { key: 'travel', label: 'Viagem', words: ['viagem', 'viagens', 'viajei', 'viajando', 'aeroporto', 'hotel'] },
  {
    key: 'pain',
    label: 'Dor ou mal-estar',
    words: [
      'dor$',
      'dores$',
      'enxaqueca',
      'gripe',
      'gripad',
      'resfriad',
      'enjoo',
      'enjoad',
      'doente',
      'mal estar',
      'azia',
    ],
  },
  {
    key: 'skipped',
    label: 'Refeição pulada',
    words: ['pulei', 'sem comer', 'nao almocei', 'nao jantei', 'nao tomei cafe', 'jejum'],
  },
  { key: 'water', label: 'Água', words: ['agua$', 'hidrata', 'sede$'] },
  { key: 'training', label: 'Treino', words: ['trein', 'academia', 'muscula', 'pilates', 'caminhad', 'caminhei'] },
  {
    key: 'good',
    label: 'Dia bom',
    words: [
      'animad',
      'disposi',
      'disposto',
      'disposta',
      'com energia',
      'muita energia',
      'orgulh',
      'consegui$',
      'tranquil',
      'feliz',
    ],
  },
];

// Só estes temas podem ser negados ("sem fome", "não tive ansiedade"): neles, a negação muda o sentido.
const NEGATABLE = new Set(['hunger', 'stress', 'tired', 'pain', 'alcohol', 'sweets', 'training', 'good']);
const NEGATION =
  /(?:^|\s)(?:sem|nenhum|nenhuma|zero|nada de|nao (?:\w+ ){0,2}|nem) ?(?:muita |muito |tanta |tanto |mais |de |com |estou |estava )*$/;

export const MIN_THEME_NOTES = 2;

const escape = (word) => word.replace(/[^a-z ]/g, '\\$&');

const MATCHERS = NOTE_THEMES.map((theme) => ({
  ...theme,
  pattern: new RegExp(
    `(?<![a-z])(?:${theme.words.map((w) => (w.endsWith('$') ? `${escape(w.slice(0, -1))}(?![a-z])` : escape(w))).join('|')})`,
    'g',
  ),
}));

function mentions(theme, text) {
  for (const match of text.matchAll(theme.pattern)) {
    const before = text
      .slice(0, match.index)
      .split(/[.,;!?\n]/)
      .at(-1);
    if (!NEGATABLE.has(theme.key) || !NEGATION.test(before)) return true;
  }
  return false;
}

// As chaves dos temas de uma anotação.
export function themesOf(note) {
  const text = plain(note).replace(/-/g, ' ').replace(/\s+/g, ' ');
  return MATCHERS.filter((theme) => mentions(theme, text)).map((theme) => theme.key);
}

// Temas citados em pelo menos duas anotações, do mais comum para o menos: [{ key, label, count, offDiet,
// examples }]. `notes`: [{ date, text, diet }] em ordem de data; `examples`: até duas anotações diferentes, as mais
// recentes, com as de dias fora da dieta na frente.
export function noteThemes(notes) {
  const found = new Map(NOTE_THEMES.map((theme) => [theme.key, []]));
  for (const note of notes) for (const key of themesOf(note.text)) found.get(key).push(note);
  return NOTE_THEMES.map(({ key, label }) => {
    const list = found.get(key);
    const recent = [...list].reverse();
    return {
      key,
      label,
      count: list.length,
      offDiet: list.filter((note) => note.diet === false).length,
      examples: [...recent.filter((note) => note.diet === false), ...recent.filter((note) => note.diet !== false)]
        .filter((note, i, all) => all.findIndex((other) => plain(other.text) === plain(note.text)) === i)
        .slice(0, 2),
    };
  })
    .filter((theme) => theme.count >= MIN_THEME_NOTES)
    .sort((a, b) => b.count - a.count || b.offDiet - a.offDiet);
}

// Itens citados nas descrições das refeições livres ("pizza e refrigerante"), dos mais comuns para os
// menos, com pelo menos duas citações: [{ label, count }]. Vale a primeira grafia que a pessoa usou.
export function commonFoods(descriptions, limit = 6) {
  const foods = new Map();
  for (const description of descriptions) {
    const seen = new Set();
    for (const part of String(description ?? '').split(/[,;+/&\n.]|\s(?:e|com|mais)\s/i)) {
      const label = part.trim().replace(/\s+/g, ' ');
      const key = plain(label).replace(/s$/, '');
      if (key.length < 3 || key.length > 28 || seen.has(key)) continue;
      seen.add(key);
      const food = foods.get(key) ?? { label: label.charAt(0).toUpperCase() + label.slice(1), count: 0 };
      food.count++;
      foods.set(key, food);
    }
  }
  return [...foods.values()]
    .filter((food) => food.count >= 2)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'))
    .slice(0, limit);
}
