export type CharacterId = 'Riven' | 'Liora' | 'Zephon';
export type SkillId = 'quickslash' | 'whiplash' | 'soulbreak';
export type PassiveId = 'reversal' | 'stutter' | 'phantom' | 'jumble' | 'erosion';
export type BotPersonality = 'aggressive' | 'defensive' | 'balanced';
export type AnimName = 'idle' | 'hurt' | 'death' | 'quickslash' | 'soulbreak' | 'whiplash';
export type FinishMode = 'buff' | 'debuff' | 'full_power' | 'dnf' | 'tie' | 'no_attack';

export interface CharacterDef {
  id: CharacterId;
  hp: number;
  baseDmg: number;
  innate: 'Bloodlust' | 'Grace' | 'Overdrive';
  description: string;
  accent: string;
}

export interface SkillDef {
  id: SkillId;
  name: string;
  cost: number;
  icon: string;
  scaling: string;
  summary: string;
}

export interface AnimSheetDef {
  src: string;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  frameDuration: number; // seconds per frame
  loop: boolean;
  hitFrames: number[];
  rows: Record<CharacterId, number>;
  /** True for close-range animations that step to opponent's marker */
  stepToTarget: boolean;
}

export const CHARACTERS: Record<CharacterId, CharacterDef> = {
  Riven: {
    id: 'Riven',
    hp: 85,
    baseDmg: 22,
    innate: 'Bloodlust',
    description: 'Deals high damage (-3 HP self-damage per hit; skipped on 2-win streak).',
    accent: '#ef4444',
  },
  Liora: {
    id: 'Liora',
    hp: 100,
    baseDmg: 16,
    innate: 'Grace',
    description: 'Accuracy above 95% heals +3 HP per round (up to 15 HP per match).',
    accent: '#38bdf8',
  },
  Zephon: {
    id: 'Zephon',
    hp: 85,
    baseDmg: 20,
    innate: 'Overdrive',
    description: 'At 9+ Mana gain +5 bonus DMG; typing >80 WPM grants extra Mana.',
    accent: '#f59e0b',
  },
};

export const CHARACTER_LIST: CharacterId[] = ['Riven', 'Liora', 'Zephon'];

export const SKILLS: Record<SkillId, SkillDef> = {
  quickslash: {
    id: 'quickslash',
    name: 'Quickslash',
    cost: 2,
    icon: '/assets/typeduel/quickstrike.webp',
    scaling: 'WPM',
    summary: 'Speed-scaled dash slash (+10% DMG, +20% on streak).',
  },
  whiplash: {
    id: 'whiplash',
    name: 'Whiplash',
    cost: 2,
    icon: '/assets/typeduel/doubleslash.webp',
    scaling: 'ACC',
    summary: 'Accuracy double-slash; drains 1 Mana & deals 2x vs streaks.',
  },
  soulbreak: {
    id: 'soulbreak',
    name: 'Soulbreak',
    cost: 3,
    icon: '/assets/typeduel/horizontalcut.webp',
    scaling: 'WPM + Mana',
    summary: 'Steals 2 Mana on win (+15% DMG at 8+ Mana).',
  },
};

export const SKILL_LIST: SkillId[] = ['quickslash', 'whiplash', 'soulbreak'];

export interface PassiveDef {
  id: PassiveId;
  name: string;
  shortCode: string;
  accent: string;
  triggerLabel: string;
  summary: string;
}

export const PASSIVES: Record<PassiveId, PassiveDef> = {
  reversal: {
    id: 'reversal',
    name: 'Reversal',
    shortCode: 'REV',
    accent: '#f43f5e',
    triggerLabel: 'On Finish First',
    summary:
      "When you finish first, one random untyped word in the opponent's sentence has its letters reversed.",
  },
  jumble: {
    id: 'jumble',
    name: 'Jumble',
    shortCode: 'JMB',
    accent: '#a855f7',
    triggerLabel: 'At 7+ Mana',
    summary:
      "When your Mana reaches 7 or higher, the remaining untyped words in the opponent's sentence are shuffled.",
  },
  phantom: {
    id: 'phantom',
    name: 'Phantom',
    shortCode: 'PHM',
    accent: '#38bdf8',
    triggerLabel: '85%+ / 90%+ Acc (Up to 3x)',
    summary:
      "Randomly swaps two untyped words in the opponent's sentence at round start. Stacks up to 3 times with high accuracy.",
  },
  stutter: {
    id: 'stutter',
    name: 'Stutter',
    shortCode: 'STT',
    accent: '#f59e0b',
    triggerLabel: 'Vs Opponent Streak',
    summary:
      "When the opponent has a win streak, duplicates a random word in their sentence, forcing them to type it twice.",
  },
  erosion: {
    id: 'erosion',
    name: 'Erosion',
    shortCode: 'ERS',
    accent: '#10b981',
    triggerLabel: 'Every 3 Perfect Words',
    summary:
      "Every 3 accurately typed words, replaces a random character in one of the opponent's upcoming words with an underscore (_).",
  },
};

export const PASSIVE_LIST: PassiveId[] = ['reversal', 'jumble', 'phantom', 'stutter', 'erosion'];

/** Sentence-word split helper that preserves the locked prefix up to the end of the current word */
function splitLockedAndUpcomingWords(
  sentence: string,
  typedLength: number,
): { lockedPrefix: string; upcomingWords: string[] } | null {
  let splitPos = typedLength;
  while (splitPos < sentence.length && sentence[splitPos] !== ' ') {
    splitPos += 1;
  }
  while (splitPos < sentence.length && sentence[splitPos] === ' ') {
    splitPos += 1;
  }
  if (splitPos >= sentence.length) return null;
  const lockedPrefix = sentence.slice(0, splitPos);
  const remainder = sentence.slice(splitPos).trim();
  if (!remainder) return null;
  const upcomingWords = remainder.split(/\s+/).filter(Boolean);
  if (upcomingWords.length === 0) return null;
  return { lockedPrefix, upcomingWords };
}

/** Exact port of typing_handler.gd Reversal passive mutation */
export function mutateSentenceReversal(sentence: string, typedLength: number): string | null {
  const split = splitLockedAndUpcomingWords(sentence, typedLength);
  if (!split) return null;
  const candidates = split.upcomingWords
    .map((w, i) => ({ w, i }))
    .filter((item) => item.w.replace(/[^a-zA-Z]/g, '').length >= 3);
  if (candidates.length === 0) return null;
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  const word = pick.w;
  const trailingPunctMatch = word.match(/[.,!?;:]+$/);
  const punct = trailingPunctMatch ? trailingPunctMatch[0] : '';
  const core = punct ? word.slice(0, -punct.length) : word;
  const reversed = core.split('').reverse().join('') + punct;
  if (reversed === word) return null;
  const updated = [...split.upcomingWords];
  updated[pick.i] = reversed;
  return `${split.lockedPrefix}${updated.join(' ')}`;
}

/** Exact port of typing_handler.gd Jumble passive mutation */
export function mutateSentenceJumble(sentence: string, typedLength: number): string | null {
  const split = splitLockedAndUpcomingWords(sentence, typedLength);
  if (!split || split.upcomingWords.length < 2) return null;
  const shuffled = [...split.upcomingWords];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  if (shuffled.join(' ') === split.upcomingWords.join(' ')) {
    [shuffled[0], shuffled[shuffled.length - 1]] = [shuffled[shuffled.length - 1], shuffled[0]];
  }
  return `${split.lockedPrefix}${shuffled.join(' ')}`;
}

/** Exact port of typing_handler.gd Phantom passive mutation */
export function mutateSentencePhantom(
  sentence: string,
  typedLength: number,
  stacks: number,
): string | null {
  const split = splitLockedAndUpcomingWords(sentence, typedLength);
  if (!split || split.upcomingWords.length < 2 || stacks <= 0) return null;
  const words = [...split.upcomingWords];
  const swaps = Math.min(3, stacks);
  for (let s = 0; s < swaps; s++) {
    const idxA = Math.floor(Math.random() * words.length);
    let idxB = Math.floor(Math.random() * words.length);
    if (idxB === idxA) idxB = (idxA + 1) % words.length;
    [words[idxA], words[idxB]] = [words[idxB], words[idxA]];
  }
  return `${split.lockedPrefix}${words.join(' ')}`;
}

/** Exact port of typing_handler.gd Stutter passive mutation */
export function mutateSentenceStutter(sentence: string, typedLength: number): string | null {
  const split = splitLockedAndUpcomingWords(sentence, typedLength);
  if (!split || split.upcomingWords.length === 0) return null;
  const idx = Math.floor(Math.random() * split.upcomingWords.length);
  const words = [...split.upcomingWords];
  words.splice(idx + 1, 0, words[idx]);
  return `${split.lockedPrefix}${words.join(' ')}`;
}

/** Exact port of typing_handler.gd Erosion passive mutation */
export function mutateSentenceErosion(sentence: string, typedLength: number): string | null {
  const split = splitLockedAndUpcomingWords(sentence, typedLength);
  if (!split) return null;
  const candidates = split.upcomingWords
    .map((w, i) => ({ w, i }))
    .filter((item) => item.w.replace(/_/g, '').length >= 2);
  if (candidates.length === 0) return null;
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  const chars = pick.w.split('');
  const validCharIndices = chars
    .map((ch, idx) => ({ ch, idx }))
    .filter((c) => /[a-zA-Z]/.test(c.ch));
  if (validCharIndices.length === 0) return null;
  const chosenChar = validCharIndices[Math.floor(Math.random() * validCharIndices.length)];
  chars[chosenChar.idx] = '_';
  const updated = [...split.upcomingWords];
  updated[pick.i] = chars.join('');
  return `${split.lockedPrefix}${updated.join(' ')}`;
}

/** Exact sprite-sheet geometries extracted from TypeDuel player.tscn & animation_controller.gd */
export const ANIM_SHEETS: Record<AnimName, AnimSheetDef> = {
  idle: {
    src: '/assets/typeduel/character-idle.webp',
    frameWidth: 75,
    frameHeight: 75,
    frameCount: 2,
    frameDuration: 0.22,
    loop: true,
    hitFrames: [],
    rows: { Zephon: 0, Riven: 150, Liora: 300 },
    stepToTarget: false,
  },
  hurt: {
    src: '/assets/typeduel/character-hurt.png',
    frameWidth: 75,
    frameHeight: 75,
    frameCount: 3,
    frameDuration: 0.1,
    loop: false,
    hitFrames: [],
    rows: { Zephon: 0, Riven: 75, Liora: 150 },
    stepToTarget: false,
  },
  death: {
    src: '/assets/typeduel/character-death.webp',
    frameWidth: 75,
    frameHeight: 75,
    frameCount: 5,
    frameDuration: 0.2,
    loop: false,
    hitFrames: [],
    rows: { Zephon: 0, Riven: 75, Liora: 150 },
    stepToTarget: false,
  },
  quickslash: {
    src: '/assets/typeduel/character-quickslash.png',
    frameWidth: 811,
    frameHeight: 75,
    frameCount: 11,
    frameDuration: 0.067,
    loop: false,
    hitFrames: [7],
    rows: { Zephon: 0, Riven: 75, Liora: 150 },
    stepToTarget: false,
  },
  soulbreak: {
    src: '/assets/typeduel/character-soulbreak.webp',
    frameWidth: 100,
    frameHeight: 100,
    frameCount: 6,
    frameDuration: 0.1,
    loop: false,
    hitFrames: [2],
    rows: { Zephon: 0, Riven: 100, Liora: 200 },
    stepToTarget: true,
  },
  whiplash: {
    src: '/assets/typeduel/character-whipsplash.png',
    frameWidth: 100,
    frameHeight: 100,
    frameCount: 13,
    frameDuration: 0.067,
    loop: false,
    hitFrames: [3, 9],
    rows: { Zephon: 0, Riven: 100, Liora: 200 },
    stepToTarget: true,
  },
};

export const SFX_PATHS = {
  draw: '/assets/typeduel/sfx/weapons-sword-draw-fast-01.ogg',
  hit1: '/assets/typeduel/sfx/weapons-sword-hit-flesh-bone-01.ogg',
  hit2: '/assets/typeduel/sfx/weapons-sword-hit-flesh-bone-02.ogg',
  deathFemale: '/assets/typeduel/sfx/human-vocal-female-02-death-02.ogg',
  deathMale: '/assets/typeduel/sfx/human-vocal-male-death-short-01.ogg',
} as const;

export const BOT_NAMES = [
  'ShadowType',
  'PixelFury',
  'CodeBlade',
  'NeonStrike',
  'CyberWolf',
  'DigitalStorm',
  'ByteForce',
  'DataKnight',
  'LogicEdge',
  'VoidRunner',
  'FluxCaster',
  'GridWalker',
  'PulseFang',
  'RiftBlade',
  'CoreBreaker',
];

export const BOT_PERSONALITIES: Record<
  BotPersonality,
  { wpmMultiplier: number; accuracyBase: number; label: string }
> = {
  aggressive: { wpmMultiplier: 1.15, accuracyBase: 0.87, label: 'Aggressive' },
  defensive: { wpmMultiplier: 0.88, accuracyBase: 0.96, label: 'Defensive' },
  balanced: { wpmMultiplier: 1.0, accuracyBase: 0.92, label: 'Balanced' },
};

/** Exact sentence corpus from TypeDuel assets/data/sentences.json */
export const SENTENCES: string[] = [
  'The quick brown fox jumps over the lazy dog.',
  'Typing is a fundamental skill in the digital age.',
  'Practice makes perfect when it comes to speed and accuracy.',
  'A journey of a thousand miles begins with a single step.',
  'Coding is the language of the future.',
  'The early bird catches the worm.',
  'An apple a day keeps the doctor away.',
  'To be or not to be, that is the question.',
  'All that we are is the result of what we have thought.',
  'The only way to do great work is to love what you do.',
  'Success is not final, failure is not fatal: it is the courage to continue that counts.',
  'Strive not to be a success, but rather to be of value.',
  'In the end, we will remember not the words of our enemies, but the silence of our friends.',
  'The difference between ordinary and extraordinary is that little extra.',
  "Life is what happens when you're busy making other plans.",
  'The future belongs to those who believe in the beauty of their dreams.',
  'It is during our darkest moments that we must focus to see the light.',
  'Do not go where the path may lead, go instead where there is no path and leave a trail.',
  'The mind is everything. What you think you become.',
  'It is better to fail in originality than to succeed in imitation.',
  "The more I learn, the more I realize how much I don't know.",
  "I have not failed. I've just found 10,000 ways that won't work.",
  'The only limit to our realization of tomorrow will be our doubts of today.',
  'The real test is not whether you are afraid of the dark, but how long you stay in it.',
  "Life shrinks or expands in proportion to one's courage.",
  'The grass is always greener on the other side of the fence.',
  "Where there's a will, there's a way.",
  'Actions speak louder than words.',
  "Don't judge a book by its cover.",
  'Necessity is the mother of invention.',
  'Two heads are better than one.',
  'Many hands make light work.',
  'Every cloud has a silver lining.',
  'A stitch in time saves nine.',
  'Honesty is the best policy.',
  'Practice what you preach.',
  'Look before you leap.',
  'When in Rome, do as the Romans do.',
  'Birds of a feather flock together.',
  'Strike while the iron is hot.',
  'Slow and steady wins the race.',
];

export interface BotConfig {
  name: string;
  character: CharacterId;
  personality: BotPersonality;
  skills: SkillId[];
  passive: PassiveId;
  wpm: number;
  accuracy: number;
}

export function createBotOpponent(
  playerChar: CharacterId,
  preferredPersonality?: BotPersonality,
): BotConfig {
  const personalities: BotPersonality[] = ['aggressive', 'defensive', 'balanced'];
  const personality =
    preferredPersonality ?? personalities[Math.floor(Math.random() * personalities.length)];
  const pCfg = BOT_PERSONALITIES[personality];

  // Pick a different character from the player when possible for visual contrast
  const others = CHARACTER_LIST.filter((c) => c !== playerChar);
  const character = others[Math.floor(Math.random() * others.length)] ?? 'Zephon';

  const baseWpm = 44 + Math.random() * 14; // Accessible & exciting 44–58 WPM base
  const wpm = Math.round(Math.max(32, Math.min(72, baseWpm * pCfg.wpmMultiplier)));
  const accuracy = Math.min(0.99, Math.max(0.82, pCfg.accuracyBase + (Math.random() - 0.5) * 0.06));
  const name = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];

  const skills: SkillId[] =
    personality === 'aggressive'
      ? ['quickslash', 'soulbreak']
      : personality === 'defensive'
        ? ['whiplash', 'quickslash']
        : ['quickslash', 'whiplash'];

  const passive: PassiveId =
    personality === 'aggressive'
      ? 'reversal'
      : personality === 'defensive'
        ? 'stutter'
        : PASSIVE_LIST[Math.floor(Math.random() * PASSIVE_LIST.length)];

  return { name, character, personality, skills, passive, wpm, accuracy };
}

export function selectBotSkill(
  bot: BotConfig,
  botMana: number,
  playerHp: number,
  playerStreak: number,
  botStreak: number,
): SkillId | '' {
  const affordable = bot.skills.filter((s) => SKILLS[s].cost <= botMana);
  if (affordable.length === 0) return '';

  if (bot.personality === 'aggressive') {
    if (affordable.includes('soulbreak') && (botStreak >= 1 || playerHp < 40)) return 'soulbreak';
    if (affordable.includes('quickslash')) return 'quickslash';
    return affordable[0];
  }
  if (bot.personality === 'defensive') {
    if (affordable.includes('whiplash') && playerStreak >= 1) return 'whiplash';
    if (affordable.includes('soulbreak') && botMana >= 8) return 'soulbreak';
    if (affordable.includes('quickslash') && botMana >= 4) return 'quickslash';
    return '';
  }
  if (affordable.includes('whiplash') && playerStreak >= 2) return 'whiplash';
  if (affordable.includes('quickslash') && botStreak >= 1) return 'quickslash';
  if (affordable.includes('soulbreak') && botMana >= 8) return 'soulbreak';
  if (affordable.includes('quickslash') && botMana >= 2) return 'quickslash';
  return '';
}

export interface CombatState {
  playerChar: CharacterId;
  botChar: CharacterId;
  playerHp: number;
  playerMaxHp: number;
  botHp: number;
  botMaxHp: number;
  playerMana: number;
  botMana: number;
  playerStreak: number;
  botStreak: number;
  playerLioraHealTotal: number;
  botLioraHealTotal: number;
}

export interface ActorResolveOutput {
  damageDealt: number;
  selfHpDelta: number;
  log: string[];
}

export interface RoundResolution {
  playerDmg: number;
  botDmg: number;
  playerSelfHpDelta: number;
  botSelfHpDelta: number;
  nextState: CombatState;
  summary: string[];
}

/** Exact port of SkillsManager.gd resolve_round for both Player and AI Bot */
export function resolveCombatRound(
  state: CombatState,
  playerParams: {
    wpm: number;
    accuracy: number;
    typos: number;
    finishMode: FinishMode;
    skill: SkillId | '';
    manaBeforeSpend: number;
  },
  botParams: {
    wpm: number;
    accuracy: number;
    typos: number;
    finishMode: FinishMode;
    skill: SkillId | '';
    manaBeforeSpend: number;
  },
): RoundResolution {
  const next: CombatState = { ...state };
  const summary: string[] = [];

  if (playerParams.finishMode === 'no_attack') {
    // Refund any spent mana if neither player finished before timeout (GAME_DESIGN.md Section 3)
    if (playerParams.skill) {
      next.playerMana = Math.min(10, next.playerMana + SKILLS[playerParams.skill].cost);
    }
    if (botParams.skill) {
      next.botMana = Math.min(10, next.botMana + SKILLS[botParams.skill].cost);
    }
    next.playerHp = Math.max(0, next.playerHp - 5);
    next.botHp = Math.max(0, next.botHp - 5);
    summary.push('Time expired! Both fighters suffer -5 HP (spent Mana refunded).');
    return {
      playerDmg: 0,
      botDmg: 0,
      playerSelfHpDelta: -5,
      botSelfHpDelta: -5,
      nextState: next,
      summary,
    };
  }

  const resolveActor = (
    role: 'player' | 'bot',
    p: typeof playerParams,
    updateStreaks: boolean,
  ): ActorResolveOutput => {
    const log: string[] = [];
    const charDef = CHARACTERS[role === 'player' ? next.playerChar : next.botChar];
    const base = charDef.baseDmg;
    const wpmMod = (p.wpm - 40) / 100;
    const accMod = (p.accuracy - 80) / 100;
    const typoPenalty = p.typos * 2;
    const won = p.finishMode === 'buff' || p.finishMode === 'full_power' || p.finishMode === 'tie';
    const fullPower = p.finishMode === 'full_power';

    if (p.finishMode === 'dnf') {
      if (updateStreaks) {
        if (role === 'player') {
          next.botStreak += 1;
          next.playerStreak = 0;
        } else {
          next.playerStreak += 1;
          next.botStreak = 0;
        }
      }
      log.push(`${role === 'player' ? 'You' : 'AI'} DNF (0 DMG)`);
      return { damageDealt: 0, selfHpDelta: 0, log };
    }

    let dmg = 0;
    let selfHpDelta = 0;
    const myStreak = role === 'player' ? next.playerStreak : next.botStreak;
    const oppStreak = role === 'player' ? next.botStreak : next.playerStreak;

    if (!p.skill) {
      if (won) {
        dmg = Math.max(0, Math.ceil(base * (1 + wpmMod) - typoPenalty));
        log.push(`Base Strike: ${dmg} DMG`);
      } else {
        dmg = 0;
      }
    } else if (p.skill === 'quickslash') {
      dmg = Math.max(0, Math.ceil(base * (1 + wpmMod) - typoPenalty));
      if (won) {
        dmg = Math.ceil(dmg * (myStreak >= 1 ? 1.2 : 1.1));
        if (fullPower) dmg = Math.ceil(dmg * 1.2);
      } else {
        dmg = oppStreak >= 1 ? 0 : Math.ceil(dmg * 0.9);
      }
      log.push(`Quickslash: ${dmg} DMG`);
    } else if (p.skill === 'whiplash') {
      dmg = Math.max(0, Math.ceil(base * (1 + accMod) - typoPenalty));
      if (won) {
        dmg = Math.ceil(dmg * (oppStreak >= 1 && !fullPower ? 2.0 : 1.15));
        const burn = fullPower ? 2 : 1;
        if (role === 'player') next.botMana = Math.max(0, next.botMana - burn);
        else next.playerMana = Math.max(0, next.playerMana - burn);
        log.push(`Whiplash: ${dmg} DMG (-${burn} enemy Mana)`);
      } else {
        dmg = Math.ceil(dmg * 0.85);
        if (role === 'player') next.playerMana = Math.max(0, next.playerMana - 1);
        else next.botMana = Math.max(0, next.botMana - 1);
        log.push(`Whiplash: ${dmg} DMG`);
      }
    } else if (p.skill === 'soulbreak') {
      dmg = Math.max(0, Math.ceil(base * (1 + wpmMod) - typoPenalty));
      const curMana = role === 'player' ? next.playerMana : next.botMana;
      if (curMana >= 8) dmg = Math.ceil(dmg * 1.15);
      if (won) {
        const steal = fullPower ? 4 : 2;
        if (role === 'player') {
          next.botMana = Math.max(0, next.botMana - steal);
          next.playerMana = Math.min(10, next.playerMana + steal);
        } else {
          next.playerMana = Math.max(0, next.playerMana - steal);
          next.botMana = Math.min(10, next.botMana + steal);
        }
        log.push(`Soulbreak: ${dmg} DMG (stole ${steal} Mana)`);
      } else {
        if (role === 'player') {
          next.botMana = Math.min(10, next.botMana + 2);
          next.playerMana = Math.max(0, next.playerMana - 2);
        } else {
          next.playerMana = Math.min(10, next.playerMana + 2);
          next.botMana = Math.max(0, next.botMana - 2);
        }
        log.push(`Soulbreak: ${dmg} DMG`);
      }
    }

    if (updateStreaks) {
      if (won) {
        if (role === 'player') {
          next.playerStreak += 1;
          next.botStreak = 0;
        } else {
          next.botStreak += 1;
          next.playerStreak = 0;
        }
      } else {
        if (role === 'player') {
          next.botStreak += 1;
          next.playerStreak = 0;
        } else {
          next.playerStreak += 1;
          next.botStreak = 0;
        }
      }
    }

    // Character Innate Abilities
    if (charDef.innate === 'Bloodlust' && dmg > 0) {
      const streakNow = role === 'player' ? next.playerStreak : next.botStreak;
      if (streakNow === 2) {
        if (role === 'player') next.playerStreak = 0;
        else next.botStreak = 0;
        log.push('Bloodlust streak: self-damage negated!');
      } else {
        selfHpDelta -= 3;
        log.push('Bloodlust: -3 HP recoil');
      }
    } else if (charDef.innate === 'Grace') {
      const healTotal = role === 'player' ? next.playerLioraHealTotal : next.botLioraHealTotal;
      if (p.accuracy > 95 && healTotal < 15) {
        const heal = Math.min(3, 15 - healTotal);
        selfHpDelta += heal;
        if (role === 'player') next.playerLioraHealTotal += heal;
        else next.botLioraHealTotal += heal;
        log.push(`Grace: +${heal} HP`);
      }
    } else if (charDef.innate === 'Overdrive') {
      if (p.manaBeforeSpend >= 9 && dmg > 0) {
        dmg += 5;
        log.push('Overdrive: +5 bonus DMG!');
      }
    }

    return { damageDealt: Math.max(0, dmg), selfHpDelta, log };
  };

  const pRes = resolveActor('player', playerParams, true);
  const bRes = resolveActor('bot', botParams, false);

  // Apply damage first, then self heal/recoil (exact order from combat_resolver.gd)
  if (pRes.damageDealt > 0) next.botHp = Math.max(0, next.botHp - pRes.damageDealt);
  if (bRes.damageDealt > 0) next.playerHp = Math.max(0, next.playerHp - bRes.damageDealt);
  if (pRes.selfHpDelta !== 0) {
    next.playerHp = Math.max(0, Math.min(next.playerMaxHp, next.playerHp + pRes.selfHpDelta));
  }
  if (bRes.selfHpDelta !== 0) {
    next.botHp = Math.max(0, Math.min(next.botMaxHp, next.botHp + bRes.selfHpDelta));
  }

  summary.push(...pRes.log, ...bRes.log);

  return {
    playerDmg: pRes.damageDealt,
    botDmg: bRes.damageDealt,
    playerSelfHpDelta: pRes.selfHpDelta,
    botSelfHpDelta: bRes.selfHpDelta,
    nextState: next,
    summary,
  };
}
