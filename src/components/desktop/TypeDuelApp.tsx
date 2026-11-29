import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { speakerSpatialAudio } from '../../scene/speakerSpatialAudio';
import {
  ArenaCanvas,
  preloadTypeDuelAssets,
  type FighterAnimCommand,
  type FloatingTextEvent,
  type HitBurstEvent,
} from './typeduel/ArenaCanvas';
import {
  ANIM_SHEETS,
  BOT_PERSONALITIES,
  CHARACTER_LIST,
  CHARACTERS,
  createBotOpponent,
  mutateSentenceErosion,
  mutateSentenceJumble,
  mutateSentencePhantom,
  mutateSentenceReversal,
  mutateSentenceStutter,
  PASSIVE_LIST,
  PASSIVES,
  resolveCombatRound,
  selectBotSkill,
  SENTENCES,
  SFX_PATHS,
  SKILL_LIST,
  SKILLS,
  type AnimName,
  type BotConfig,
  type BotPersonality,
  type CharacterId,
  type CombatState,
  type FinishMode,
  type PassiveId,
  type SkillId,
} from './typeduel/data';

type MatchPhase = 'SKILL_SELECT' | 'TYPING' | 'RESOLVING' | 'GAME_OVER';

const SKILL_SELECT_SECONDS = 6;
const ROUND_LIMIT_SECONDS = 60;
const SNAP_LIMIT_SECONDS = 5; // Matches GAME_DESIGN.md 5-second grace timer after opponent finishes

let fontLoaded = false;
function ensurePixelFonts() {
  if (fontLoaded || typeof FontFace === 'undefined') return;
  fontLoaded = true;
  const f1 = new FontFace('PixelOperatorHB', 'url(/assets/typeduel/PixelOperatorHB.ttf)');
  const f2 = new FontFace('PixelOperatorBold', 'url(/assets/typeduel/PixelOperator-Bold.ttf)');
  void f1.load().then((face) => document.fonts.add(face)).catch(() => {});
  void f2.load().then((face) => document.fonts.add(face)).catch(() => {});
}

function makeInitialCombat(playerChar: CharacterId, botChar: CharacterId): CombatState {
  return {
    playerChar,
    botChar,
    playerHp: CHARACTERS[playerChar].hp,
    playerMaxHp: CHARACTERS[playerChar].hp,
    botHp: CHARACTERS[botChar].hp,
    botMaxHp: CHARACTERS[botChar].hp,
    playerMana: 2,
    botMana: 2,
    playerStreak: 0,
    botStreak: 0,
    playerLioraHealTotal: 0,
    botLioraHealTotal: 0,
  };
}

export function TypeDuelApp() {
  const [playerChar, setPlayerChar] = useState<CharacterId>('Riven');
  const [equippedSkills, setEquippedSkills] = useState<[SkillId, SkillId]>([
    'quickslash',
    'whiplash',
  ]);
  const [equippedPassive, setEquippedPassive] = useState<PassiveId>('reversal');
  const [bot, setBot] = useState<BotConfig>(() => createBotOpponent('Riven'));
  const [combat, setCombat] = useState<CombatState>(() =>
    makeInitialCombat('Riven', bot.character),
  );

  const [phase, setPhase] = useState<MatchPhase>('SKILL_SELECT');
  const [roundNum, setRoundNum] = useState(1);
  const [skillTimer, setSkillTimer] = useState(SKILL_SELECT_SECONDS);
  const [roundTimer, setRoundTimer] = useState(ROUND_LIMIT_SECONDS);
  const [snapTimer, setSnapTimer] = useState<number | null>(null);
  const [chosenSkill, setChosenSkill] = useState<SkillId | ''>('');
  const [botChosenSkill, setBotChosenSkill] = useState<SkillId | ''>('');

  // Typing state
  const [sentence, setSentence] = useState('');
  const [typedStatuses, setTypedStatuses] = useState<boolean[]>([]);
  const [typos, setTypos] = useState(0);
  const [playerWpm, setPlayerWpm] = useState(0);
  const [playerFinished, setPlayerFinished] = useState(false);
  const [accuracyWarning, setAccuracyWarning] = useState<string | null>(null);
  const [passiveAlert, setPassiveAlert] = useState<string | null>(null);

  // Bot live typing state
  const [botProgress, setBotProgress] = useState(0);
  const [botWpm, setBotWpm] = useState(0);
  const [botFinished, setBotFinished] = useState(false);

  // UI, Pause & Loadout (custom_room.tscn + game_hud.gd pause panel)
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [bannerText, setBannerText] = useState('Choose a skill for Round 1');
  const [winner, setWinner] = useState<'player' | 'bot' | null>(null);
  const [showLoadout, setShowLoadout] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [tutorialTab, setTutorialTab] = useState<'drill' | 'skills' | 'passives' | 'fighters'>(
    'drill',
  );
  const [drillTyped, setDrillTyped] = useState<boolean[]>([]);
  const [drillTypos, setDrillTypos] = useState(0);
  const [drillWpm, setDrillWpm] = useState(0);
  const [drillMana, setDrillMana] = useState(2);
  const drillStartMsRef = useRef<number | null>(null);
  const drillWordTyposRef = useRef(0);
  const drillCleanWordsRef = useRef(0);
  const DRILL_SENTENCE = 'strike fast and true';
  const [draftChar, setDraftChar] = useState<CharacterId>('Riven');
  const [draftSkills, setDraftSkills] = useState<SkillId[]>(['quickslash', 'whiplash']);
  const [draftPassive, setDraftPassive] = useState<PassiveId>('reversal');
  const [draftBotPersonality, setDraftBotPersonality] = useState<BotPersonality>('balanced');
  const [hoverInfoText, setHoverInfoText] = useState<string>('');

  // Match telemetry for end screen
  const [peakWpm, setPeakWpm] = useState(0);
  const [totalCharsTyped, setTotalCharsTyped] = useState(0);
  const [totalTyposMatch, setTotalTyposMatch] = useState(0);
  const [playerPhantomStacks, setPlayerPhantomStacks] = useState(0);
  const [botPhantomStacks, setBotPhantomStacks] = useState(0);

  // Canvas animation commands & FX
  const cmdCounterRef = useRef(1);
  const nextId = () => {
    cmdCounterRef.current += 1;
    return cmdCounterRef.current;
  };
  const [playerAnim, setPlayerAnim] = useState<FighterAnimCommand>({ id: 0, anim: 'idle' });
  const [botAnim, setBotAnim] = useState<FighterAnimCommand>({ id: 0, anim: 'idle' });
  const [floatingEvents, setFloatingEvents] = useState<FloatingTextEvent[]>([]);
  const [hitBursts, setHitBursts] = useState<HitBurstEvent[]>([]);

  // Boot loading screen state
  const [isBooting, setIsBooting] = useState(true);
  const [bootProgress, setBootProgress] = useState(0);
  const [bootFadeOut, setBootFadeOut] = useState(false);

  // Mutable refs for accurate 60fps simulation & timer closures
  const combatRef = useRef(combat);
  combatRef.current = combat;
  const botRef = useRef(bot);
  botRef.current = bot;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const showLoadoutRef = useRef(showLoadout);
  showLoadoutRef.current = showLoadout;
  const showTutorialRef = useRef(showTutorial);
  showTutorialRef.current = showTutorial;
  const tutorialTabRef = useRef(tutorialTab);
  tutorialTabRef.current = tutorialTab;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const isBootingRef = useRef(isBooting);
  isBootingRef.current = isBooting;
  const equippedPassiveRef = useRef(equippedPassive);
  equippedPassiveRef.current = equippedPassive;
  const playerPhantomRef = useRef(playerPhantomStacks);
  playerPhantomRef.current = playerPhantomStacks;
  const botPhantomRef = useRef(botPhantomStacks);
  botPhantomRef.current = botPhantomStacks;

  const roundStartMsRef = useRef(0);
  const firstKeystrokeMsRef = useRef<number | null>(null);
  const playerFinishMsRef = useRef<number | null>(null);
  const botFinishMsRef = useRef<number | null>(null);
  const playerFinalWpmRef = useRef(0);
  const botFinalWpmRef = useRef(0);
  const playerWordAccCountRef = useRef(0);
  const botWordStepsGrantedRef = useRef(0);
  const botErosionStepsGrantedRef = useRef(0);
  const playerJumbleFiredRef = useRef(false);
  const botJumbleFiredRef = useRef(false);
  const playerManaBeforeSpendRef = useRef(2);
  const botManaBeforeSpendRef = useRef(2);
  const chosenSkillRef = useRef<SkillId | ''>('');
  const botChosenSkillRef = useRef<SkillId | ''>('');
  const sentenceRef = useRef('');
  const typedStatusesRef = useRef<boolean[]>([]);
  const typosRef = useRef(0);
  const typosInCurrentWordRef = useRef(0);
  const botTyposRef = useRef(0);
  const botTargetSecRef = useRef(10);
  const resolvingRef = useRef(false);
  const timeoutsRef = useRef<number[]>([]);
  const usedSentenceIdxRef = useRef<Set<number>>(new Set());
  const hiddenInputRef = useRef<HTMLInputElement | null>(null);
  const passiveAlertTimerRef = useRef<number | null>(null);

  const showPassiveNotification = useCallback((msg: string) => {
    setPassiveAlert(msg);
    if (passiveAlertTimerRef.current) window.clearTimeout(passiveAlertTimerRef.current);
    passiveAlertTimerRef.current = window.setTimeout(() => setPassiveAlert(null), 2600);
  }, []);

  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timeoutsRef.current = timeoutsRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timeoutsRef.current.push(id);
    return id;
  }, []);

  const clearAllTimeouts = useCallback(() => {
    for (const id of timeoutsRef.current) {
      window.clearTimeout(id);
    }
    timeoutsRef.current = [];
  }, []);

  const playSfx = useCallback((key: keyof typeof SFX_PATHS, volume = 0.55) => {
    if (mutedRef.current) return;
    speakerSpatialAudio.playFromSpeaker(SFX_PATHS[key], volume);
  }, []);

  const pushFloat = useCallback((side: 'player' | 'bot', text: string, color: string) => {
    setFloatingEvents((prev) => [...prev.slice(-10), { id: nextId(), side, text, color }]);
  }, []);

  const pushHitBurst = useCallback((side: 'player' | 'bot') => {
    setHitBursts((prev) => [...prev.slice(-6), { id: nextId(), side }]);
  }, []);

  const pickSentence = useCallback(() => {
    if (usedSentenceIdxRef.current.size >= SENTENCES.length) {
      usedSentenceIdxRef.current.clear();
    }
    let idx = Math.floor(Math.random() * SENTENCES.length);
    while (usedSentenceIdxRef.current.has(idx)) {
      idx = (idx + 1) % SENTENCES.length;
    }
    usedSentenceIdxRef.current.add(idx);
    return SENTENCES[idx];
  }, []);

  // Preload assets & fonts
  useEffect(() => {
    ensurePixelFonts();
    preloadTypeDuelAssets();

    let cancelled = false;
    const coreSprites = [
      '/assets/typeduel/game-logo.webp',
      '/assets/typeduel/colosseum-bg.webp',
      ...SKILL_LIST.map((s) => SKILLS[s].icon),
      ...Object.values(ANIM_SHEETS).map((s) => s.src),
    ];

    let loaded = 0;
    const total = coreSprites.length;
    const imgPromises = coreSprites.map(
      (src) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = img.onerror = () => {
            loaded += 1;
            if (!cancelled) {
              setBootProgress((prev) => Math.max(prev, Math.round((loaded / total) * 85)));
            }
            resolve();
          };
          img.src = src;
        }),
    );

    const startMs = performance.now();
    const minDurationMs = 1500;
    const tickId = window.setInterval(() => {
      if (cancelled) return;
      const elapsed = performance.now() - startMs;
      const timePct = Math.min(96, Math.round((elapsed / minDurationMs) * 96));
      setBootProgress((prev) => Math.max(prev, timePct));
    }, 40);

    void Promise.all([
      Promise.all(imgPromises),
      new Promise<void>((r) => window.setTimeout(r, minDurationMs)),
    ]).then(() => {
      if (cancelled) return;
      window.clearInterval(tickId);
      setBootProgress(100);
      window.setTimeout(() => {
        if (cancelled) return;
        setBootFadeOut(true);
        window.setTimeout(() => {
          if (!cancelled) setIsBooting(false);
        }, 380);
      }, 220);
    });

    return () => {
      cancelled = true;
      window.clearInterval(tickId);
      clearAllTimeouts();
      if (passiveAlertTimerRef.current) window.clearTimeout(passiveAlertTimerRef.current);
    };
  }, [clearAllTimeouts]);

  // Begin typing phase for the current round (with round-start passives: Phantom, Stutter, Jumble check)
  const beginTypingPhase = useCallback(() => {
    if (phaseRef.current !== 'SKILL_SELECT') return;

    const curCombat = combatRef.current;
    const curBot = botRef.current;
    botManaBeforeSpendRef.current = curCombat.botMana;
    const aiSkill = selectBotSkill(
      curBot,
      curCombat.botMana,
      curCombat.playerHp,
      curCombat.playerStreak,
      curCombat.botStreak,
    );

    if (aiSkill) {
      const cost = SKILLS[aiSkill].cost;
      const updated = { ...curCombat, botMana: Math.max(0, curCombat.botMana - cost) };
      combatRef.current = updated;
      setCombat(updated);
    }
    botChosenSkillRef.current = aiSkill;
    setBotChosenSkill(aiSkill);

    let nextSentence = pickSentence();
    const alerts: string[] = [];

    // Compute bot target completion time from BotManager.gd formula
    const baseWords = nextSentence.length / 5;
    const variation = 1 + (Math.random() - 0.5) * 0.24;
    let botSec = Math.max(3.8, (baseWords / curBot.wpm) * 60 * variation);

    // 1. Round-Start Passive: STUTTER (triggers if opponent has a win streak >= 1)
    if (curBot.passive === 'stutter' && curCombat.playerStreak >= 1) {
      const mutated = mutateSentenceStutter(nextSentence, 0);
      if (mutated) {
        nextSentence = mutated;
        alerts.push(`${curBot.name}'s STUTTER duplicated a word in your sentence!`);
        pushFloat('player', 'STUTTER!', '#f59e0b');
      }
    }
    if (equippedPassiveRef.current === 'stutter' && curCombat.botStreak >= 1) {
      botSec += 1.15;
      alerts.push(`Your STUTTER duplicated a word in ${curBot.name}'s sentence!`);
      pushFloat('bot', 'STUTTER!', '#f59e0b');
    }

    // 2. Round-Start Passive: PHANTOM (triggers if owner has >= 1 Phantom stack)
    if (curBot.passive === 'phantom' && botPhantomRef.current > 0) {
      const mutated = mutateSentencePhantom(nextSentence, 0, botPhantomRef.current);
      if (mutated) {
        nextSentence = mutated;
        alerts.push(
          `${curBot.name}'s PHANTOM (×${botPhantomRef.current}) swapped words in your sentence!`,
        );
        pushFloat('player', `PHANTOM ×${botPhantomRef.current}!`, '#38bdf8');
      }
    }
    if (equippedPassiveRef.current === 'phantom' && playerPhantomRef.current > 0) {
      botSec += 0.65 * playerPhantomRef.current;
      alerts.push(
        `Your PHANTOM (×${playerPhantomRef.current}) swapped words in ${curBot.name}'s sentence!`,
      );
      pushFloat('bot', `PHANTOM ×${playerPhantomRef.current}!`, '#38bdf8');
    }

    botTargetSecRef.current = botSec;
    sentenceRef.current = nextSentence;
    typedStatusesRef.current = [];
    typosRef.current = 0;
    typosInCurrentWordRef.current = 0;
    botTyposRef.current = 0;
    playerWordAccCountRef.current = 0;
    botWordStepsGrantedRef.current = 0;
    botErosionStepsGrantedRef.current = 0;
    playerJumbleFiredRef.current = false;
    botJumbleFiredRef.current = false;
    playerFinishMsRef.current = null;
    botFinishMsRef.current = null;
    firstKeystrokeMsRef.current = null;
    playerFinalWpmRef.current = 0;
    botFinalWpmRef.current = 0;
    resolvingRef.current = false;
    roundStartMsRef.current = performance.now();

    if (alerts.length > 0) {
      showPassiveNotification(alerts.join(' • '));
    }

    setSentence(nextSentence);
    setTypedStatuses([]);
    setTypos(0);
    setPlayerWpm(0);
    setPlayerFinished(false);
    setAccuracyWarning(null);
    setBotProgress(0);
    setBotWpm(0);
    setBotFinished(false);
    setRoundTimer(ROUND_LIMIT_SECONDS);
    setSnapTimer(null);
    setBannerText('Type the sentence faster than your opponent!');
    setPhase('TYPING');
    window.setTimeout(() => hiddenInputRef.current?.focus(), 40);
  }, [pickSentence, pushFloat, showPassiveNotification]);

  const startSkillSelect = useCallback((nextRound: number) => {
    chosenSkillRef.current = '';
    botChosenSkillRef.current = '';
    playerManaBeforeSpendRef.current = combatRef.current.playerMana;
    botManaBeforeSpendRef.current = combatRef.current.botMana;
    setChosenSkill('');
    setBotChosenSkill('');
    setAccuracyWarning(null);
    setSkillTimer(SKILL_SELECT_SECONDS);
    setRoundNum(nextRound);
    setBannerText(`Round ${nextRound} — Pick a skill ([1]/[2]) or press Space to skip`);
    setPlayerAnim({ id: nextId(), anim: 'idle' });
    setBotAnim({ id: nextId(), anim: 'idle' });
    setPhase('SKILL_SELECT');
  }, []);

  const playAttackSequence = useCallback(
    (
      attacker: 'player' | 'bot',
      skill: SkillId | '',
      dmg: number,
      targetDiesAfter: boolean,
    ): Promise<void> => {
      return new Promise((resolve) => {
        const animName: AnimName = skill || 'quickslash';
        const sheet = ANIM_SHEETS[animName];
        const durationMs = Math.round(sheet.frameCount * sheet.frameDuration * 1000) + 120;
        const defender = attacker === 'player' ? 'bot' : 'player';
        let hitApplied = false;

        playSfx('draw', 0.45);

        const triggerImpact = () => {
          playSfx(animName === 'whiplash' ? 'hit2' : 'hit1', 0.6);
          pushHitBurst(defender);

          if (!hitApplied) {
            hitApplied = true;
            if (dmg > 0) {
              pushFloat(defender, `-${dmg}`, '#f87171');
            } else {
              pushFloat(defender, 'BLOCKED', '#cbd5e1');
            }
          }

          const setDefAnim = defender === 'player' ? setPlayerAnim : setBotAnim;
          setDefAnim({
            id: nextId(),
            anim: 'hurt',
            onComplete: () => {
              if (targetDiesAfter) {
                const defChar =
                  defender === 'player' ? combatRef.current.playerChar : combatRef.current.botChar;
                playSfx(defChar === 'Zephon' ? 'deathMale' : 'deathFemale', 0.55);
                setDefAnim({ id: nextId(), anim: 'death' });
              } else {
                setDefAnim({ id: nextId(), anim: 'idle' });
              }
            },
          });
        };

        const setAtkAnim = attacker === 'player' ? setPlayerAnim : setBotAnim;
        setAtkAnim({
          id: nextId(),
          anim: animName,
          stepToTarget: sheet.stepToTarget,
          onHit: triggerImpact,
          onComplete: () => {
            setAtkAnim({ id: nextId(), anim: 'idle' });
          },
        });

        scheduleTimeout(resolve, Math.max(durationMs, 650));
      });
    },
    [playSfx, pushFloat, pushHitBurst, scheduleTimeout],
  );

  // Resolve combat round once both finish or snap/round timer expires
  const finishTypingAndResolve = useCallback(async () => {
    if (resolvingRef.current || phaseRef.current !== 'TYPING') return;
    resolvingRef.current = true;
    setPhase('RESOLVING');
    setAccuracyWarning(null);

    const pMs = playerFinishMsRef.current;
    const bMs = botFinishMsRef.current;
    const curSentence = sentenceRef.current;
    const typedCount = typedStatusesRef.current.length;
    const correctCount = typedStatusesRef.current.filter(Boolean).length;
    const pAcc =
      typedCount + typosRef.current > 0
        ? Math.min(100, (correctCount / (typedCount + typosRef.current)) * 100)
        : 100;

    const startBasis = firstKeystrokeMsRef.current ?? roundStartMsRef.current;
    const elapsedMin = Math.max(0.004, (performance.now() - startBasis) / 60000);
    const pWpm =
      pMs !== null
        ? playerFinalWpmRef.current
        : typedCount > 0
          ? Math.min(200, Math.round(typedCount / 5 / elapsedMin))
          : 0;
    const bWpm = bMs !== null ? botFinalWpmRef.current : botRef.current.wpm;
    const bChars = Math.round(curSentence.length * (bMs !== null ? 1 : 0.75));
    const bAcc =
      bChars + botTyposRef.current > 0
        ? Math.min(100, (bChars / (bChars + botTyposRef.current)) * 100)
        : 92;

    if (pWpm > 0) {
      setPeakWpm((prev) => Math.max(prev, pWpm));
    }

    // Update Phantom passive stacks for next round (GAME_DESIGN.md Section 5: 85% initial, 90% growth up to 3)
    if (equippedPassiveRef.current === 'phantom' && pMs !== null) {
      setPlayerPhantomStacks((prev) => {
        if (prev === 0 && pAcc >= 85) return 1;
        if (prev > 0 && pAcc >= 90) return Math.min(3, prev + 1);
        return prev;
      });
    }
    if (botRef.current.passive === 'phantom' && bMs !== null) {
      setBotPhantomStacks((prev) => {
        if (prev === 0 && bAcc >= 85) return 1;
        if (prev > 0 && bAcc >= 90) return Math.min(3, prev + 1);
        return prev;
      });
    }

    let pMode: FinishMode = 'no_attack';
    let bMode: FinishMode = 'no_attack';
    let firstAttacker: 'player' | 'bot' | 'none' = 'none';

    if (pMs !== null && bMs !== null) {
      if (Math.abs(pMs - bMs) < 120) {
        pMode = 'tie';
        bMode = 'tie';
        firstAttacker = 'player';
      } else if (pMs < bMs) {
        pMode = 'buff';
        bMode = 'debuff';
        firstAttacker = 'player';
      } else {
        pMode = 'debuff';
        bMode = 'buff';
        firstAttacker = 'bot';
      }
    } else if (pMs !== null && bMs === null) {
      pMode = 'full_power';
      bMode = 'dnf';
      firstAttacker = 'player';
    } else if (bMs !== null && pMs === null) {
      pMode = 'dnf';
      bMode = 'full_power';
      firstAttacker = 'bot';
    }

    const res = resolveCombatRound(
      combatRef.current,
      {
        wpm: pWpm,
        accuracy: pAcc,
        typos: typosRef.current,
        finishMode: pMode,
        skill: chosenSkillRef.current,
        manaBeforeSpend: playerManaBeforeSpendRef.current,
      },
      {
        wpm: bWpm,
        accuracy: bAcc,
        typos: botTyposRef.current,
        finishMode: bMode,
        skill: botChosenSkillRef.current,
        manaBeforeSpend: botManaBeforeSpendRef.current,
      },
    );

    const modeHeadline =
      pMode === 'full_power'
        ? 'FULL POWER! Opponent failed to finish!'
        : pMode === 'buff'
          ? 'You finished 1st — Advantage strike!'
          : pMode === 'tie'
            ? 'Simultaneous finish — Clash!'
            : pMode === 'debuff'
              ? `${botRef.current.name} finished 1st — Counter strike!`
              : pMode === 'dnf'
                ? `${botRef.current.name} hit FULL POWER!`
                : 'Time expired — Both take -5 HP!';
    setBannerText(modeHeadline);

    const prevState = combatRef.current;

    if (pMode === 'no_attack') {
      combatRef.current = res.nextState;
      setCombat(res.nextState);
      pushHitBurst('player');
      pushHitBurst('bot');
      pushFloat('player', '-5 TIMEOUT', '#f87171');
      pushFloat('bot', '-5 TIMEOUT', '#f87171');
      playSfx('hit1', 0.5);
      setPlayerAnim({
        id: nextId(),
        anim: res.nextState.playerHp <= 0 ? 'death' : 'hurt',
        onComplete: () => {
          if (res.nextState.playerHp > 0) setPlayerAnim({ id: nextId(), anim: 'idle' });
        },
      });
      setBotAnim({
        id: nextId(),
        anim: res.nextState.botHp <= 0 ? 'death' : 'hurt',
        onComplete: () => {
          if (res.nextState.botHp > 0) setBotAnim({ id: nextId(), anim: 'idle' });
        },
      });
      await new Promise<void>((r) => scheduleTimeout(r, 900));
    } else {
      const order: Array<'player' | 'bot'> =
        firstAttacker === 'bot' ? ['bot', 'player'] : ['player', 'bot'];

      let livePlayerHp = prevState.playerHp;
      let liveBotHp = prevState.botHp;

      for (const side of order) {
        const mode = side === 'player' ? pMode : bMode;
        const dmg = side === 'player' ? res.playerDmg : res.botDmg;
        const skill = side === 'player' ? chosenSkillRef.current : botChosenSkillRef.current;
        if (mode === 'dnf' || (dmg === 0 && !skill)) continue;

        if (side === 'player') {
          liveBotHp = Math.max(0, liveBotHp - dmg);
          const mid = { ...combatRef.current, botHp: liveBotHp };
          combatRef.current = mid;
          setCombat(mid);
          await playAttackSequence('player', skill, dmg, liveBotHp <= 0);
          if (liveBotHp <= 0) break;
        } else {
          livePlayerHp = Math.max(0, livePlayerHp - dmg);
          const mid = { ...combatRef.current, playerHp: livePlayerHp };
          combatRef.current = mid;
          setCombat(mid);
          await playAttackSequence('bot', skill, dmg, livePlayerHp <= 0);
          if (livePlayerHp <= 0) break;
        }
      }

      combatRef.current = res.nextState;
      setCombat(res.nextState);

      if (res.playerSelfHpDelta > 0) {
        pushFloat('player', `+${res.playerSelfHpDelta} HP`, '#4ade80');
      } else if (res.playerSelfHpDelta < 0) {
        pushFloat('player', `${res.playerSelfHpDelta} BLOODLUST`, '#fb7185');
      }
      if (res.botSelfHpDelta > 0) {
        pushFloat('bot', `+${res.botSelfHpDelta} HP`, '#4ade80');
      } else if (res.botSelfHpDelta < 0) {
        pushFloat('bot', `${res.botSelfHpDelta} BLOODLUST`, '#fb7185');
      }
    }

    const finalState = combatRef.current;
    if (finalState.botHp <= 0 || finalState.playerHp <= 0) {
      const playerWon = finalState.botHp <= 0;
      setWinner(playerWon ? 'player' : 'bot');
      setBannerText(playerWon ? 'VICTORY!' : 'DEFEAT!');
      scheduleTimeout(() => {
        setPhase('GAME_OVER');
      }, 650);
      return;
    }

    scheduleTimeout(() => {
      startSkillSelect(roundNum + 1);
    }, 550);
  }, [
    playAttackSequence,
    playSfx,
    pushFloat,
    pushHitBurst,
    roundNum,
    scheduleTimeout,
    startSkillSelect,
  ]);

  // Skill selection click / hotkey
  const handlePickSkill = useCallback(
    (skillId: SkillId | '') => {
      if (phaseRef.current !== 'SKILL_SELECT' || chosenSkillRef.current !== '') return;

      if (skillId === '') {
        chosenSkillRef.current = '';
        setChosenSkill('');
        beginTypingPhase();
        return;
      }

      const cost = SKILLS[skillId].cost;
      if (combatRef.current.playerMana < cost) return;

      playerManaBeforeSpendRef.current = combatRef.current.playerMana;
      const updated = {
        ...combatRef.current,
        playerMana: Math.max(0, combatRef.current.playerMana - cost),
      };
      combatRef.current = updated;
      setCombat(updated);

      chosenSkillRef.current = skillId;
      setChosenSkill(skillId);
      scheduleTimeout(() => {
        beginTypingPhase();
      }, 240);
    },
    [beginTypingPhase, scheduleTimeout],
  );

  // Skill Select countdown timer
  useEffect(() => {
    if (isBooting || phase !== 'SKILL_SELECT' || showLoadout || showTutorial || paused) return;
    const id = window.setInterval(() => {
      setSkillTimer((prev) => {
        if (prev <= 0.1) {
          window.clearInterval(id);
          beginTypingPhase();
          return 0;
        }
        return Math.max(0, Number((prev - 0.1).toFixed(1)));
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [isBooting, phase, showLoadout, showTutorial, paused, beginTypingPhase]);

  // Live Typing Phase timer + Bot AI typing simulation + Passive triggers
  useEffect(() => {
    if (phase !== 'TYPING' || showLoadout || showTutorial || paused) return;

    let lastTick = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = (now - lastTick) / 1000;
      lastTick = now;

      const elapsedRoundSec = (now - roundStartMsRef.current) / 1000;
      const remaining = Math.max(0, ROUND_LIMIT_SECONDS - elapsedRoundSec);
      setRoundTimer(remaining);

      // Update player rolling WPM (started on first keystroke, matching typing_handler.gd)
      if (
        playerFinishMsRef.current === null &&
        firstKeystrokeMsRef.current !== null &&
        typedStatusesRef.current.length > 0
      ) {
        const typingSec = Math.max(0.25, (now - firstKeystrokeMsRef.current) / 1000);
        const wpm = Math.min(
          220,
          Math.round(typedStatusesRef.current.length / 5 / (typingSec / 60)),
        );
        setPlayerWpm(wpm);
      }

      // Check JUMBLE passive when Player or Bot reaches 7+ Mana
      if (
        !playerJumbleFiredRef.current &&
        equippedPassiveRef.current === 'jumble' &&
        combatRef.current.playerMana >= 7 &&
        botFinishMsRef.current === null
      ) {
        playerJumbleFiredRef.current = true;
        botTargetSecRef.current += 1.25;
        pushFloat('bot', 'JUMBLED!', '#a855f7');
        showPassiveNotification(
          `Your JUMBLE passive (7+ Mana) shuffled ${botRef.current.name}'s remaining words!`,
        );
      }
      if (
        !botJumbleFiredRef.current &&
        botRef.current.passive === 'jumble' &&
        combatRef.current.botMana >= 7 &&
        playerFinishMsRef.current === null
      ) {
        botJumbleFiredRef.current = true;
        const mutated = mutateSentenceJumble(
          sentenceRef.current,
          typedStatusesRef.current.length,
        );
        if (mutated) {
          sentenceRef.current = mutated;
          setSentence(mutated);
          pushFloat('player', 'JUMBLED!', '#a855f7');
          showPassiveNotification(
            `${botRef.current.name}'s JUMBLE passive (7+ Mana) shuffled your remaining words!`,
          );
        }
      }

      // Simulate Bot typing progress (mirrors BotManager.gd)
      if (botFinishMsRef.current === null) {
        const baseProg = elapsedRoundSec / botTargetSecRef.current;
        const burst = Math.sin(elapsedRoundSec * 3.1) * 0.018;
        let prog = Math.max(0, Math.min(1, baseProg + burst));

        if (Math.random() > botRef.current.accuracy && dt > 0 && Math.random() < 0.08) {
          botTyposRef.current += 1;
          prog = Math.max(0, prog - 0.01);
        }

        setBotProgress(prog);

        const curLen = sentenceRef.current.length;
        const liveBotWpm =
          elapsedRoundSec > 0.25 ? Math.round((prog * curLen) / 5 / (elapsedRoundSec / 60)) : 0;
        setBotWpm(liveBotWpm);

        const totalWords = Math.max(1, sentenceRef.current.split(' ').length);
        const wordsDone = Math.floor(prog * totalWords);

        // Bot gains +1 Mana every 2 accurate words
        const manaSteps = Math.floor(wordsDone / 2);
        if (manaSteps > botWordStepsGrantedRef.current) {
          const deltaSteps = manaSteps - botWordStepsGrantedRef.current;
          botWordStepsGrantedRef.current = manaSteps;
          const bonusPerStep =
            CHARACTERS[combatRef.current.botChar].innate === 'Overdrive' && liveBotWpm > 80
              ? 2
              : 1;
          const updated = {
            ...combatRef.current,
            botMana: Math.min(10, combatRef.current.botMana + deltaSteps * bonusPerStep),
          };
          combatRef.current = updated;
          setCombat(updated);
        }

        // Bot EROSION passive: every 3 words completed by Bot, erode a character in Player's upcoming words
        if (botRef.current.passive === 'erosion' && playerFinishMsRef.current === null) {
          const erosionSteps = Math.floor(wordsDone / 3);
          if (erosionSteps > botErosionStepsGrantedRef.current) {
            botErosionStepsGrantedRef.current = erosionSteps;
            const mutated = mutateSentenceErosion(
              sentenceRef.current,
              typedStatusesRef.current.length,
            );
            if (mutated) {
              sentenceRef.current = mutated;
              setSentence(mutated);
              pushFloat('player', 'EROSION (_)', '#10b981');
              showPassiveNotification(
                `${botRef.current.name}'s EROSION replaced an upcoming letter with '_'!`,
              );
            }
          }
        }

        if (prog >= 0.998) {
          botFinishMsRef.current = now;
          botFinalWpmRef.current = Math.max(25, liveBotWpm || botRef.current.wpm);
          setBotProgress(1);
          setBotFinished(true);
          setBotWpm(botFinalWpmRef.current);

          if (playerFinishMsRef.current === null) {
            // Bot finished first: +2 Mana bonus & start 5s snap timer
            const updated = {
              ...combatRef.current,
              botMana: Math.min(10, combatRef.current.botMana + 2),
            };
            combatRef.current = updated;
            setCombat(updated);
            setBannerText(`${botRef.current.name} finished 1st! Finish within ${SNAP_LIMIT_SECONDS}s!`);

            // Bot REVERSAL passive: reverses one random untyped word in Player's sentence!
            if (botRef.current.passive === 'reversal') {
              const mutated = mutateSentenceReversal(
                sentenceRef.current,
                typedStatusesRef.current.length,
              );
              if (mutated) {
                sentenceRef.current = mutated;
                setSentence(mutated);
                pushFloat('player', 'REVERSAL!', '#f43f5e');
                showPassiveNotification(
                  `${botRef.current.name}'s REVERSAL reversed an upcoming word in your sentence!`,
                );
              }
            }
          }
        }
      }

      // Check completion & snap timer
      const pDone = playerFinishMsRef.current !== null;
      const bDone = botFinishMsRef.current !== null;

      if (pDone && bDone) {
        window.clearInterval(id);
        void finishTypingAndResolve();
        return;
      }

      if (pDone || bDone) {
        const firstDoneMs = (pDone ? playerFinishMsRef.current : botFinishMsRef.current) ?? now;
        const snapRem = Math.max(0, SNAP_LIMIT_SECONDS - (now - firstDoneMs) / 1000);
        setSnapTimer(snapRem);
        if (snapRem <= 0) {
          window.clearInterval(id);
          void finishTypingAndResolve();
          return;
        }
      }

      if (remaining <= 0) {
        window.clearInterval(id);
        void finishTypingAndResolve();
      }
    }, 50);

    return () => window.clearInterval(id);
  }, [
    phase,
    showLoadout,
    showTutorial,
    paused,
    finishTypingAndResolve,
    pushFloat,
    showPassiveNotification,
  ]);

  // Process a single typed character or Backspace (called from both global keydown & hidden mobile input)
  const processTypedKey = useCallback(
    (key: string) => {
      if (phaseRef.current !== 'TYPING' || playerFinishMsRef.current !== null) return;

      if (key === 'Backspace') {
        if (typedStatusesRef.current.length > 0) {
          const next = typedStatusesRef.current.slice(0, -1);
          typedStatusesRef.current = next;
          setTypedStatuses(next);
          setAccuracyWarning(null);
        }
        return;
      }

      if (key.length !== 1) return;

      const target = sentenceRef.current;
      const idx = typedStatusesRef.current.length;
      if (idx >= target.length) return;

      // Start WPM timer on the very first character typed (matching typing_handler.gd)
      if (firstKeystrokeMsRef.current === null) {
        firstKeystrokeMsRef.current = performance.now();
      }

      const isCorrect = key === target[idx];
      const nextStatuses = [...typedStatusesRef.current, isCorrect];
      typedStatusesRef.current = nextStatuses;
      setTypedStatuses(nextStatuses);
      setTotalCharsTyped((c) => c + 1);

      if (!isCorrect) {
        typosRef.current += 1;
        typosInCurrentWordRef.current += 1;
        setTypos(typosRef.current);
        setTotalTyposMatch((t) => t + 1);
      }

      // Check word boundary (space or final character of sentence) — exact typing_handler.gd _on_word_boundary
      const isWordBoundary = target[idx] === ' ' || idx === target.length - 1;
      if (isWordBoundary) {
        if (typosInCurrentWordRef.current === 0) {
          playerWordAccCountRef.current += 1;

          // +1 Mana every 2 error-free words (Zephon Overdrive: +2 Mana when WPM > 80)
          if (playerWordAccCountRef.current % 2 === 0) {
            const startBasis = firstKeystrokeMsRef.current ?? roundStartMsRef.current;
            const elapsedMin = Math.max(0.005, (performance.now() - startBasis) / 60000);
            const curWpm = nextStatuses.length / 5 / elapsedMin;
            const overdriveBonus =
              CHARACTERS[combatRef.current.playerChar].innate === 'Overdrive' && curWpm > 80
                ? 1
                : 0;
            const updated = {
              ...combatRef.current,
              playerMana: Math.min(10, combatRef.current.playerMana + 1 + overdriveBonus),
            };
            combatRef.current = updated;
            setCombat(updated);
          }

          // Player EROSION passive: every 3 error-free words, erode opponent's upcoming word
          if (
            equippedPassiveRef.current === 'erosion' &&
            playerWordAccCountRef.current % 3 === 0 &&
            botFinishMsRef.current === null
          ) {
            botTargetSecRef.current += 0.55;
            botTyposRef.current += 1;
            pushFloat('bot', 'EROSION (_)', '#10b981');
            showPassiveNotification(
              `Your EROSION passive (3 perfect words) corrupted ${botRef.current.name}'s text!`,
            );
          }
        }
        typosInCurrentWordRef.current = 0;
      }

      // Check full sentence completion (exact typing_handler.gd 60% minimum accuracy check)
      if (nextStatuses.length >= target.length) {
        const correctCount = nextStatuses.filter(Boolean).length;
        const minRequired = Math.ceil(target.length * 0.6);
        if (correctCount < minRequired) {
          setAccuracyWarning('Accuracy too low (<60%)! Use Backspace to fix typos!');
          return;
        }

        setAccuracyWarning(null);
        const now = performance.now();
        const startBasis = firstKeystrokeMsRef.current ?? roundStartMsRef.current;
        const elapsedMin = Math.max(0.005, (now - startBasis) / 60000);
        const finalWpm = Math.min(220, Math.round(target.length / 5 / elapsedMin));
        playerFinishMsRef.current = now;
        playerFinalWpmRef.current = finalWpm;
        setPlayerWpm(finalWpm);
        setPlayerFinished(true);
        setPeakWpm((prev) => Math.max(prev, finalWpm));

        if (botFinishMsRef.current === null) {
          const updated = {
            ...combatRef.current,
            playerMana: Math.min(10, combatRef.current.playerMana + 2),
          };
          combatRef.current = updated;
          setCombat(updated);
          setBannerText(
            `Finished 1st! +2 Mana — Opponent has ${SNAP_LIMIT_SECONDS}s to finish...`,
          );

          // Player REVERSAL passive: reverses one random untyped word in Bot's sentence!
          if (equippedPassiveRef.current === 'reversal') {
            botTargetSecRef.current += 1.35;
            pushFloat('bot', 'REVERSAL!', '#f43f5e');
            showPassiveNotification(
              `Your REVERSAL passive reversed an upcoming word in ${botRef.current.name}'s sentence!`,
            );
          }
        }
      }
    },
    [pushFloat, showPassiveNotification],
  );

  const resetDrill = useCallback(() => {
    setDrillTyped([]);
    setDrillTypos(0);
    setDrillWpm(0);
    setDrillMana(2);
    drillStartMsRef.current = null;
    drillWordTyposRef.current = 0;
    drillCleanWordsRef.current = 0;
  }, []);

  const processDrillKey = useCallback(
    (key: string) => {
      if (key === 'Backspace') {
        setDrillTyped((prev) => (prev.length > 0 ? prev.slice(0, -1) : prev));
        return;
      }
      if (key.length !== 1) return;
      setDrillTyped((prev) => {
        if (prev.length >= DRILL_SENTENCE.length) return prev;
        if (drillStartMsRef.current === null) {
          drillStartMsRef.current = performance.now();
        }
        const idx = prev.length;
        const ok = key === DRILL_SENTENCE[idx];
        const next = [...prev, ok];
        if (!ok) {
          setDrillTypos((t) => t + 1);
          drillWordTyposRef.current += 1;
        }
        const elapsedMin = Math.max(
          0.005,
          (performance.now() - (drillStartMsRef.current ?? performance.now())) / 60000,
        );
        setDrillWpm(Math.min(220, Math.round(next.length / 5 / elapsedMin)));

        const isBoundary = DRILL_SENTENCE[idx] === ' ' || idx === DRILL_SENTENCE.length - 1;
        if (isBoundary) {
          if (drillWordTyposRef.current === 0) {
            drillCleanWordsRef.current += 1;
            if (drillCleanWordsRef.current % 2 === 0) {
              setDrillMana((m) => Math.min(10, m + 1));
            }
          }
          drillWordTyposRef.current = 0;
        }
        if (next.length === DRILL_SENTENCE.length) {
          setDrillMana((m) => Math.min(10, m + 2));
        }
        return next;
      });
    },
    [DRILL_SENTENCE],
  );

  // Global keyboard handler (Esc Pause + Skill Select hotkeys + live Typing + Tutorial drill)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isBootingRef.current) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        if (showTutorialRef.current) {
          setShowTutorial(false);
        } else if (showLoadoutRef.current) {
          setShowLoadout(false);
        } else {
          setPaused((p) => !p);
        }
        return;
      }

      if (showTutorialRef.current) {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (tutorialTabRef.current === 'drill' && (e.key === 'Backspace' || e.key.length === 1)) {
          e.preventDefault();
          e.stopPropagation();
          processDrillKey(e.key);
        }
        return;
      }

      if (showLoadoutRef.current || pausedRef.current) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (phaseRef.current === 'SKILL_SELECT') {
        if (e.key === '1') {
          e.preventDefault();
          handlePickSkill(equippedSkills[0]);
        } else if (e.key === '2') {
          e.preventDefault();
          handlePickSkill(equippedSkills[1]);
        } else if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          handlePickSkill('');
        }
        return;
      }

      if (phaseRef.current !== 'TYPING' || playerFinishMsRef.current !== null) return;
      if (document.activeElement === hiddenInputRef.current) return;

      if (e.key === 'Backspace' || e.key.length === 1) {
        e.preventDefault();
        e.stopPropagation();
        processTypedKey(e.key);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [equippedSkills, handlePickSkill, processDrillKey, processTypedKey]);

  // Restart match with chosen fighter, 2 skills, passive, and bot personality
  const startNewMatch = useCallback(
    (
      nextChar: CharacterId,
      nextSkills: [SkillId, SkillId],
      nextPassive: PassiveId,
      botPersonality?: BotPersonality,
    ) => {
      clearAllTimeouts();
      const nextBot = createBotOpponent(nextChar, botPersonality);
      const nextCombat = makeInitialCombat(nextChar, nextBot.character);
      usedSentenceIdxRef.current.clear();

      setPlayerChar(nextChar);
      setEquippedSkills(nextSkills);
      setEquippedPassive(nextPassive);
      equippedPassiveRef.current = nextPassive;
      setPlayerPhantomStacks(0);
      setBotPhantomStacks(0);
      playerPhantomRef.current = 0;
      botPhantomRef.current = 0;
      setBot(nextBot);
      botRef.current = nextBot;
      combatRef.current = nextCombat;
      setCombat(nextCombat);
      setWinner(null);
      setPeakWpm(0);
      setTotalCharsTyped(0);
      setTotalTyposMatch(0);
      setFloatingEvents([]);
      setHitBursts([]);
      setPassiveAlert(null);
      setAccuracyWarning(null);
      setPaused(false);
      setShowLoadout(false);
      startSkillSelect(1);
    },
    [clearAllTimeouts, startSkillSelect],
  );

  const openLoadout = () => {
    setDraftChar(playerChar);
    setDraftSkills([...equippedSkills]);
    setDraftPassive(equippedPassive);
    setDraftBotPersonality(bot.personality);
    setHoverInfoText(PASSIVES[equippedPassive].summary);
    setPaused(false);
    setShowLoadout(true);
  };

  const toggleDraftSkill = (id: SkillId) => {
    setDraftSkills((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((s) => s !== id) : prev;
      }
      if (prev.length >= 2) {
        return [prev[1], id];
      }
      return [...prev, id];
    });
  };

  const playerProgress = sentence.length > 0 ? typedStatuses.length / sentence.length : 0;
  const playerAccuracy = useMemo(() => {
    const total = typedStatuses.length + typos;
    if (total === 0) return 100;
    const correct = typedStatuses.filter(Boolean).length;
    return Math.round((correct / total) * 100);
  }, [typedStatuses, typos]);

  const matchAccuracy =
    totalCharsTyped + totalTyposMatch > 0
      ? Math.round((totalCharsTyped / (totalCharsTyped + totalTyposMatch)) * 100)
      : 100;

  const botCharsDone = Math.round(sentence.length * botProgress);
  const botLiveTypos = botTyposRef.current;
  const botAccuracy =
    botCharsDone + botLiveTypos > 0
      ? Math.round((botCharsDone / (botCharsDone + botLiveTypos)) * 100)
      : 100;

  const formatArenaTimer = () => {
    if (phase === 'SKILL_SELECT') {
      const s = Math.max(0, Math.ceil(skillTimer));
      return `0:${String(s).padStart(2, '0')}`;
    }
    if (phase === 'TYPING') {
      const sec = snapTimer !== null ? Math.ceil(snapTimer) : Math.ceil(roundTimer);
      const m = Math.floor(sec / 60);
      const rem = Math.max(0, sec % 60);
      return `${m}:${String(rem).padStart(2, '0')}`;
    }
    if (phase === 'RESOLVING') return 'CLASH';
    return winner === 'player' ? 'WIN' : 'KO';
  };

  const PIXEL_OUTLINE = {
    textShadow:
      '-2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000, 0 2px 0 #000',
  };

  const bootStageText =
    bootProgress < 35
      ? 'Entering the Colosseum...'
      : bootProgress < 70
        ? 'Loading Fighters, Skills & Passives...'
        : bootProgress < 100
          ? `Summoning ${bot.name} (${combat.botChar})...`
          : 'DUEL READY!';

  const playerPassiveDef = PASSIVES[equippedPassive];
  const botPassiveDef = PASSIVES[bot.passive];

  return (
    <div
      onClick={() => {
        if (phase === 'TYPING' && !showLoadout && !paused) {
          hiddenInputRef.current?.focus();
        }
      }}
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#0e0c14] text-zinc-100 select-none"
      style={{ fontFamily: '"PixelOperatorHB", "PixelOperatorBold", ui-monospace, monospace' }}
    >
      {/* Hidden Input for Seamless Mobile/Tablet & Desktop Focus Typing */}
      <input
        ref={hiddenInputRef}
        type="text"
        value=""
        aria-label="TypeDuel Typing Input"
        onChange={(e) => {
          const val = e.target.value;
          if (val) {
            for (const ch of val) {
              processTypedKey(ch);
            }
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Backspace') {
            e.preventDefault();
            processTypedKey('Backspace');
          }
        }}
        className="pointer-events-none fixed -top-20 left-0 h-1 w-1 opacity-0"
      />

      {/* Full-Bleed Colosseum Pixel-Art Canvas */}
      <div className="absolute inset-0">
        <ArenaCanvas
          playerChar={combat.playerChar}
          botChar={combat.botChar}
          playerCmd={playerAnim}
          botCmd={botAnim}
          floatingEvents={floatingEvents}
          hitBursts={hitBursts}
        />
      </div>

      {/* Authentic TypeDuel Loading Splash Overlay */}
      {isBooting && (
        <div
          className={`absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#0c101b] px-6 transition-opacity duration-350 ${
            bootFadeOut ? 'pointer-events-none opacity-0' : 'opacity-100'
          }`}
        >
          <img
            src="/assets/typeduel/colosseum-bg.webp"
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 blur-[1px]"
            style={{ imageRendering: 'pixelated' }}
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at center, rgba(12,16,27,0.35) 0%, rgba(7,9,16,0.94) 72%)',
            }}
          />

          <div className="relative z-10 flex flex-col items-center">
            <div className="relative flex h-36 w-36 items-center justify-center sm:h-44 sm:w-44">
              <div
                className="absolute inset-2 rounded-full blur-2xl transition-opacity duration-500"
                style={{
                  background:
                    'radial-gradient(circle, rgba(220,38,38,0.35) 0%, rgba(245,158,11,0.16) 55%, transparent 75%)',
                  opacity: bootProgress > 8 ? 1 : 0,
                }}
              />
              <img
                src="/assets/typeduel/game-logo.webp"
                alt="TypeDuel"
                className="relative z-10 h-full w-full object-contain drop-shadow-[0_6px_16px_rgba(0,0,0,0.85)] transition-all duration-500"
                style={{
                  imageRendering: 'pixelated',
                  opacity: bootProgress > 5 ? 1 : 0,
                  transform: bootProgress > 5 ? 'scale(1)' : 'scale(0.92)',
                }}
              />
            </div>

            <div className="mt-2 text-2xl font-bold tracking-[0.22em] text-white drop-shadow-[0_3px_0_rgba(0,0,0,0.95)]">
              TYPEDUEL
            </div>
            <div className="mt-0.5 text-[11px] tracking-[0.18em] text-rose-300/90 uppercase">
              VS AI ARENA DEMO
            </div>

            <div className="mt-5 w-60 sm:w-72">
              <div className="h-3 w-full overflow-hidden rounded-[2px] border-2 border-zinc-700 bg-black/85 p-[2px] shadow-lg">
                <div
                  className="h-full bg-gradient-to-r from-red-600 via-rose-500 to-amber-400 transition-all duration-100"
                  style={{ width: `${bootProgress}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs tracking-wide text-zinc-300 tabular-nums">
                <span>{bootStageText}</span>
                <span className="text-amber-300">{bootProgress}%</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 1. TOP EDGE 6px TYPING PROGRESS BARS */}
      <div className="relative z-10 flex items-center justify-between gap-4 px-5 pt-1">
        <div className="h-[6px] flex-1 overflow-hidden bg-[#262626]/80">
          <div
            className="h-full bg-[#0075ff] transition-all duration-75"
            style={{ width: `${(playerFinished ? 1 : playerProgress) * 100}%` }}
          />
        </div>
        <div className="h-[6px] flex-1 overflow-hidden bg-[#262626]/80">
          <div
            className="ml-auto h-full bg-[#ff2929] transition-all duration-75"
            style={{ width: `${(botFinished ? 1 : botProgress) * 100}%` }}
          />
        </div>
      </div>

      {/* 2. HUD/Stats (OwnHp + OwnMana left | Timer + Loadout/Pause center | EnemyHp + EnemyMana right) */}
      <div className="relative z-10 mt-1 flex items-start justify-between gap-3 px-5">
        <div className="w-[40%] max-w-[430px]">
          <div className="relative h-[17px] w-full overflow-hidden rounded-[1px] bg-[#262626]/80">
            <div
              className="h-full bg-[#33cc33] transition-all duration-200"
              style={{ width: `${Math.max(0, (combat.playerHp / combat.playerMaxHp) * 100)}%` }}
            />
            <span
              className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm leading-none font-bold text-white tabular-nums"
              style={{ fontFamily: '"PixelOperatorBold", monospace', ...PIXEL_OUTLINE }}
            >
              {Math.ceil(combat.playerHp)}
            </span>
          </div>

          <div className="relative mt-[2px] h-[16px] w-[66%] overflow-hidden rounded-[1px] bg-[#262626]/80">
            <div
              className="h-full bg-[#0075ff] transition-all duration-150"
              style={{ width: `${Math.max(0, (combat.playerMana / 10) * 100)}%` }}
            />
            <span
              className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm leading-none font-bold text-white tabular-nums"
              style={{ fontFamily: '"PixelOperatorBold", monospace', ...PIXEL_OUTLINE }}
            >
              {combat.playerMana}
            </span>
          </div>
        </div>

        {/* Center Timer + Loadout / Pause / SFX buttons */}
        <div className="flex flex-col items-center text-center">
          <div
            className={`text-2xl leading-none font-bold tracking-wider tabular-nums ${
              snapTimer !== null ? 'animate-pulse text-rose-400' : 'text-white'
            }`}
            style={{ fontFamily: '"PixelOperatorBold", monospace', ...PIXEL_OUTLINE }}
          >
            {formatArenaTimer()}
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openLoadout();
              }}
              title="Customize Character, Skills & Passive (Custom Room)"
              className="rounded-[2px] border border-amber-300/40 bg-black/65 px-2 py-0.5 text-[10px] text-amber-200 transition hover:border-amber-300 hover:text-white"
              style={PIXEL_OUTLINE}
            >
              Loadout ({combat.playerChar})
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                resetDrill();
                setPaused(false);
                setShowLoadout(false);
                setShowTutorial(true);
              }}
              title="How to Play & Combat Manual"
              className="rounded-[2px] border border-sky-300/40 bg-black/65 px-2 py-0.5 text-[10px] text-sky-200 transition hover:border-sky-300 hover:text-white"
              style={PIXEL_OUTLINE}
            >
              Tutorial
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPaused((p) => !p);
              }}
              title="Pause Game (Esc)"
              className="rounded-[2px] border border-white/15 bg-black/55 px-1.5 py-0.5 text-[10px] text-zinc-200 transition hover:border-white/35 hover:text-white"
              style={PIXEL_OUTLINE}
            >
              Pause
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMuted((m) => !m);
              }}
              className="rounded-[2px] border border-white/15 bg-black/55 px-1.5 py-0.5 text-[10px] text-zinc-200 transition hover:border-white/35 hover:text-white"
              style={PIXEL_OUTLINE}
            >
              {muted ? 'Mute' : 'SFX'}
            </button>
          </div>
        </div>

        {/* Right: EnemyHp + EnemyMana */}
        <div className="flex w-[40%] max-w-[430px] flex-col items-end">
          <div className="relative h-[17px] w-full overflow-hidden rounded-[1px] bg-[#262626]/80">
            <div
              className="ml-auto h-full bg-[#33cc33] transition-all duration-200"
              style={{ width: `${Math.max(0, (combat.botHp / combat.botMaxHp) * 100)}%` }}
            />
            <span
              className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm leading-none font-bold text-white tabular-nums"
              style={{ fontFamily: '"PixelOperatorBold", monospace', ...PIXEL_OUTLINE }}
            >
              {Math.ceil(combat.botHp)}
            </span>
          </div>

          <div className="relative mt-[2px] h-[16px] w-[66%] overflow-hidden rounded-[1px] bg-[#262626]/80">
            <div
              className="ml-auto h-full bg-[#0075ff] transition-all duration-150"
              style={{ width: `${Math.max(0, (combat.botMana / 10) * 100)}%` }}
            />
            <span
              className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm leading-none font-bold text-white tabular-nums"
              style={{ fontFamily: '"PixelOperatorBold", monospace', ...PIXEL_OUTLINE }}
            >
              {combat.botMana}
            </span>
          </div>
        </div>
      </div>

      {/* Passive Trigger Alert & Accuracy Warning Banner */}
      {(passiveAlert || accuracyWarning) && (
        <div className="pointer-events-none absolute top-14 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1">
          {passiveAlert && (
            <div
              className="rounded border border-amber-400/60 bg-black/80 px-3 py-1 text-xs font-bold tracking-wide text-amber-300 shadow-lg"
              style={PIXEL_OUTLINE}
            >
              ⚡ {passiveAlert}
            </div>
          )}
          {accuracyWarning && (
            <div
              className="rounded border border-rose-500/80 bg-rose-950/90 px-3 py-1 text-xs font-bold tracking-wide text-rose-200 shadow-lg"
              style={PIXEL_OUTLINE}
            >
              ⚠ {accuracyWarning}
            </div>
          )}
        </div>
      )}

      {/* 3. HUD/TypingText (Lower-Center BELOW the fighters) */}
      <div className="absolute inset-x-0 bottom-[74px] z-10 flex flex-col items-center px-6 text-center">
        {phase === 'TYPING' ? (
          <div
            onClick={() => hiddenInputRef.current?.focus()}
            title="Click to focus keyboard"
            className="max-w-[780px] cursor-text text-center text-xl leading-snug tracking-wide break-words whitespace-pre-wrap sm:text-[22px]"
            style={PIXEL_OUTLINE}
          >
            {sentence.split('').map((ch, i) => {
              if (i < typedStatuses.length) {
                return (
                  <span
                    key={i}
                    className={
                      typedStatuses[i]
                        ? 'text-[#4ade80]'
                        : 'rounded-[2px] bg-red-500/35 text-[#ff6b6b]'
                    }
                  >
                    {ch}
                  </span>
                );
              }
              if (i === typedStatuses.length) {
                return (
                  <span
                    key={i}
                    className="border-b-2 border-amber-300 bg-amber-400/25 text-amber-200"
                  >
                    {ch}
                  </span>
                );
              }
              return (
                <span key={i} className="text-white">
                  {ch}
                </span>
              );
            })}
          </div>
        ) : (
          <div
            className="text-base tracking-wide text-amber-200 sm:text-lg"
            style={PIXEL_OUTLINE}
          >
            {bannerText}
          </div>
        )}
      </div>

      {/* 4. HUD/TypingStats */}
      <div
        className="pointer-events-none absolute inset-x-4 bottom-[50px] z-10 flex items-center justify-between text-xs text-white tabular-nums sm:text-sm"
        style={PIXEL_OUTLINE}
      >
        <div>
          WPM: {playerWpm} | Typos: {typos} | Accuracy: {playerAccuracy}%
          {combat.playerStreak > 0 && (
            <span className="ml-2 text-amber-300">🔥 {combat.playerStreak}x Streak</span>
          )}
        </div>
        <div className="text-right">
          {combat.botStreak > 0 && (
            <span className="mr-2 text-rose-300">🔥 {combat.botStreak}x Streak</span>
          )}
          WPM: {botWpm} | Typos: {botLiveTypos} | Accuracy: {botAccuracy}%
        </div>
      </div>

      {/* 5. Bottom-Left OwnSkillSelect & Bottom-Right OppSkillSelect (with Real Passive & Innate Slots!) */}
      {!showLoadout && (
        <div className="pointer-events-none absolute inset-x-4 bottom-1.5 z-10 flex items-end justify-between">
          {/* Bottom-Left: OwnSkillSelect (Skill1, Skill2, Passive Slot, InnateAbility Slot) */}
          <div className="pointer-events-auto flex items-end gap-1.5">
            {equippedSkills.map((skillId, idx) => {
              const skill = SKILLS[skillId];
              const canAfford = combat.playerMana >= skill.cost;
              const isPicked = chosenSkill === skillId;
              const selectable = phase === 'SKILL_SELECT' && chosenSkill === '';
              return (
                <button
                  key={skillId}
                  type="button"
                  disabled={!selectable || !canAfford}
                  onClick={() => handlePickSkill(skillId)}
                  title={`[${idx + 1}] ${skill.name} (${skill.cost} Mana) — ${skill.summary}`}
                  className={`group relative h-11 w-11 overflow-hidden rounded-[2px] border transition ${
                    isPicked
                      ? 'border-amber-300 ring-2 ring-amber-400/70 brightness-110'
                      : selectable && canAfford
                        ? 'border-white/40 hover:scale-105 hover:border-amber-300'
                        : 'border-white/20 opacity-60'
                  } bg-[#181818]/90`}
                >
                  <img
                    src={skill.icon}
                    alt={skill.name}
                    className="h-full w-full object-cover"
                    style={{ imageRendering: 'pixelated' }}
                  />
                  <span
                    className="absolute top-0 left-0.5 text-[10px] leading-none font-bold text-white"
                    style={PIXEL_OUTLINE}
                  >
                    {idx + 1}
                  </span>
                  <span
                    className="absolute right-0.5 bottom-0 text-[10px] leading-none font-bold text-sky-300"
                    style={PIXEL_OUTLINE}
                  >
                    {skill.cost}
                  </span>
                </button>
              );
            })}

            {/* Passive & InnateAbility slots (Exact game.tscn OwnSkillSelect/HBoxContainer2) */}
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={openLoadout}
                title={`Passive: ${playerPassiveDef.name} (${playerPassiveDef.triggerLabel}) — ${playerPassiveDef.summary}`}
                className="flex h-5 min-w-[28px] items-center justify-center rounded-[2px] border border-amber-300/50 bg-[#181818]/90 px-1 text-[9px] font-bold text-amber-300 transition hover:border-amber-300"
                style={PIXEL_OUTLINE}
              >
                {playerPassiveDef.shortCode}
                {equippedPassive === 'phantom' && playerPhantomStacks > 0
                  ? `×${playerPhantomStacks}`
                  : ''}
              </button>
              <div
                title={`Innate: ${CHARACTERS[combat.playerChar].innate} — ${CHARACTERS[combat.playerChar].description}`}
                className="flex h-5 min-w-[28px] items-center justify-center rounded-[2px] border border-sky-400/40 bg-[#181818]/90 px-1 text-[9px] font-bold text-sky-300"
                style={PIXEL_OUTLINE}
              >
                {CHARACTERS[combat.playerChar].innate.slice(0, 3).toUpperCase()}
              </div>
            </div>

            {phase === 'SKILL_SELECT' && chosenSkill === '' && (
              <button
                type="button"
                onClick={() => handlePickSkill('')}
                className="ml-1 rounded-[2px] border border-white/25 bg-black/75 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-amber-300 hover:text-white"
                style={PIXEL_OUTLINE}
              >
                [Space] Skip
              </button>
            )}
          </div>

          {/* Bottom-Right: OppSkillSelect (OppPassive + OppInnateAbility on left, OppSkill1 + OppSkill2 on right) */}
          <div className="pointer-events-auto flex items-end gap-1.5">
            <div className="flex flex-col gap-1">
              <div
                title={`Opponent Passive: ${botPassiveDef.name} — ${botPassiveDef.summary}`}
                className="flex h-5 min-w-[28px] items-center justify-center rounded-[2px] border border-rose-400/40 bg-[#181818]/90 px-1 text-[9px] font-bold text-rose-300"
                style={PIXEL_OUTLINE}
              >
                {botPassiveDef.shortCode}
                {bot.passive === 'phantom' && botPhantomStacks > 0 ? `×${botPhantomStacks}` : ''}
              </div>
              <div
                title={`Opponent Innate: ${CHARACTERS[combat.botChar].innate} — ${CHARACTERS[combat.botChar].description}`}
                className="flex h-5 min-w-[28px] items-center justify-center rounded-[2px] border border-sky-400/40 bg-[#181818]/90 px-1 text-[9px] font-bold text-sky-300"
                style={PIXEL_OUTLINE}
              >
                {CHARACTERS[combat.botChar].innate.slice(0, 3).toUpperCase()}
              </div>
            </div>

            {bot.skills.map((skillId) => {
              const skill = SKILLS[skillId];
              const isPicked = botChosenSkill === skillId;
              return (
                <div
                  key={skillId}
                  title={`Opponent Skill: ${skill.name} (${skill.cost} Mana) — ${skill.summary}`}
                  className={`relative h-11 w-11 overflow-hidden rounded-[2px] border bg-[#181818]/90 ${
                    isPicked
                      ? 'border-rose-400 ring-2 ring-rose-500/70 brightness-110'
                      : 'border-white/25 opacity-75'
                  }`}
                >
                  <img
                    src={skill.icon}
                    alt={skill.name}
                    className="h-full w-full object-cover"
                    style={{ imageRendering: 'pixelated' }}
                  />
                  <span
                    className="absolute right-0.5 bottom-0 text-[10px] leading-none font-bold text-sky-300"
                    style={PIXEL_OUTLINE}
                  >
                    {skill.cost}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* IN-GAME PAUSE PANEL (Exact game_hud.gd _build_pause_panel) */}
      {paused && !showLoadout && !showTutorial && (
        <div
          onClick={() => setPaused(false)}
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-64 flex-col items-center gap-2.5 rounded-lg border-2 border-[#5c4a38] bg-[#14131d]/95 p-5 text-center shadow-2xl"
          >
            <h2
              className="text-xl font-bold tracking-wider text-amber-200"
              style={PIXEL_OUTLINE}
            >
              Game Paused
            </h2>
            <button
              type="button"
              onClick={() => setPaused(false)}
              className="w-full rounded border border-white/20 bg-white/10 py-1.5 text-sm font-bold text-white transition hover:bg-white/20"
            >
              Resume
            </button>
            <button
              type="button"
              onClick={() => {
                resetDrill();
                setPaused(false);
                setShowTutorial(true);
              }}
              className="w-full rounded border border-sky-400/40 bg-sky-500/20 py-1.5 text-sm font-bold text-sky-200 transition hover:bg-sky-500/30"
            >
              How to Play (Tutorial)
            </button>
            <button
              type="button"
              onClick={openLoadout}
              className="w-full rounded border border-amber-300/40 bg-amber-500/20 py-1.5 text-sm font-bold text-amber-200 transition hover:bg-amber-500/30"
            >
              Custom Loadout
            </button>
            <button
              type="button"
              onClick={() =>
                startNewMatch(playerChar, equippedSkills, equippedPassive, bot.personality)
              }
              className="w-full rounded border border-rose-400/40 bg-rose-500/20 py-1.5 text-sm font-bold text-rose-200 transition hover:bg-rose-500/30"
            >
              Restart Match
            </button>
          </div>
        </div>
      )}

      {/* AUTHENTIC TYPEDUEL COLOSSEUM TRAINING MANUAL & LIVE TYPING DRILL */}
      {showTutorial && (
        <div
          onClick={() => setShowTutorial(false)}
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-3 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[95%] w-full max-w-[660px] flex-col justify-between overflow-y-auto rounded-[4px] border-2 border-[#6b533b] bg-[#12131c]/98 p-4 shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[#6b533b]/50 pb-2.5">
              <div className="flex items-center gap-2.5">
                <img
                  src="/assets/typeduel/game-logo.webp"
                  alt=""
                  className="h-8 w-8 object-contain"
                  style={{ imageRendering: 'pixelated' }}
                />
                <div>
                  <h2
                    className="text-base font-bold tracking-wider text-amber-200 uppercase"
                    style={PIXEL_OUTLINE}
                  >
                    Colosseum Combat Manual
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    Round Flow · Interactive Typing Drill · Skills · Passives · Fighters
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowTutorial(false)}
                className="rounded-[2px] border border-white/15 bg-black/50 px-2.5 py-1 text-xs text-zinc-300 transition hover:border-amber-300 hover:text-white"
                style={PIXEL_OUTLINE}
              >
                ✕ Close
              </button>
            </div>

            {/* 4 Section Tabs */}
            <div className="mt-2.5 grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'drill', label: '1. Round & Drill' },
                  { id: 'skills', label: '2. Active Skills' },
                  { id: 'passives', label: '3. Word Passives' },
                  { id: 'fighters', label: '4. Fighters' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTutorialTab(t.id)}
                  className={`rounded-[2px] border py-1.5 text-xs font-bold tracking-wide transition ${
                    tutorialTab === t.id
                      ? 'border-amber-300 bg-amber-500/20 text-amber-200'
                      : 'border-white/15 bg-black/45 text-zinc-400 hover:border-white/35 hover:text-zinc-200'
                  }`}
                  style={PIXEL_OUTLINE}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Tab 1: Round Flow & Live Interactive Typing Drill */}
            {tutorialTab === 'drill' && (
              <div className="mt-3 flex flex-col gap-3">
                <div className="grid grid-cols-3 gap-2 text-left">
                  <div className="rounded-[2px] border border-[#6b533b]/60 bg-black/45 p-2.5">
                    <div className="text-xs font-bold text-amber-300" style={PIXEL_OUTLINE}>
                      PHASE 1 · SKILL SELECT (6s)
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-zinc-300">
                      Spend Mana with hotkeys <span className="text-white">[1]</span> or{' '}
                      <span className="text-white">[2]</span> to arm an Active Skill, or press{' '}
                      <span className="text-white">[Space]</span> to save Mana for a Basic Attack.
                    </p>
                  </div>
                  <div className="rounded-[2px] border border-[#6b533b]/60 bg-black/45 p-2.5">
                    <div className="text-xs font-bold text-sky-300" style={PIXEL_OUTLINE}>
                      PHASE 2 · SPEED TYPING (60s)
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-zinc-300">
                      Every <span className="text-sky-300">2 error-free words</span> grant{' '}
                      <span className="text-sky-300">+1 Mana</span>. Finishing 1st awards{' '}
                      <span className="text-amber-300">+2 Mana</span> and starts a{' '}
                      <span className="text-rose-300">5s Snap Timer</span> on your rival.
                    </p>
                  </div>
                  <div className="rounded-[2px] border border-[#6b533b]/60 bg-black/45 p-2.5">
                    <div className="text-xs font-bold text-rose-300" style={PIXEL_OUTLINE}>
                      PHASE 3 · CLASH RESOLUTION
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-zinc-300">
                      1st finisher strikes at <span className="text-emerald-300">100% DMG</span>;
                      2nd finisher deals <span className="text-amber-300">50% DMG</span>. Failing the
                      5s Snap Timer deals <span className="text-rose-300">0 DMG</span>.
                    </p>
                  </div>
                </div>

                {/* Live Interactive Practice Drill Box */}
                <div className="rounded-[2px] border-2 border-[#6b533b] bg-[#0b0d14] p-3">
                  <div className="flex items-center justify-between">
                    <span
                      className="text-xs font-bold tracking-wider text-amber-200 uppercase"
                      style={PIXEL_OUTLINE}
                    >
                      Interactive Practice Drill — Type on your keyboard now:
                    </span>
                    <button
                      type="button"
                      onClick={resetDrill}
                      className="rounded-[2px] border border-white/20 bg-white/10 px-2 py-0.5 text-[10px] text-zinc-200 hover:bg-white/20"
                    >
                      Reset Drill
                    </button>
                  </div>

                  <div
                    className="my-2.5 rounded-[2px] border border-white/10 bg-black/70 px-4 py-3 text-center text-xl tracking-wide"
                    style={PIXEL_OUTLINE}
                  >
                    {DRILL_SENTENCE.split('').map((ch, i) => {
                      if (i < drillTyped.length) {
                        return (
                          <span
                            key={i}
                            className={
                              drillTyped[i]
                                ? 'text-[#4ade80]'
                                : 'rounded-[2px] bg-red-500/35 text-[#ff6b6b]'
                            }
                          >
                            {ch}
                          </span>
                        );
                      }
                      if (i === drillTyped.length) {
                        return (
                          <span
                            key={i}
                            className="border-b-2 border-amber-300 bg-amber-400/25 text-amber-200"
                          >
                            {ch}
                          </span>
                        );
                      }
                      return (
                        <span key={i} className="text-white">
                          {ch}
                        </span>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <div className="flex items-center gap-4">
                      <span>
                        Drill WPM: <strong className="text-amber-300">{drillWpm}</strong>
                      </span>
                      <span>
                        Typos (-2 DMG each): <strong className="text-rose-300">{drillTypos}</strong>
                      </span>
                      <span>
                        Simulated Mana:{' '}
                        <strong className="text-sky-300">{drillMana} / 10</strong>
                      </span>
                    </div>
                    <span className="text-[11px] text-zinc-400">
                      {drillTyped.length === DRILL_SENTENCE.length
                        ? 'Drill Complete! (+2 1st-Finish Mana granted)'
                        : 'Min 60% accuracy required to finish a round'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Active Skills & Combat Math */}
            {tutorialTab === 'skills' && (
              <div className="mt-3 flex flex-col gap-2.5">
                <div className="grid grid-cols-3 gap-2">
                  {SKILL_LIST.map((sid) => {
                    const s = SKILLS[sid];
                    return (
                      <div
                        key={sid}
                        className="flex flex-col justify-between rounded-[2px] border border-[#6b533b]/70 bg-black/50 p-2.5"
                      >
                        <div>
                          <div className="flex items-center gap-2.5">
                            <img
                              src={s.icon}
                              alt={s.name}
                              className="h-10 w-10 shrink-0 rounded-[2px] border border-white/25 object-cover"
                              style={{ imageRendering: 'pixelated' }}
                            />
                            <div>
                              <div className="text-sm font-bold text-white" style={PIXEL_OUTLINE}>
                                {s.name}
                              </div>
                              <div className="text-[11px] font-bold text-sky-300">
                                Cost: {s.cost} Mana · {s.scaling}
                              </div>
                            </div>
                          </div>
                          <p className="mt-2 text-[11px] leading-snug text-zinc-300">{s.summary}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="rounded-[2px] border border-white/10 bg-black/55 px-3 py-2 text-[11px] leading-relaxed text-zinc-300">
                  <strong className="text-amber-200">Damage Rules:</strong> Uncorrected typos subtract{' '}
                  <strong className="text-rose-300">-2 DMG per typo</strong> from your round total.
                  Basic attacks (0 Mana) deal{' '}
                  <strong className="text-white">BaseDMG × (WPM / 150) × (Accuracy / 100)</strong>.
                </div>
              </div>
            )}

            {/* Tab 3: Sentence Disruption Passives with Concrete Word Examples */}
            {tutorialTab === 'passives' && (
              <div className="mt-3 flex flex-col gap-2">
                <div className="grid grid-cols-5 gap-1.5">
                  {(
                    [
                      {
                        id: 'reversal',
                        before: 'strike',
                        after: 'ekirts',
                      },
                      {
                        id: 'jumble',
                        before: 'fast and true',
                        after: 'true fast and',
                      },
                      {
                        id: 'phantom',
                        before: 'cold steel blade',
                        after: 'blade steel cold',
                      },
                      {
                        id: 'stutter',
                        before: 'guard the gate',
                        after: 'guard the the gate',
                      },
                      {
                        id: 'erosion',
                        before: 'sharp blade',
                        after: 'sh_rp bl_de',
                      },
                    ] as const
                  ).map((ex) => {
                    const p = PASSIVES[ex.id];
                    return (
                      <div
                        key={ex.id}
                        className="flex flex-col justify-between rounded-[2px] border border-[#6b533b]/70 bg-black/50 p-2 text-left"
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span
                              className="rounded-[2px] px-1.5 py-0.5 text-[10px] font-bold"
                              style={{ backgroundColor: `${p.accent}33`, color: p.accent }}
                            >
                              {p.shortCode}
                            </span>
                            <span className="text-[10px] text-zinc-400">{p.triggerLabel}</span>
                          </div>
                          <div className="mt-1 text-xs font-bold text-white" style={PIXEL_OUTLINE}>
                            {p.name}
                          </div>
                          <p className="mt-1 text-[10px] leading-snug text-zinc-300">{p.summary}</p>
                        </div>
                        <div className="mt-2 rounded-[2px] border border-white/10 bg-black/75 p-1.5 text-[10px]">
                          <div className="text-zinc-400 line-through">{ex.before}</div>
                          <div className="font-bold text-amber-200">→ {ex.after}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tab 4: Fighters & Innate Abilities */}
            {tutorialTab === 'fighters' && (
              <div className="mt-3 grid grid-cols-3 gap-2.5">
                {CHARACTER_LIST.map((cid) => {
                  const c = CHARACTERS[cid];
                  return (
                    <div
                      key={cid}
                      className="flex flex-col justify-between rounded-[2px] border border-[#6b533b]/70 bg-black/50 p-3"
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-base font-bold text-white" style={PIXEL_OUTLINE}>
                            {c.id}
                          </span>
                          <span className="rounded-[2px] border border-amber-300/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                            {c.innate}
                          </span>
                        </div>
                        <div className="mt-1 text-xs font-bold text-sky-300 tabular-nums">
                          {c.hp} Max HP · {c.baseDmg} Base DMG
                        </div>
                        <p className="mt-2 text-xs leading-snug text-zinc-300">{c.description}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Footer Controls */}
            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5">
              <span className="text-[11px] text-zinc-400">
                Match timers automatically pause while viewing this manual.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowTutorial(false);
                    openLoadout();
                  }}
                  className="rounded-[2px] border border-amber-300/40 bg-amber-500/20 px-3 py-1 text-xs font-bold text-amber-200 transition hover:bg-amber-500/30"
                >
                  Open Loadout
                </button>
                <button
                  type="button"
                  onClick={() => setShowTutorial(false)}
                  className="rounded-[2px] bg-amber-500 px-4 py-1 text-xs font-bold text-black transition hover:bg-amber-400"
                >
                  Return to Arena
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOM ROOM / LOADOUT MODAL (Exact custom_room.tscn & custom_room.gd: Character + 2 Skills + 1 Passive + AI Personality) */}
      {showLoadout && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 p-3 backdrop-blur-xs">
          <div className="flex max-h-[96%] w-full max-w-[650px] flex-col justify-between overflow-y-auto rounded-lg border-2 border-[#6b533b] bg-[#12131c]/98 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <div>
                <h2 className="text-base font-bold tracking-wider text-amber-200">
                  CUSTOM ROOM — FIGHTER, SKILLS & PASSIVE
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Choose 1 Character, 2 Active Skills, and 1 Passive Ability
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLoadout(false)}
                className="rounded px-2.5 py-1 text-xs text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                ✕ Close
              </button>
            </div>

            {/* 1. Choose Character (Riven, Liora, Zephon) */}
            <div className="mt-2.5">
              <div className="mb-1 text-xs font-bold tracking-wider text-amber-300/90 uppercase">
                1. Choose Fighter & Innate Ability
              </div>
              <div className="grid grid-cols-3 gap-2">
                {CHARACTER_LIST.map((cid) => {
                  const c = CHARACTERS[cid];
                  const active = draftChar === cid;
                  return (
                    <button
                      key={cid}
                      type="button"
                      onMouseEnter={() =>
                        setHoverInfoText(`${c.id} (${c.innate}): ${c.description}`)
                      }
                      onClick={() => {
                        setDraftChar(cid);
                        setHoverInfoText(`${c.id} (${c.innate}): ${c.description}`);
                      }}
                      className={`rounded border p-2 text-left transition ${
                        active
                          ? 'border-amber-300 bg-amber-500/20 text-white'
                          : 'border-white/10 bg-white/5 text-zinc-300 hover:border-white/30'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold">{c.id}</span>
                        <span className="text-[10px] font-bold text-amber-300">{c.innate}</span>
                      </div>
                      <div className="text-[11px] text-zinc-300 tabular-nums">
                        {c.hp} HP · {c.baseDmg} Base DMG
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Choose 2 Active Skills (Quickslash, Whiplash, Soulbreak) */}
            <div className="mt-2.5">
              <div className="mb-1 text-xs font-bold tracking-wider text-sky-300/90 uppercase">
                2. Choose 2 Active Skills ({draftSkills.length}/2 Selected)
              </div>
              <div className="grid grid-cols-3 gap-2">
                {SKILL_LIST.map((sid) => {
                  const s = SKILLS[sid];
                  const active = draftSkills.includes(sid);
                  return (
                    <button
                      key={sid}
                      type="button"
                      onMouseEnter={() =>
                        setHoverInfoText(`${s.name} (${s.cost} Mana): ${s.summary}`)
                      }
                      onClick={() => {
                        toggleDraftSkill(sid);
                        setHoverInfoText(`${s.name} (${s.cost} Mana): ${s.summary}`);
                      }}
                      className={`flex items-center gap-2.5 rounded border p-2 text-left transition ${
                        active
                          ? 'border-sky-400 bg-sky-500/20 text-white'
                          : 'border-white/10 bg-white/5 text-zinc-400 hover:border-white/30'
                      }`}
                    >
                      <img
                        src={s.icon}
                        alt={s.name}
                        className="h-9 w-9 shrink-0 rounded object-cover"
                        style={{ imageRendering: 'pixelated' }}
                      />
                      <div>
                        <div className="text-xs font-bold">{s.name}</div>
                        <div className="text-[10px] text-sky-300">
                          {s.cost} Mana · {s.scaling}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Choose 1 Passive Ability (Reversal, Jumble, Phantom, Stutter, Erosion) */}
            <div className="mt-2.5">
              <div className="mb-1 text-xs font-bold tracking-wider text-rose-300/90 uppercase">
                3. Choose a Passive Ability (Sentence Disruption)
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {PASSIVE_LIST.map((pid) => {
                  const p = PASSIVES[pid];
                  const active = draftPassive === pid;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onMouseEnter={() => setHoverInfoText(`${p.name}: ${p.summary}`)}
                      onClick={() => {
                        setDraftPassive(pid);
                        setHoverInfoText(`${p.name}: ${p.summary}`);
                      }}
                      className={`flex flex-col items-center justify-center rounded border p-2 text-center transition ${
                        active
                          ? 'border-amber-300 bg-amber-500/20 text-white shadow-[0_0_10px_rgba(251,191,36,0.25)]'
                          : 'border-white/10 bg-white/5 text-zinc-300 hover:border-white/30'
                      }`}
                    >
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                        style={{ backgroundColor: `${p.accent}33`, color: p.accent }}
                      >
                        {p.shortCode}
                      </span>
                      <span className="mt-1 text-xs font-bold">{p.name}</span>
                      <span className="text-[9px] text-zinc-400">{p.triggerLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. AI Bot Personality & Live Info Readout (custom_room.tscn OtherInfo) */}
            <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-zinc-400">AI Style:</span>
                {(['balanced', 'aggressive', 'defensive'] as BotPersonality[]).map((bp) => (
                  <button
                    key={bp}
                    type="button"
                    onClick={() => setDraftBotPersonality(bp)}
                    className={`rounded border px-2 py-0.5 text-[11px] capitalize transition ${
                      draftBotPersonality === bp
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                        : 'border-white/10 bg-white/5 text-zinc-400 hover:border-white/25'
                    }`}
                  >
                    {bp}
                  </button>
                ))}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowLoadout(false)}
                  className="rounded border border-white/15 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
                >
                  Resume Match
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const pair: [SkillId, SkillId] = [
                      draftSkills[0] ?? 'quickslash',
                      draftSkills[1] ??
                        (draftSkills[0] === 'quickslash' ? 'whiplash' : 'quickslash'),
                    ];
                    startNewMatch(draftChar, pair, draftPassive, draftBotPersonality);
                  }}
                  className="rounded bg-amber-500 px-4 py-1.5 text-xs font-bold text-black transition hover:bg-amber-400"
                >
                  Start AI Duel
                </button>
              </div>
            </div>

            {/* Bottom Info Description Box (custom_room.tscn InfoPanel) */}
            <div className="mt-2.5 rounded border border-white/10 bg-black/50 px-3 py-2 text-xs text-amber-100/90">
              {hoverInfoText || PASSIVES[draftPassive].summary}
            </div>
          </div>
        </div>
      )}

      {/* Victory / Defeat Modal */}
      {phase === 'GAME_OVER' && !showLoadout && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-lg border border-white/20 bg-[#12131c]/95 p-5 text-center shadow-2xl">
            <h2
              className={`text-3xl font-bold tracking-wider ${
                winner === 'player' ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {winner === 'player' ? 'VICTORY!' : 'DEFEAT!'}
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              {combat.playerChar} ({PASSIVES[equippedPassive].name}) vs {bot.name} ({combat.botChar}{' '}
              · {BOT_PERSONALITIES[bot.personality].label} AI)
            </p>

            <div className="mt-4 flex justify-center gap-5 border-y border-white/10 py-2.5 text-xs tabular-nums">
              <div>
                <div className="text-zinc-400">Rounds</div>
                <div className="text-sm font-bold text-white">{roundNum}</div>
              </div>
              <div>
                <div className="text-zinc-400">Peak WPM</div>
                <div className="text-sm font-bold text-amber-300">{peakWpm}</div>
              </div>
              <div>
                <div className="text-zinc-400">Accuracy</div>
                <div className="text-sm font-bold text-emerald-300">{matchAccuracy}%</div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  startNewMatch(playerChar, equippedSkills, equippedPassive, bot.personality)
                }
                className="rounded bg-amber-500 px-4 py-1.5 text-xs font-bold text-black transition hover:bg-amber-400"
              >
                Rematch
              </button>
              <button
                type="button"
                onClick={openLoadout}
                className="rounded border border-white/20 bg-white/5 px-3.5 py-1.5 text-xs text-zinc-200 transition hover:bg-white/10"
              >
                Change Loadout
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
