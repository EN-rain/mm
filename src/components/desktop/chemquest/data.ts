export interface ChemElement {
  name: string;
  symbol: string;
  atomic_number?: number;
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

export type QuestId = 'find_wiz' | 'read_books' | 'finish_book1' | 'after_book1' | 'demo_done';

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
  demo_done: {
    id: 'demo_done',
    title: 'Demo Complete',
    description: 'You completed the Hometown quest and mastered Book I: The Nature of Elements.',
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
    'Your next task awaits in the full version: Book II — the art of creation, where elements become one. Thank you for playing the ChemQuest Demo!',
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
  cachedDataset = data;
  return data;
}
