export interface ChemElement {
  name: string;
  symbol: string;
  atomic_number?: number;
  atomic_mass?: number;
  color?: string;
}

export interface CompoundComponent {
  symbol: string;
  count: number;
}

export interface ChemCompound {
  name: string;
  formula: string;
  components: CompoundComponent[];
}

export interface PuzzleOneDataset {
  elements: ChemElement[];
  elements_order: string[];
  compounds: ChemCompound[];
}

export type QuestId =
  | 'find_wiz'
  | 'read_books'
  | 'finish_book1'
  | 'after_book1'
  | 'finish_book2'
  | 'after_book2'
  | 'finish_book3'
  | 'after_book3'
  | 'demo_done';

export interface QuestDef {
  id: QuestId;
  title: string;
  description: string;
}

export const QUESTS: Record<QuestId, QuestDef> = {
  find_wiz: {
    id: 'find_wiz',
    title: 'The Lost Wizard of Hometown',
    description:
      'The townsfolk whisper of an eccentric mage who dwells nearby. Find Uncle Wiz in the Old House and uncover what mysteries he guards.',
  },
  read_books: {
    id: 'read_books',
    title: 'The Shelves of Knowledge',
    description:
      'Uncle Wiz has directed you toward his library. Seek the shelf of wisdom and study one of his ancient tomes.',
  },
  finish_book1: {
    id: 'finish_book1',
    title: 'Book I – The Nature of Elements',
    description:
      'Through the pages of the first tome, learn to perceive and identify the fundamental elements that form all matter.',
  },
  after_book1: {
    id: 'after_book1',
    title: 'Return to the Sage',
    description:
      'You have completed the first book. Return to Uncle Wiz and share the truths you uncovered.',
  },
  finish_book2: {
    id: 'finish_book2',
    title: 'Book II – The Art of Creation',
    description:
      'Combine elemental sparks into true compounds. Study the second volume on Uncle Wiz’s shelf.',
  },
  after_book2: {
    id: 'after_book2',
    title: 'Wisdom of Compounds',
    description:
      'You have forged compounds from pure elements. Speak with Uncle Wiz to unlock the third volume.',
  },
  finish_book3: {
    id: 'finish_book3',
    title: 'Book III – The Mystery of Mixtures',
    description:
      'Open the third tome on the shelf and discern homogeneous mixtures from heterogeneous ones.',
  },
  after_book3: {
    id: 'after_book3',
    title: 'Master of the Three Tomes',
    description:
      'You have conquered all three books on the Shelves of Knowledge! Report your triumph to Uncle Wiz.',
  },
  demo_done: {
    id: 'demo_done',
    title: 'Alchemist of Hometown',
    description:
      'You mastered Book I (Elements), Book II (Compounds), and Book III (Mixtures). Replay any lesson from the Bookshelf or Review menu!',
  },
};

export const PROLOGUE_SENTENCES: string[] = [
  'In the forest village of Elementara, science and nature once lived as one.',
  'Great minds left their mark here, shaping knowledge beneath the trees.',
  'But the greatest scientists disappeared… leaving only empty homes and fading memories.',
  'Some say they left because the village sought glory over truth.',
  'Others believe they dwell in a hidden mountain sanctuary, where pure knowledge thrives.',
  'The way forward lies beyond the forest, along a path walked only by legends.',
  'To restore balance between knowledge and wisdom… the path must be taken once more.',
];

export const WIZ_DIALOGUES = {
  wiz_intro: [
    'Ahhh... So the winds have brought you back, young one. It has been an age since you last walked these halls.',
    'Knowledge sleeps upon my shelves, waiting for curious minds. Seek the shelf, and awaken the wisdom within.',
  ],
  wiz_after: [
    'Still wandering without wisdom, are we?',
    'Return when the dust of the shelves has clung to your hands and your mind hums with what you have learned.',
  ],
  wiz_return_after_book1: [
    'So, the first book yields its knowledge to you. The Elements themselves whisper your name now.',
    'Your next task awaits: Book II — the art of creation, where elements become one.',
  ],
  wiz_remind_book2: [
    'Have you not opened the second book yet?',
    'Elements alone are mere sparks, combine them, and you shall see creation unfold.',
  ],
  wiz_return_after_book2: [
    'Look at you, shaping matter like an alchemist of old! Few reach this far without burning their brows off.',
    'One final volume remains upon that shelf: Book III — where order and chaos dance in mixtures.',
  ],
  wiz_remind_book3: [
    'The third book still awaits your touch, apprentice.',
    'Uniform or scattered, pure or tangled, learn to see the difference in all things.',
  ],
  wiz_return_after_book3: [
    'Hah! You have conquered all three volumes! Not bad for someone who couldn’t tell salt from sand a week ago.',
    'You can revisit any volume on my shelf or open Puzzle Review from Settings anytime!',
  ],
};

export const CHEMQUEST_SFX = {
  button: '/assets/chemquest/sfx/button.wav',
  correct: '/assets/chemquest/sfx/corr.wav',
  wrong: '/assets/chemquest/sfx/wrong.wav',
  showresults: '/assets/chemquest/sfx/showresults.ogg',
  talk: '/assets/chemquest/sfx/talk.mp3',
} as const;

const VALID_ATOM_COLORS = new Set([
  'coral',
  'cyan',
  'deepskyblue',
  'lightgray',
  'limegreen',
  'orange',
  'purple',
  'red',
  'violet',
  'yellow',
]);

export function getAtomColorSprite(colorName?: string): string {
  const key = (colorName || 'limegreen').toLowerCase().replace(/\s+/g, '');
  if (VALID_ATOM_COLORS.has(key)) {
    return `/assets/chemquest/atom_colors/${key}.png`;
  }
  if (key.includes('blue')) return '/assets/chemquest/atom_colors/deepskyblue.png';
  if (key.includes('green')) return '/assets/chemquest/atom_colors/limegreen.png';
  if (key.includes('pink') || key.includes('salmon')) return '/assets/chemquest/atom_colors/coral.png';
  if (key.includes('gray') || key.includes('grey') || key.includes('silver')) {
    return '/assets/chemquest/atom_colors/lightgray.png';
  }
  return '/assets/chemquest/atom_colors/limegreen.png';
}

export const BOOK_TWO_COMPOUNDS: ChemCompound[] = [
  {
    name: 'Water',
    formula: 'H2O',
    components: [
      { symbol: 'H', count: 2 },
      { symbol: 'O', count: 1 },
    ],
  },
  {
    name: 'Carbon Dioxide',
    formula: 'CO2',
    components: [
      { symbol: 'C', count: 1 },
      { symbol: 'O', count: 2 },
    ],
  },
  {
    name: 'Sodium Chloride (Table Salt)',
    formula: 'NaCl',
    components: [
      { symbol: 'Na', count: 1 },
      { symbol: 'Cl', count: 1 },
    ],
  },
  {
    name: 'Ammonia',
    formula: 'NH3',
    components: [
      { symbol: 'N', count: 1 },
      { symbol: 'H', count: 3 },
    ],
  },
  {
    name: 'Methane',
    formula: 'CH4',
    components: [
      { symbol: 'C', count: 1 },
      { symbol: 'H', count: 4 },
    ],
  },
  {
    name: 'Hydrogen Peroxide',
    formula: 'H2O2',
    components: [
      { symbol: 'H', count: 2 },
      { symbol: 'O', count: 2 },
    ],
  },
  {
    name: 'Hydrochloric Acid',
    formula: 'HCl',
    components: [
      { symbol: 'H', count: 1 },
      { symbol: 'Cl', count: 1 },
    ],
  },
  {
    name: 'Carbon Monoxide',
    formula: 'CO',
    components: [
      { symbol: 'C', count: 1 },
      { symbol: 'O', count: 1 },
    ],
  },
  {
    name: 'Sodium Hydroxide',
    formula: 'NaOH',
    components: [
      { symbol: 'Na', count: 1 },
      { symbol: 'O', count: 1 },
      { symbol: 'H', count: 1 },
    ],
  },
  {
    name: 'Magnesium Oxide',
    formula: 'MgO',
    components: [
      { symbol: 'Mg', count: 1 },
      { symbol: 'O', count: 1 },
    ],
  },
  {
    name: 'Calcium Oxide (Quicklime)',
    formula: 'CaO',
    components: [
      { symbol: 'Ca', count: 1 },
      { symbol: 'O', count: 1 },
    ],
  },
  {
    name: 'Potassium Chloride',
    formula: 'KCl',
    components: [
      { symbol: 'K', count: 1 },
      { symbol: 'Cl', count: 1 },
    ],
  },
  {
    name: 'Sulfur Dioxide',
    formula: 'SO2',
    components: [
      { symbol: 'S', count: 1 },
      { symbol: 'O', count: 2 },
    ],
  },
  {
    name: 'Nitrogen Dioxide',
    formula: 'NO2',
    components: [
      { symbol: 'N', count: 1 },
      { symbol: 'O', count: 2 },
    ],
  },
  {
    name: 'Calcium Chloride',
    formula: 'CaCl2',
    components: [
      { symbol: 'Ca', count: 1 },
      { symbol: 'Cl', count: 2 },
    ],
  },
  {
    name: 'Hydrogen Sulfide',
    formula: 'H2S',
    components: [
      { symbol: 'H', count: 2 },
      { symbol: 'S', count: 1 },
    ],
  },
  {
    name: 'Silicon Dioxide (Quartz)',
    formula: 'SiO2',
    components: [
      { symbol: 'Si', count: 1 },
      { symbol: 'O', count: 2 },
    ],
  },
  {
    name: 'Copper(II) Oxide',
    formula: 'CuO',
    components: [
      { symbol: 'Cu', count: 1 },
      { symbol: 'O', count: 1 },
    ],
  },
];

export interface MixtureItem {
  id: number;
  name: string;
  type: 'homogeneous' | 'heterogeneous';
  feedback: {
    homogeneous: string;
    heterogeneous: string;
  };
}

export const BOOK_THREE_MIXTURES: MixtureItem[] = [
  {
    id: 1,
    name: 'Salt dissolved in water',
    type: 'homogeneous',
    feedback: {
      homogeneous: 'Correct! Saltwater is uniform throughout.',
      heterogeneous: 'Not correct. Saltwater looks the same everywhere, so it’s homogeneous.',
    },
  },
  {
    id: 2,
    name: 'Sand mixed with water',
    type: 'heterogeneous',
    feedback: {
      homogeneous: 'Not correct. Sand settles and separates, so it’s heterogeneous.',
      heterogeneous: 'Correct! Sand and water are clearly separate layers.',
    },
  },
  {
    id: 3,
    name: 'Air (oxygen + nitrogen)',
    type: 'homogeneous',
    feedback: {
      homogeneous: 'Correct! Air is a uniform mixture of gases.',
      heterogeneous: 'Not correct. You can’t see separate layers in air, so it’s homogeneous.',
    },
  },
  {
    id: 4,
    name: 'Oil mixed with water',
    type: 'heterogeneous',
    feedback: {
      homogeneous: 'Not correct. Oil floats and forms a separate layer, so it’s heterogeneous.',
      heterogeneous: 'Correct! Oil and water don’t mix evenly.',
    },
  },
  {
    id: 5,
    name: 'Sugar dissolved in tea',
    type: 'homogeneous',
    feedback: {
      homogeneous: 'Correct! Sugar spreads evenly throughout the tea.',
      heterogeneous: 'Not correct. You can’t see sugar separately once it dissolves.',
    },
  },
  {
    id: 6,
    name: 'Concrete (cement, sand, gravel)',
    type: 'heterogeneous',
    feedback: {
      homogeneous: 'Not correct. You can clearly see gravel and sand in concrete.',
      heterogeneous: 'Correct! Concrete has visible different components.',
    },
  },
  {
    id: 7,
    name: 'Vinegar (water + acetic acid)',
    type: 'homogeneous',
    feedback: {
      homogeneous: 'Correct! Vinegar is a uniform liquid solution.',
      heterogeneous: 'Not correct. Vinegar is evenly mixed throughout, so it’s homogeneous.',
    },
  },
  {
    id: 8,
    name: 'Trail mix (nuts, raisins, chocolate)',
    type: 'heterogeneous',
    feedback: {
      homogeneous: 'Not correct. Each piece in trail mix remains distinct and visible.',
      heterogeneous: 'Correct! You can easily see and pick apart the individual ingredients.',
    },
  },
  {
    id: 9,
    name: 'Brass alloy (copper + zinc)',
    type: 'homogeneous',
    feedback: {
      homogeneous: 'Correct! Brass is a solid solution with uniform metallic composition.',
      heterogeneous: 'Not correct. Copper and zinc are uniformly fused at the atomic scale.',
    },
  },
  {
    id: 10,
    name: 'Granite rock (quartz, feldspar, mica)',
    type: 'heterogeneous',
    feedback: {
      homogeneous: 'Not correct. You can see distinct mineral crystals speckled in granite.',
      heterogeneous: 'Correct! Granite has visible mineral grains of different colors.',
    },
  },
  {
    id: 11,
    name: 'Rubbing alcohol (isopropanol + water)',
    type: 'homogeneous',
    feedback: {
      homogeneous: 'Correct! Alcohol and water form a completely uniform clear solution.',
      heterogeneous: 'Not correct. There are no separate layers in rubbing alcohol.',
    },
  },
  {
    id: 12,
    name: 'Cereal in milk',
    type: 'heterogeneous',
    feedback: {
      homogeneous: 'Not correct. Crunchy cereal pieces float separately in the milk.',
      heterogeneous: 'Correct! Cereal and milk remain distinct phases.',
    },
  },
  {
    id: 13,
    name: 'Filtered apple juice',
    type: 'homogeneous',
    feedback: {
      homogeneous: 'Correct! Filtered juice has a uniform appearance and composition.',
      heterogeneous: 'Not correct. Without pulp, filtered apple juice is uniform throughout.',
    },
  },
  {
    id: 14,
    name: 'Salad with dressing and vegetables',
    type: 'heterogeneous',
    feedback: {
      homogeneous: 'Not correct. Lettuce, tomatoes, and dressing are visibly separate.',
      heterogeneous: 'Correct! Every bite of a salad has visibly distinct ingredients.',
    },
  },
  {
    id: 15,
    name: 'Steel alloy (iron + carbon)',
    type: 'homogeneous',
    feedback: {
      homogeneous: 'Correct! Steel is a homogeneous metallic alloy.',
      heterogeneous: 'Not correct. Steel looks and behaves uniformly throughout.',
    },
  },
];

export interface ChemAchievementDef {
  questId: string;
  title: string;
}

// Exact ACHIEVEMENT_TEXT from /tmp/chemquest/games/achievements/achievements.gd
export const CHEMQUEST_ACHIEVEMENTS: ChemAchievementDef[] = [
  {
    questId: 'finish_book1',
    title: 'Mastered Book I\nThe Nature of Elements',
  },
  {
    questId: 'finish_book2',
    title: 'Mastered Book II\nThe Art of Creation',
  },
  {
    questId: 'finish_book3',
    title: 'Mastered Book III\nThe Mystery of Mixtures',
  },
  {
    questId: 'density_measurement',
    title: 'Lesson V\nThe Weight of Matter',
  },
  {
    questId: 'states_of_matter',
    title: 'Lesson VI\nThe Dance of Matter',
  },
  {
    questId: 'accuracy_vs_precision',
    title: 'Lesson IV\nThe Measure of Truth',
  },
  {
    questId: 'separation_methods',
    title: 'The Table\nof Separation',
  },
];

export interface ChemReviewPuzzleDef {
  id: string;
  questId: QuestId | string;
  title: string;
  subtitle: string;
  previewImage: string;
  lessonMode?: 'book1' | 'book2' | 'book3';
  lockedHint: string;
}

// Exact PUZZLE_DEFINITIONS from /tmp/chemquest/games/global/ReviewManager.gd
export const CHEMQUEST_REVIEW_PUZZLES: ChemReviewPuzzleDef[] = [
  {
    id: 'book1',
    questId: 'finish_book1',
    title: 'Book I: Elements',
    subtitle: 'Building 1 • Lesson 1',
    previewImage: '/assets/chemquest/review/lesson_one.webp',
    lessonMode: 'book1',
    lockedHint: 'Complete Book I with the Wizard in Building One',
  },
  {
    id: 'book2',
    questId: 'finish_book2',
    title: 'Book II: Compounds',
    subtitle: 'Building 1 • Lesson 2',
    previewImage: '/assets/chemquest/review/lesson_two.webp',
    lessonMode: 'book2',
    lockedHint: 'Complete Book II with the Wizard in Building One',
  },
  {
    id: 'desk_quiz',
    questId: 'desk_quiz',
    title: 'Properties of Matter',
    subtitle: 'Building 1 • Desk Quiz',
    previewImage: '/assets/chemquest/review/desk_quiz.webp',
    lockedHint: 'Pass the Desk Quiz at the study desk in Building One',
  },
  {
    id: 'book3',
    questId: 'finish_book3',
    title: 'Book III: Mixtures',
    subtitle: 'Building 1 • Lesson 3',
    previewImage: '/assets/chemquest/review/lesson_three.webp',
    lessonMode: 'book3',
    lockedHint: 'Complete Book III with the Wizard in Building One',
  },
  {
    id: 'separation',
    questId: 'separation_methods',
    title: 'Separation Methods',
    subtitle: 'Building 1 • Level 3',
    previewImage: '/assets/chemquest/review/separation.webp',
    lockedHint: 'Complete Separation Methods in Building One',
  },
  {
    id: 'accuracy',
    questId: 'accuracy_vs_precision',
    title: 'Accuracy vs Precision',
    subtitle: 'Building 1 • Level 4',
    previewImage: '/assets/chemquest/review/accuracy.webp',
    lockedHint: 'Pass Accuracy vs Precision at the target range in Building One',
  },
  {
    id: 'density',
    questId: 'density_measurement',
    title: 'Density Measurement',
    subtitle: 'Building 2 • Arcade',
    previewImage: '/assets/chemquest/review/density_level_one.webp',
    lockedHint: 'Pass Density Measurement in Building Two',
  },
  {
    id: 'states',
    questId: 'states_of_matter',
    title: 'States of Matter',
    subtitle: 'Building 2 • Matter Maze',
    previewImage: '/assets/chemquest/review/states_level_one.webp',
    lockedHint: 'Complete the Matter Maze in Building Two',
  },
];

// Atomic masses in order of atomic number 1..118 (matching /tmp/chemquest/games/glossary/data/elements.json)
export const ATOMIC_MASS_BY_NUMBER: number[] = [
  0,
  1.008, 4.0026, 6.94, 9.0122, 10.81, 12.011, 14.007, 15.999, 18.998, 20.18,
  22.99, 24.305, 26.982, 28.085, 30.974, 32.06, 35.45, 39.948, 39.098, 40.078,
  44.956, 47.867, 50.942, 51.996, 54.938, 55.845, 58.933, 58.693, 63.546, 65.38,
  69.723, 72.63, 74.922, 78.971, 79.904, 83.798, 85.468, 87.62, 88.906, 91.224,
  92.906, 95.95, 98, 101.07, 102.91, 106.42, 107.87, 112.41, 114.82, 118.71,
  121.76, 127.6, 126.9, 131.29, 132.91, 137.33, 138.91, 140.12, 140.91, 144.24,
  145, 150.36, 151.96, 157.25, 158.93, 162.5, 164.93, 167.26, 168.93, 173.05,
  174.97, 178.49, 180.95, 183.84, 186.21, 190.23, 192.22, 195.08, 196.97, 200.59,
  204.38, 207.2, 208.98, 209, 210, 222, 223, 226, 227, 232.04,
  231.04, 238.03, 237, 244, 243, 247, 247, 251, 252, 257,
  258, 259, 266, 267, 268, 269, 270, 277, 278, 281,
  282, 285, 286, 289, 290, 293, 294, 294,
];

// Exact 118 ElementButtons [x, y, w, h] on the 1280x720 TE.png Periodic Table surface from /tmp/chemquest/games/glossary/main.tscn
export const GLOSSARY_BUTTON_RECTS: Record<string, [number, number, number, number]> = {
  H: [64.0, 72.0, 56.0, 55.0],
  He: [1165.0, 71.0, 56.0, 55.0],
  Li: [69.0, 137.0, 56.0, 55.0],
  Be: [132.0, 137.0, 56.0, 55.0],
  B: [839.0, 136.0, 56.0, 55.0],
  C: [903.0, 136.0, 56.0, 55.0],
  N: [964.0, 137.0, 56.0, 55.0],
  O: [1030.0, 136.0, 56.0, 55.0],
  F: [1096.0, 136.0, 56.0, 55.0],
  Ne: [1159.0, 136.0, 56.0, 55.0],
  Na: [66.0, 201.0, 56.0, 55.0],
  Mg: [131.0, 201.0, 56.0, 55.0],
  Al: [839.0, 202.0, 56.0, 55.0],
  Si: [903.0, 202.0, 56.0, 55.0],
  P: [967.0, 202.0, 56.0, 55.0],
  S: [1038.0, 202.0, 56.0, 55.0],
  Cl: [1097.0, 200.0, 56.0, 55.0],
  Ar: [1161.0, 201.0, 56.0, 55.0],
  K: [66.0, 265.0, 56.0, 55.0],
  Ca: [132.0, 267.0, 56.0, 55.0],
  Sc: [196.0, 268.0, 56.0, 55.0],
  Ti: [258.0, 266.0, 56.0, 55.0],
  V: [323.0, 264.2, 56.0, 55.0],
  Cr: [387.4, 265.6, 56.0, 55.0],
  Mn: [453.2, 266.0, 56.0, 55.0],
  Fe: [516.6, 264.2, 56.0, 55.0],
  Co: [581.5, 264.7, 56.0, 55.0],
  Ni: [645.8, 264.1, 56.0, 55.0],
  Cu: [711.3, 265.0, 56.0, 55.0],
  Zn: [775.9, 264.4, 56.0, 55.0],
  Ga: [840.6, 263.9, 56.0, 55.0],
  Ge: [904.7, 264.4, 56.0, 55.0],
  As: [970.0, 263.4, 56.0, 55.0],
  Se: [1035.1, 265.0, 56.0, 55.0],
  Br: [1099.3, 263.4, 56.0, 55.0],
  Kr: [1163.9, 263.9, 56.0, 55.0],
  Rb: [63.3, 328.4, 56.0, 55.0],
  Sr: [128.1, 328.0, 56.0, 55.0],
  Y: [192.5, 329.6, 56.0, 55.0],
  Zr: [257.1, 328.4, 56.0, 55.0],
  Nb: [322.3, 328.4, 56.0, 55.0],
  Mo: [387.0, 327.9, 56.0, 55.0],
  Tc: [452.3, 330.2, 56.0, 55.0],
  Ru: [517.4, 329.4, 56.0, 55.0],
  Rh: [582.0, 328.7, 56.0, 55.0],
  Pd: [646.6, 328.7, 56.0, 55.0],
  Ag: [710.5, 328.7, 56.0, 55.0],
  Cd: [775.1, 329.4, 56.0, 55.0],
  In: [840.5, 329.4, 56.0, 55.0],
  Sn: [905.1, 330.2, 56.0, 55.0],
  Sb: [970.3, 329.4, 56.0, 55.0],
  Te: [1034.1, 329.4, 56.0, 55.0],
  I: [1098.6, 328.0, 56.0, 55.0],
  Xe: [1163.8, 329.0, 56.0, 55.0],
  Cs: [63.0, 394.2, 56.0, 55.0],
  Ba: [127.6, 393.2, 56.0, 55.0],
  Hf: [257.6, 393.0, 56.0, 55.0],
  Ta: [322.1, 393.6, 56.0, 55.0],
  W: [387.3, 393.6, 56.0, 55.0],
  Re: [451.3, 395.5, 56.0, 55.0],
  Os: [517.2, 393.6, 56.0, 55.0],
  Ir: [581.7, 393.6, 56.0, 55.0],
  Pt: [646.3, 393.0, 56.0, 55.0],
  Au: [711.5, 394.2, 56.0, 55.0],
  Hg: [774.8, 393.6, 56.0, 55.0],
  Tl: [839.4, 394.2, 56.0, 55.0],
  Pb: [905.2, 394.2, 56.0, 55.0],
  Bi: [969.7, 394.0, 56.0, 55.0],
  Po: [1034.3, 393.6, 56.0, 55.0],
  At: [1099.9, 393.1, 56.0, 55.0],
  Rn: [1164.0, 394.0, 56.0, 55.0],
  Fr: [63.1, 457.8, 56.0, 55.0],
  Ra: [128.3, 457.8, 56.0, 55.0],
  Rf: [257.6, 458.8, 56.0, 55.0],
  RF: [257.6, 458.8, 56.0, 55.0],
  Db: [321.9, 458.3, 56.0, 55.0],
  Sg: [387.6, 458.3, 56.0, 55.0],
  Bh: [451.2, 458.3, 56.0, 55.0],
  Hs: [516.1, 458.3, 56.0, 55.0],
  Mt: [581.3, 458.3, 56.0, 55.0],
  Ds: [645.5, 457.8, 56.0, 55.0],
  Rg: [710.6, 457.8, 56.0, 55.0],
  Cn: [774.8, 458.8, 56.0, 55.0],
  Nh: [840.5, 458.8, 56.0, 55.0],
  Fl: [904.3, 458.8, 56.0, 55.0],
  Mc: [970.5, 459.3, 56.0, 55.0],
  Lv: [1034.6, 458.8, 56.0, 55.0],
  Ts: [1099.3, 459.3, 56.0, 55.0],
  Og: [1164.0, 458.8, 56.0, 55.0],
  La: [63.1, 544.6, 56.0, 55.0],
  Ce: [128.1, 544.5, 56.0, 55.0],
  Pr: [192.3, 544.5, 56.0, 55.0],
  Nd: [257.2, 543.8, 56.0, 55.0],
  Pm: [322.1, 545.2, 56.0, 55.0],
  Sm: [386.3, 543.2, 56.0, 55.0],
  Eu: [452.5, 543.8, 56.0, 55.0],
  Gd: [515.6, 545.2, 56.0, 55.0],
  Tb: [581.2, 545.9, 56.0, 55.0],
  Dy: [646.7, 545.0, 56.0, 55.0],
  Ho: [711.6, 544.5, 56.0, 55.0],
  Er: [775.3, 542.5, 56.0, 55.0],
  Tm: [841.6, 545.0, 56.0, 55.0],
  Yb: [905.8, 542.0, 56.0, 55.0],
  Lu: [970.1, 545.1, 56.0, 55.0],
  Ac: [62.8, 612.0, 56.0, 55.0],
  Th: [127.5, 611.6, 56.0, 55.0],
  Pa: [194.8, 611.4, 56.0, 55.0],
  U: [258.5, 610.0, 56.0, 55.0],
  Np: [322.2, 608.0, 56.0, 55.0],
  Pu: [385.5, 610.1, 56.0, 55.0],
  Am: [452.0, 610.0, 56.0, 55.0],
  Cm: [517.0, 610.1, 56.0, 55.0],
  Bk: [580.6, 610.0, 56.0, 55.0],
  Cf: [646.6, 609.0, 56.0, 55.0],
  Es: [711.6, 609.0, 56.0, 55.0],
  Fm: [776.0, 608.0, 56.0, 55.0],
  Md: [841.9, 610.1, 56.0, 55.0],
  No: [904.5, 610.5, 56.0, 55.0],
  Lr: [969.4, 609.2, 56.0, 55.0],
};

// Standard 18-column Periodic Table layout (row: 1..10, col: 1..18) for atomic numbers 1..118
export function getPeriodicGridPosition(atomicNumber: number): { row: number; col: number } {
  if (atomicNumber === 1) return { row: 1, col: 1 };
  if (atomicNumber === 2) return { row: 1, col: 18 };
  if (atomicNumber >= 3 && atomicNumber <= 4) return { row: 2, col: atomicNumber - 2 };
  if (atomicNumber >= 5 && atomicNumber <= 10) return { row: 2, col: atomicNumber + 8 };
  if (atomicNumber >= 11 && atomicNumber <= 12) return { row: 3, col: atomicNumber - 10 };
  if (atomicNumber >= 13 && atomicNumber <= 18) return { row: 3, col: atomicNumber };
  if (atomicNumber >= 19 && atomicNumber <= 36) return { row: 4, col: atomicNumber - 18 };
  if (atomicNumber >= 37 && atomicNumber <= 54) return { row: 5, col: atomicNumber - 36 };
  if (atomicNumber >= 55 && atomicNumber <= 56) return { row: 6, col: atomicNumber - 54 };
  if (atomicNumber >= 57 && atomicNumber <= 71) return { row: 9, col: atomicNumber - 54 }; // Lanthanides
  if (atomicNumber >= 72 && atomicNumber <= 86) return { row: 6, col: atomicNumber - 68 };
  if (atomicNumber >= 87 && atomicNumber <= 88) return { row: 7, col: atomicNumber - 86 };
  if (atomicNumber >= 89 && atomicNumber <= 103) return { row: 10, col: atomicNumber - 86 }; // Actinides
  if (atomicNumber >= 104 && atomicNumber <= 118) return { row: 7, col: atomicNumber - 100 };
  return { row: 1, col: 1 };
}

let chemFontsLoaded = false;
export function ensureChemQuestFonts() {
  if (chemFontsLoaded || typeof FontFace === 'undefined') return;
  chemFontsLoaded = true;
  const fonts = [
    ['ChemLilita', '/assets/chemquest/LilitaOne-Regular.ttf'],
    ['ChemElectrone', '/assets/chemquest/electrone.regular.ttf'],
    ['ChemRoboto', '/assets/chemquest/Roboto-BoldCondensed.ttf'],
  ] as const;
  for (const [family, url] of fonts) {
    const face = new FontFace(family, `url(${url})`);
    void face.load().then((loaded) => document.fonts.add(loaded)).catch(() => {});
  }
}

let cachedDataset: PuzzleOneDataset | null = null;
export async function loadPuzzleOneDataset(): Promise<PuzzleOneDataset> {
  if (cachedDataset) return cachedDataset;
  const res = await fetch('/assets/chemquest/puzzle1_data.json');
  const data = (await res.json()) as PuzzleOneDataset;
  // Enrich elements with atomic_number & atomic_mass
  data.elements = data.elements.map((el, idx) => {
    const num = el.atomic_number ?? idx + 1;
    return {
      ...el,
      atomic_number: num,
      atomic_mass: ATOMIC_MASS_BY_NUMBER[num] ?? num * 2,
    };
  });
  cachedDataset = data;
  return data;
}
